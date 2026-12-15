// End-to-end flow against a fake Riot API and a fake MediaMTX, through real HTTP.

import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Agents } from '../src/agents.ts';
import { createApp } from '../src/app.ts';
import { StaticRelays } from '../src/relays.ts';
import { parseRiotId, RiotClient } from '../src/riot.ts';
import { Store } from '../src/store.ts';

const PUUID = 'puuid-faker';
let inGame = true;
let publishing = false;
const riotCalls: string[] = [];

const fakeFetch: typeof fetch = async (input) => {
  const url = String(input);
  if (url.includes('api.riotgames.com')) riotCalls.push(url);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  if (url.includes('/accounts/by-riot-id/Faker/KR1')) return json({ puuid: PUUID, gameName: 'Faker', tagLine: 'KR1' });
  if (url.includes('/accounts/by-riot-id/')) return json({}, 404);
  if (url.includes(`/accounts/by-puuid/${PUUID}`)) return json({ puuid: PUUID, gameName: 'Faker', tagLine: 'KR1' });
  if (url.includes('/active-games/by-summoner/')) {
    if (!inGame) return json({}, 404);
    return json({
      gameId: 777, platformId: 'EUW1', gameQueueConfigId: 420, gameMode: 'CLASSIC', mapId: 11,
      gameStartTime: Date.now() - 600_000, gameLength: 600, observers: { encryptionKey: 'SECRETKEY' },
      participants: [{ puuid: PUUID, riotId: 'Faker#KR1', championId: 7, teamId: 100, spell1Id: 4, spell2Id: 14, bot: false }],
    });
  }
  if (url.includes('/v3/paths/get/')) return json({ ready: publishing });
  throw new Error('unexpected fetch ' + url);
};

let server: Server;
let base = '';
let dir = '';
let app: ReturnType<typeof createApp>;
const TOKEN = 'agent-secret';

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'lolwatch-'));
  const store = new Store(dir);
  await store.load();
  app = createApp({
    riot: new RiotClient({ apiKey: 'k', platform: 'euw1', region: 'europe', liveCacheMs: 30_000, fetch: fakeFetch }),
    store,
    agents: new Agents(),
    relays: new StaticRelays('http://203.0.113.5:8889', 'http://mediamtx:9997'),
    mediamtxPublicUrl: 'http://203.0.113.5:8889',
    mediamtxApiUrl: 'http://mediamtx:9997',
    agentToken: TOKEN,
    fetch: fakeFetch,
  });
  server = createServer((req, res) => void app.handle(req, res));
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true });
});

const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const agentHeaders = { 'x-agent-token': TOKEN };

test('parseRiotId', () => {
  assert.deepEqual(parseRiotId(' Hide on bush#KR1 '), { gameName: 'Hide on bush', tagLine: 'KR1' });
  assert.equal(parseRiotId('nohash'), null);
  assert.equal(parseRiotId('#EUW'), null);
});

test('live lookup by Riot ID never leaks the spectator key', async () => {
  const r = await call('GET', '/api/players/' + encodeURIComponent('Faker#KR1') + '/live');
  assert.equal(r.status, 200);
  assert.equal(r.body.live, true);
  assert.equal(r.body.game.gameId, 777);
  assert.ok(!JSON.stringify(r.body).includes('SECRETKEY'));
  assert.equal((await call('GET', '/api/players/' + encodeURIComponent('Nobody#EUW') + '/live')).status, 404);
  assert.equal((await call('GET', '/api/players/bad/live')).status, 400);
});

test('friends list', async () => {
  assert.equal((await call('POST', '/api/friends', { riotId: 'Faker#KR1' })).status, 201);
  const r = await call('GET', '/api/friends');
  assert.equal(r.body.friends.length, 1);
  assert.equal(r.body.friends[0].live, true);
});

test('live lookups are cached', async () => {
  const before = riotCalls.filter((u) => u.includes('active-games')).length;
  await call('GET', '/api/friends');
  await call('GET', '/api/friends');
  assert.equal(riotCalls.filter((u) => u.includes('active-games')).length, before);
});

