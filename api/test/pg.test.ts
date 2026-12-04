// Two API instances (two pods) sharing one PostgreSQL: a session created on A is served by B,
// an order queued by A reaches an agent long-polling B, and only one instance runs the sweep.
// Runs only with TEST_DATABASE_URL, e.g.:
//   docker run -d --name lol-pg -e POSTGRES_PASSWORD=test -p 5433:5432 postgres:16-alpine
//   TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:5433/postgres npm test

import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import type pg from 'pg';
import { createApp } from '../src/app.ts';
import { connect, PgAgents, PgStore } from '../src/pgstore.ts';
import type { Relays } from '../src/relays.ts';
import { RiotClient } from '../src/riot.ts';

const DB = process.env.TEST_DATABASE_URL;
const PUUID = 'puuid-pg';

const fakeFetch: typeof fetch = async (input) => {
  const url = String(input);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  if (url.includes('/accounts/by-riot-id/')) return json({ puuid: PUUID, gameName: 'Caps', tagLine: 'EUW' });
  if (url.includes('/accounts/by-puuid/')) return json({ puuid: PUUID, gameName: 'Caps', tagLine: 'EUW' });
  if (url.includes('/active-games/by-summoner/')) {
    return json({
      gameId: 4242, platformId: 'EUW1', gameQueueConfigId: 420, gameMode: 'CLASSIC', mapId: 11,
      gameStartTime: Date.now() - 600_000, gameLength: 600, observers: { encryptionKey: 'KEY' },
      participants: [{ puuid: PUUID, riotId: 'Caps#EUW', championId: 1, teamId: 100, spell1Id: 4, spell2Id: 14, bot: false }],
    });
  }
  if (url.includes('/v3/paths/get/')) return json({ ready: false });
  throw new Error('unexpected fetch ' + url);
};

// Two relays, as two MediaMTX pods on two nodes: the least busy one is chosen.
const relays: Relays = {
  async pick(active) {
    const all = [
      { name: 'mediamtx-a', publicUrl: 'http://198.51.100.1:8889', apiUrl: 'http://10.0.0.1:9997' },
      { name: 'mediamtx-b', publicUrl: 'http://198.51.100.2:8889', apiUrl: 'http://10.0.0.2:9997' },
    ];
    const load = (n: string) => active.filter((s) => s.relay?.name === n).length;
    return all.reduce((a, b) => (load(b.name) < load(a.name) ? b : a));
  },
};

let pools: pg.Pool[] = [];
const servers: Server[] = [];
const bases: string[] = [];
const apps: ReturnType<typeof createApp>[] = [];
const TOKEN = 'agent-secret';

before(async () => {
  if (!DB) return;
  const setup = await connect(DB);
  await setup.query('TRUNCATE friends, sessions, agents, commands');
  await setup.end();
  for (let i = 0; i < 2; i++) {
    const pool = await connect(DB);
    pools.push(pool);
    const app = createApp({
      riot: new RiotClient({ apiKey: 'k', platform: 'euw1', region: 'europe', liveCacheMs: 30_000, fetch: fakeFetch }),
      store: new PgStore(pool),
      agents: new PgAgents(pool, 100),
      relays,
      mediamtxPublicUrl: 'http://unused:8889',
      mediamtxApiUrl: 'http://unused:9997',
      agentToken: TOKEN,
      fetch: fakeFetch,
    });
    apps.push(app);
    const server = createServer((req, res) => void app.handle(req, res));
    await new Promise<void>((r) => server.listen(0, r));
    servers.push(server);
    bases.push(`http://127.0.0.1:${(server.address() as { port: number }).port}`);
  }
});

after(async () => {
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
  for (const p of pools) await p.end();
  pools = [];
});

const call = async (i: number, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await fetch(bases[i] + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const h = { 'x-agent-token': TOKEN };

test('two API instances share sessions, agents and orders', { skip: !DB && 'TEST_DATABASE_URL not set' }, async () => {
  // Agent registers on B and long-polls B.
  const reg = await call(1, 'POST', '/api/agent/register', { name: 'PC' }, h);
  const poll = call(1, 'GET', `/api/agent/${reg.body.id}/commands`, undefined, h);
  await new Promise((r) => setTimeout(r, 100));

  // A viewer creates the session on A.
  const s = await call(0, 'POST', '/api/sessions', { riotId: 'Caps#EUW' });
  assert.equal(s.status, 201);
  assert.equal(s.body.relay.name, 'mediamtx-a');
  assert.equal(s.body.urls.player, `http://198.51.100.1:8889/${s.body.id}`);

  // The order queued by A reaches the agent through B, with the session's relay.
  const got = await poll;
  assert.equal(got.body.commands[0].sessionId, s.body.id);
  assert.equal(got.body.commands[0].whipUrl, `http://198.51.100.1:8889/${s.body.id}/whip`);

  // B serves the session created by A (a replaced pod reads it back from the database).
  const onB = await call(1, 'GET', `/api/sessions/${s.body.id}`);
  assert.equal(onB.body.status, 'launching');
  assert.equal(onB.body.urls.whep, `http://198.51.100.1:8889/${s.body.id}/whep`);

  // Agent reports to A, the other instance.
  assert.equal((await call(0, 'POST', `/api/agent/${reg.body.id}/events`, { sessionId: s.body.id, status: 'streaming' }, h)).status, 204);
  assert.equal((await call(1, 'GET', `/api/sessions/${s.body.id}`)).body.status, 'streaming');

  // Stop on B, the stop order is delivered.
  assert.equal((await call(1, 'DELETE', `/api/sessions/${s.body.id}`)).body.status, 'ended');
  const stop = await call(0, 'GET', `/api/agent/${reg.body.id}/commands`, undefined, h);
  assert.deepEqual(stop.body.commands, [{ type: 'stop', sessionId: s.body.id }]);
});

test('only one instance leads the background sweep', { skip: !DB && 'TEST_DATABASE_URL not set' }, async () => {
  const a = new PgStore(pools[0]);
  const b = new PgStore(pools[1]);
  const leaders = [await a.leader(), await b.leader()];
  assert.equal(leaders.filter(Boolean).length, 1);
  a.close();
  b.close();
  // Once the leader is gone, the other instance takes over.
  assert.equal(await b.leader(), true);
  b.close();
});
