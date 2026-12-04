// HTTP routes. Built as a plain (req, res) handler over injected dependencies so tests can drive it.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import QRCode from 'qrcode';
import type { Agents } from './agents.ts';
import { pathReady, streamUrls } from './mediamtx.ts';
import { parseRiotId, RiotError, type LiveGame, type RiotClient } from './riot.ts';
import { isActive, type Session, type SessionStatus, type Store } from './store.ts';
import { webPage } from './web.ts';

export type Deps = {
  riot: RiotClient;
  store: Store;
  agents: Agents;
  mediamtxPublicUrl: string;
  mediamtxApiUrl: string;
  agentToken: string;
  fetch?: typeof fetch;
};

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Ctx = { req: IncomingMessage; res: ServerResponse; params: string[]; url: URL };
type Handler = (ctx: Ctx) => Promise<unknown>;

export function createApp(deps: Deps) {
  const { riot, store, agents } = deps;
  const routes: [string, RegExp, Handler][] = [];
  const route = (method: string, pattern: string, h: Handler) =>
    routes.push([method, new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`), h]);

  // ---------- helpers ----------

  const liveView = (g: LiveGame | null) =>
    g && {
      gameId: g.gameId,
      platformId: g.platformId,
      queueId: g.queueId,
      gameMode: g.gameMode,
      mapId: g.mapId,
      startedAt: g.startedAt,
      lengthSec: g.lengthSec,
      participants: g.participants,
      // The encryption key is never sent to clients: only the agent gets it.
    };

  async function sessionView(s: Session) {
    const urls = streamUrls(deps.mediamtxPublicUrl, s.id);
    const publishing = isActive(s) ? await pathReady(deps.mediamtxApiUrl, urls.path, deps.fetch) : false;
    return { ...s, publishing, urls, qr: `/api/sessions/${s.id}/qr.svg` };
  }

  async function resolvePlayer(input: { riotId?: string; puuid?: string }) {
    if (input.puuid) {
      const acc = await riot.accountByPuuid(input.puuid);
      if (!acc) throw new HttpError(404, 'Unknown player');
      return acc;
    }
    const id = parseRiotId(input.riotId ?? '');
    if (!id) throw new HttpError(400, 'Expected a Riot ID like "Name#TAG"');
    const acc = await riot.account(id.gameName, id.tagLine);
    if (!acc) throw new HttpError(404, `No Riot account named ${id.gameName}#${id.tagLine}`);
    return acc;
  }

  async function update(s: Session, status: SessionStatus, error: string | null = null) {
    s.status = status;
    s.error = error;
    s.updatedAt = Date.now();
    if (!isActive(s) && s.agentId) {
      const a = agents.get(s.agentId);
      if (a?.sessionId === s.id) a.sessionId = null;
    }
    return store.putSession(s);
  }

  // Hands a pending session to an idle agent along with the spectator key.
  async function dispatch(s: Session) {
    if (s.status !== 'pending') return;
    const agent = agents.idle();
    if (!agent) return;
    const game = await riot.liveGame(s.puuid, { fresh: true });
    if (!game || game.gameId !== s.gameId) return update(s, 'ended', 'The game is over');
    agent.sessionId = s.id;
    s.agentId = agent.id;
    await update(s, 'launching');
    agents.send(agent.id, {
      type: 'watch',
      sessionId: s.id,
      gameId: game.gameId,
      platformId: game.platformId,
      encryptionKey: game.encryptionKey,
      observerHost: game.observerHost,
      whipUrl: streamUrls(deps.mediamtxPublicUrl, s.id).whip,
    });
  }

  async function stop(s: Session, reason: string | null, status: SessionStatus = 'ended') {
    if (s.agentId && isActive(s)) agents.send(s.agentId, { type: 'stop', sessionId: s.id });
    await update(s, status, reason);
  }

  function checkAgent(req: IncomingMessage) {
    const got = Buffer.from(String(req.headers['x-agent-token'] ?? ''));
    const want = Buffer.from(deps.agentToken);
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'Bad agent token');
  }

  // ---------- players ----------

  // Is this player in a game right now?
  route('GET', '/api/players/:riotId/live', async ({ params }) => {
    const acc = await resolvePlayer({ riotId: decodeURIComponent(params[0]) });
    const game = await riot.liveGame(acc.puuid);
    const session = game ? store.activeSessionForGame(game.gameId) : null;
    return {
      puuid: acc.puuid,
      riotId: `${acc.gameName}#${acc.tagLine}`,
      live: Boolean(game),
      game: liveView(game),
      session: session && (await sessionView(session)),
    };
  });

  // ---------- friends ----------

  route('GET', '/api/friends', async () => {
    const friends = store.friends();
    const rows = await Promise.all(
      friends.map(async (f) => {
        let game: LiveGame | null = null;
        let error: string | null = null;
        try {
          game = await riot.liveGame(f.puuid);
        } catch (e) {
          error = (e as Error).message;
        }
        const session = game ? store.activeSessionForGame(game.gameId) : null;
        return {
          puuid: f.puuid,
          riotId: `${f.gameName}#${f.tagLine}`,
          live: Boolean(game),
          game: liveView(game),
          sessionId: session?.id ?? null,
          error,
        };
      }),
    );
    // Live friends first, then alphabetical.
    rows.sort((a, b) => Number(b.live) - Number(a.live) || a.riotId.localeCompare(b.riotId));
    return { friends: rows };
  });

  route('POST', '/api/friends', async ({ req }) => {
    const body = await readJson<{ riotId?: string }>(req);
    const acc = await resolvePlayer(body);
    const f = await store.addFriend({ puuid: acc.puuid, gameName: acc.gameName, tagLine: acc.tagLine, addedAt: Date.now() });
    return { status: 201, body: { puuid: f.puuid, riotId: `${f.gameName}#${f.tagLine}` } };
  });

  route('DELETE', '/api/friends/:puuid', async ({ params }) => {
    if (!(await store.removeFriend(decodeURIComponent(params[0])))) throw new HttpError(404, 'Not in the friends list');
    return { status: 204 };
  });

  // ---------- watch sessions ----------

  // Start watching a player's current game. Reuses the session if someone already watches that game.
  route('POST', '/api/sessions', async ({ req }) => {
    const body = await readJson<{ riotId?: string; puuid?: string }>(req);
    const acc = await resolvePlayer(body);
    const game = await riot.liveGame(acc.puuid, { fresh: true });
    if (!game) throw new HttpError(409, `${acc.gameName}#${acc.tagLine} is not in a game`);

    const existing = store.activeSessionForGame(game.gameId);
    if (existing) return { status: 200, body: await sessionView(existing) };

    const s: Session = {
      id: `session-${randomBytes(5).toString('hex')}`,
      puuid: acc.puuid,
      riotId: `${acc.gameName}#${acc.tagLine}`,
      gameId: game.gameId,
      platformId: game.platformId,
      agentId: null,
      status: 'pending',
      error: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await store.putSession(s);
    await dispatch(s);
    return { status: 201, body: await sessionView(s) };
  });

  route('GET', '/api/sessions', async () => ({
    sessions: await Promise.all(store.sessions().reverse().map(sessionView)),
  }));

  route('GET', '/api/sessions/:id', async ({ params }) => {
    const s = store.session(params[0]);
    if (!s) throw new HttpError(404, 'No such session');
    return sessionView(s);
  });

  route('GET', '/api/sessions/:id/qr.svg', async ({ params, res }) => {
    const s = store.session(params[0]);
    if (!s) throw new HttpError(404, 'No such session');
    const svg = await QRCode.toString(streamUrls(deps.mediamtxPublicUrl, s.id).player, { type: 'svg', margin: 1, width: 280 });
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=3600' });
    res.end(svg);
    return undefined;
  });

  route('DELETE', '/api/sessions/:id', async ({ params }) => {
    const s = store.session(params[0]);
    if (!s) throw new HttpError(404, 'No such session');
    if (isActive(s)) await stop(s, 'Stopped by a viewer');
    return sessionView(s);
  });

  // ---------- agents (PC with LoL + OBS) ----------

  route('GET', '/api/agents', async () => ({
    agents: agents.list().map(({ id, name, online, sessionId, lastSeen }) => ({ id, name, online, sessionId, lastSeen })),
  }));

  route('POST', '/api/agent/register', async ({ req }) => {
    checkAgent(req);
    const body = await readJson<{ name?: string; id?: string }>(req);
    const agent = agents.register(String(body.name || 'PC').slice(0, 40), body.id);
    // An agent that restarts loses whatever it was showing.
    for (const s of store.sessions()) {
      if (s.agentId === agent.id && isActive(s)) await update(s, 'error', 'The agent restarted');
    }
    agent.sessionId = null;
    void dispatchPending();
    return { id: agent.id };
  });

  // Long poll: returns queued commands, or [] after ~25 s.
  route('GET', '/api/agent/:id/commands', async ({ req, params }) => {
    checkAgent(req);
    if (!agents.get(params[0])) throw new HttpError(404, 'Unknown agent, register again');
    void dispatchPending();
    const ctl = new AbortController();
    req.on('close', () => ctl.abort());
    return { commands: await agents.next(params[0], 25_000, ctl.signal) };
  });

  route('POST', '/api/agent/:id/events', async ({ req, params }) => {
    checkAgent(req);
    const agent = agents.get(params[0]);
    if (!agent) throw new HttpError(404, 'Unknown agent, register again');
    agents.touch(agent.id);
    const ev = await readJson<{ sessionId?: string; status?: string; error?: string }>(req);
    const s = ev.sessionId ? store.session(ev.sessionId) : null;
    if (!s || s.agentId !== agent.id) throw new HttpError(404, 'Session not assigned to this agent');
    if (!isActive(s)) return { status: 204 };
    if (ev.status === 'streaming') await update(s, 'streaming');
    else if (ev.status === 'error') await update(s, 'error', String(ev.error ?? 'Agent error').slice(0, 300));
    else if (ev.status === 'ended') await update(s, 'ended', ev.error ?? null);
    else throw new HttpError(400, 'status must be streaming, error or ended');
    return { status: 204 };
  });

  // ---------- misc ----------

  route('GET', '/health', async () => ({ ok: true }));
  route('GET', '/', async ({ res }) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(webPage());
    return undefined;
  });

  // ---------- background jobs ----------

  let dispatching = false;
  async function dispatchPending() {
    if (dispatching) return;
    dispatching = true;
    try {
      for (const s of store.sessions()) if (s.status === 'pending') await dispatch(s);
    } catch (e) {
      console.error('dispatch failed:', (e as Error).message);
    } finally {
      dispatching = false;
    }
  }

  // Ends sessions whose game finished, and frees agents that vanished.
  async function sweep() {
    for (const s of store.sessions()) {
      if (!isActive(s)) continue;
      try {
        const agent = s.agentId ? agents.get(s.agentId) : null;
        if (s.agentId && (!agent || !agents.online(agent))) {
          await update(s, 'error', 'The agent went offline');
          continue;
        }
        const game = await riot.liveGame(s.puuid);
        if (!game || game.gameId !== s.gameId) await stop(s, 'The game is over');
      } catch (e) {
        if (!(e instanceof RiotError && e.status === 429)) console.error('sweep:', (e as Error).message);
      }
    }
    await dispatchPending();
  }

  // ---------- dispatcher ----------

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x');
    res.setHeader('access-control-allow-origin', '*');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
        'access-control-allow-headers': 'content-type,x-agent-token',
        'access-control-max-age': '86400',
      });
      return res.end();
    }
    const path = url.pathname.replace(/\/+$/, '') || '/';
    let methodMismatch = false;
    for (const [method, re, h] of routes) {
      const m = re.exec(path);
      if (!m) continue;
      if (method !== req.method) {
        methodMismatch = true;
        continue;
      }
      try {
        const out = await h({ req, res, params: m.slice(1), url });
        if (res.headersSent) return;
        if (out && typeof out === 'object' && 'status' in out && typeof out.status === 'number' && Object.keys(out).every((k) => k === 'status' || k === 'body')) {
          const r = out as { status: number; body?: unknown };
          return send(res, r.status, r.body);
        }
        return send(res, 200, out);
      } catch (e) {
        const status = e instanceof HttpError || e instanceof RiotError ? e.status : 500;
        if (status === 500) console.error(e);
        if (!res.headersSent) send(res, status, { error: status === 500 ? 'Internal error' : (e as Error).message });
        return;
      }
    }
    send(res, methodMismatch ? 405 : 404, { error: methodMismatch ? 'Method not allowed' : 'Not found' });
  }

  return { handle, sweep };
}

function send(res: ServerResponse, status: number, body?: unknown) {
  if (status === 204 || body === undefined) {
    res.writeHead(status);
    return res.end();
  }
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 64 * 1024) throw new HttpError(413, 'Body too large');
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {} as T;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}