test('installable app: manifest, icons, service worker, metrics', async () => {
  const m = await fetch(`${base}/manifest.webmanifest`);
  assert.equal((await m.json()).display, 'standalone');
  const icon = await fetch(`${base}/icon-192.png`);
  assert.equal(icon.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${base}/icon-7.png`)).status, 404);
  assert.match(await (await fetch(`${base}/sw.js`)).text(), /addEventListener/);
  assert.match(await (await fetch(`${base}/metrics`)).text(), /^lol_agents\{state="online"\} \d+$/m);
});

test('agent endpoints need the token', async () => {
  assert.equal((await call('POST', '/api/agent/register', { name: 'PC' })).status, 401);
});

test('full watch flow: session -> agent gets key + WHIP -> streaming -> stop', async () => {
  const s = await call('POST', '/api/sessions', { riotId: 'Faker#KR1' });
  assert.equal(s.status, 201);
  assert.equal(s.body.status, 'pending');
  assert.match(s.body.id, /^session-[0-9a-f]{10}$/);
  assert.equal(s.body.urls.whep, `http://203.0.113.5:8889/${s.body.id}/whep`);
  assert.equal(s.body.urls.player, `http://203.0.113.5:8889/${s.body.id}`);

  // A second viewer of the same game joins the same session.
  const again = await call('POST', '/api/sessions', { puuid: PUUID });
  assert.equal(again.status, 200);
  assert.equal(again.body.id, s.body.id);

  const reg = await call('POST', '/api/agent/register', { name: 'PC salle 12' }, agentHeaders);
  const agentId = reg.body.id;
  const polled = await call('GET', `/api/agent/${agentId}/commands`, undefined, agentHeaders);
  assert.deepEqual(polled.body.commands, [{
    type: 'watch', sessionId: s.body.id, riotId: 'Faker#KR1', gameId: 777, platformId: 'EUW1', encryptionKey: 'SECRETKEY',
    observerHost: 'spectator.euw1.lol.pvp.net:8080', whipUrl: `http://203.0.113.5:8889/${s.body.id}/whip`,
  }]);
  assert.equal((await call('GET', `/api/sessions/${s.body.id}`)).body.status, 'launching');

  assert.equal((await call('POST', `/api/agent/${agentId}/events`, { sessionId: s.body.id, status: 'streaming' }, agentHeaders)).status, 204);
  publishing = true;
  const live = await call('GET', `/api/sessions/${s.body.id}`);
  assert.equal(live.body.status, 'streaming');
  assert.equal(live.body.publishing, true);

  const qr = await fetch(`${base}/api/sessions/${s.body.id}/qr.svg`);
  assert.equal(qr.headers.get('content-type'), 'image/svg+xml');
  assert.match(await qr.text(), /<svg/);

  // The QR code's page, and the camera: the viewer picks a player, the agent gets the order and answers.
  const page = await fetch(`${base}/watch/${s.body.id}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Le spectateur se lance/);
  const players = await call('GET', `/api/sessions/${s.body.id}/players`);
  assert.ok(Array.isArray(players.body.players));
  assert.equal((await call('POST', `/api/sessions/${s.body.id}/camera`, {})).status, 400);
  const cam = await call('POST', `/api/sessions/${s.body.id}/camera`, { riotId: 'Faker#KR1' });
  assert.equal(cam.status, 202);
  const camCmd = await call('GET', `/api/agent/${agentId}/commands`, undefined, agentHeaders);
  assert.deepEqual(camCmd.body.commands, [{ type: 'camera', sessionId: s.body.id, riotId: 'Faker#KR1' }]);
  await call('POST', `/api/agent/${agentId}/events`, { sessionId: s.body.id, status: 'camera', riotId: 'Faker#KR1', ok: true, message: 'Ahri (Faker#KR1)' }, agentHeaders);
  const followed = await call('GET', `/api/sessions/${s.body.id}`);
  assert.equal(followed.body.camera.state, 'ok');
  assert.equal(followed.body.camera.message, 'Ahri (Faker#KR1)');

  const stopped = await call('DELETE', `/api/sessions/${s.body.id}`);
  assert.equal(stopped.body.status, 'ended');
  const stopCmd = await call('GET', `/api/agent/${agentId}/commands`, undefined, agentHeaders);
  assert.deepEqual(stopCmd.body.commands, [{ type: 'stop', sessionId: s.body.id }]);
  const agents = await call('GET', '/api/agents');
  assert.equal(agents.body.agents[0].sessionId, null);
});

test('long poll wakes up when a command arrives', async () => {
  const reg = await call('POST', '/api/agent/register', { name: 'PC 2' }, agentHeaders);
  const poll = call('GET', `/api/agent/${reg.body.id}/commands`, undefined, agentHeaders);
  await new Promise((r) => setTimeout(r, 50));
  const t0 = Date.now();
  const s = await call('POST', '/api/sessions', { riotId: 'Faker#KR1' });
  const got = await poll;
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(got.body.commands[0].sessionId, s.body.id);
});

test('sweep ends sessions whose game is over', async () => {
  const active = (await call('GET', '/api/sessions')).body.sessions.find((x: { status: string }) => x.status === 'launching');
  assert.ok(active);
  inGame = false;
  // The sweep reads the 30 s cache, which still says "in game"...
  await app.sweep();
  assert.equal((await call('GET', `/api/sessions/${active.id}`)).body.status, 'launching');
  // ...a new watch request always asks Riot again, gets a clear 409 and refreshes the cache...
  assert.equal((await call('POST', '/api/sessions', { riotId: 'Faker#KR1' })).status, 409);
  // ...so the next sweep ends the session.
  await app.sweep();
  assert.equal((await call('GET', `/api/sessions/${active.id}`)).body.status, 'ended');
});

test('load route does bounded local work', async () => {
  const r = await call('GET', '/api/load?rounds=999999999');
  assert.equal(r.status, 200);
  assert.equal(r.body.rounds, 200_000);
});

test('unknown routes', async () => {
  assert.equal((await call('GET', '/api/nope')).status, 404);
  assert.equal((await call('PUT', '/api/friends')).status, 405);
});
