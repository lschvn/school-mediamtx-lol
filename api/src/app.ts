// HTTP routes. Built as a plain (req, res) handler over injected dependencies so tests can drive it.

import { pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import QRCode from 'qrcode';
import type { AgentRegistry } from './agents.ts';
import { pathReady, streamUrls } from './mediamtx.ts';
import { parseRiotId, RiotError, type LiveGame, type RiotClient } from './riot.ts';
import type { Relays } from './relays.ts';
import { isActive, type DataStore, type Relay, type Session, type SessionStatus } from './store.ts';
import { invadeCss, manifest, pwaIcons, serviceWorker, watchPage, webPage } from './web.ts';

export type Deps = {
  riot: RiotClient;
  store: DataStore;
  agents: AgentRegistry;
  relays: Relays;
  // Fallback relay for sessions stored before relays were recorded per session.
  mediamtxPublicUrl: string;
  mediamtxApiUrl: string;
  agentToken: string;
  // Grafana page shown in the web app's « Supervision » panel (empty: no panel).
  grafanaPublicUrl?: string;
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
  const { riot, store, agents, relays } = deps;
  const relayOf = (s: Session): Relay => s.relay ?? { publicUrl: deps.mediamtxPublicUrl, apiUrl: deps.mediamtxApiUrl, name: null };
  const routes: [string, RegExp, Handler, string][] = [];
  const route = (method: string, pattern: string, h: Handler) =>
    routes.push([method, new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`), h, pattern]);

  // Prometheus counters, read on GET /metrics. Keyed by route pattern (never the raw URL: bounded labels).
  const httpCount = new Map<string, number>();
  const httpSeconds = new Map<string, number>();
  let sessionsCreated = 0;
  const startedAt = Date.now();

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
    const relay = relayOf(s);
    const urls = streamUrls(relay.publicUrl, s.id);
    const publishing = isActive(s) ? await pathReady(relay.apiUrl, urls.path, deps.fetch) : false;
    return { ...s, relay: { publicUrl: relay.publicUrl, name: relay.name }, publishing, urls, qr: `/api/sessions/${s.id}/qr.svg` };
  }

  async function resolvePlayer(input: { riotId?: string; puuid?: string }) {
    if (input.puuid) {
      const acc = await riot.accountByPuuid(input.puuid);
      if (!acc) throw new HttpError(404, 'Joueur inconnu');
      return acc;
    }
    const id = parseRiotId(input.riotId ?? '');
    if (!id) throw new HttpError(400, 'Riot ID attendu au format « Pseudo#TAG »');
    const acc = await riot.account(id.gameName, id.tagLine);
    if (!acc) throw new HttpError(404, `Aucun compte Riot nommé ${id.gameName}#${id.tagLine}`);
    return acc;
  }

  async function update(s: Session, status: SessionStatus, error: string | null = null) {
    s.status = status;
    s.error = error;
    s.updatedAt = Date.now();
    if (!isActive(s) && s.agentId) {
      const a = await agents.get(s.agentId);
      if (a?.sessionId === s.id) await agents.setSession(a.id, null);
    }
    return store.putSession(s);
  }

  // Hands a pending session to an idle agent along with the spectator key.
  async function dispatch(s: Session) {
    if (s.status !== 'pending') return;
    const game = await riot.liveGame(s.puuid, { fresh: true });
    if (!game || game.gameId !== s.gameId) return update(s, 'ended', 'The game is over');
    const agent = await agents.claimIdle(s.id);
    if (!agent) return;
    s.agentId = agent.id;
    await update(s, 'launching');
    await agents.send(agent.id, {
      type: 'watch',
      sessionId: s.id,
      riotId: s.riotId,
      gameId: game.gameId,
      platformId: game.platformId,
      encryptionKey: game.encryptionKey,
      observerHost: game.observerHost,
      whipUrl: streamUrls(relayOf(s).publicUrl, s.id).whip,
    });
  }

  async function stop(s: Session, reason: string | null, status: SessionStatus = 'ended') {
    if (s.agentId && isActive(s)) await agents.send(s.agentId, { type: 'stop', sessionId: s.id });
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
    const session = game ? await store.activeSessionForGame(game.gameId) : null;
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
    const friends = await store.friends();
    const rows = await Promise.all(
      friends.map(async (f) => {
        let game: LiveGame | null = null;
        let error: string | null = null;
        try {
          game = await riot.liveGame(f.puuid);
        } catch (e) {
          error = (e as Error).message;
        }
        const session = game ? await store.activeSessionForGame(game.gameId) : null;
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
    if (!(await store.removeFriend(decodeURIComponent(params[0])))) throw new HttpError(404, 'Absent de la liste d’amis');
    return { status: 204 };
  });

  // ---------- watch sessions ----------

  // Start watching a player's current game. Reuses the session if someone already watches that game.
  route('POST', '/api/sessions', async ({ req }) => {
    const body = await readJson<{ riotId?: string; puuid?: string }>(req);
    const acc = await resolvePlayer(body);
    const game = await riot.liveGame(acc.puuid, { fresh: true });
    if (!game) throw new HttpError(409, `${acc.gameName}#${acc.tagLine} n’est pas en partie`);

    const existing = await store.activeSessionForGame(game.gameId);
    if (existing) return { status: 200, body: await sessionView(existing) };

    let relay: Relay;
    try {
      relay = await relays.pick((await store.sessions()).filter(isActive));
    } catch (e) {
      throw new HttpError(503, (e as Error).message);
    }

    const s: Session = {
      id: `session-${randomBytes(5).toString('hex')}`,
      puuid: acc.puuid,
      riotId: `${acc.gameName}#${acc.tagLine}`,
      gameId: game.gameId,
      platformId: game.platformId,
      agentId: null,
      status: 'pending',
      error: null,
      relay,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await store.putSession(s);
    sessionsCreated++;
    await dispatch(s);
    return { status: 201, body: await sessionView(s) };
  });

  route('GET', '/api/sessions', async () => ({
    sessions: await Promise.all((await store.sessions()).reverse().map(sessionView)),
  }));

  route('GET', '/api/sessions/:id', async ({ params }) => {
    const s = await store.session(params[0]);
    if (!s) throw new HttpError(404, 'Session introuvable');
    return sessionView(s);
  });

  // The QR code opens this app's player page (/watch/:id) on the address the viewer used to reach the app.
  route('GET', '/api/sessions/:id/qr.svg', async ({ req, params, res }) => {
    const s = await store.session(params[0]);
    if (!s) throw new HttpError(404, 'Session introuvable');
    const host = /^[\w.:\-\[\]]+$/.test(req.headers.host ?? '') ? req.headers.host : null;
    const target = host ? `http://${host}/watch/${s.id}` : streamUrls(relayOf(s).publicUrl, s.id).player;
    const svg = await QRCode.toString(target, { type: 'svg', margin: 1, width: 280 });
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=3600' });
    res.end(svg);
    return undefined;
  });

  // The ten players of the watched game, for the « follow this player » buttons.
  // Champion names and icons (Riot's Data Dragon), loaded once by the server: the page no longer depends on the
  // viewer's browser reaching Riot. A failure is retried on the next request.
  const httpFetch = deps.fetch ?? fetch;
  let champions: Promise<Record<string, { name: string; icon: string; source: string }>> | null = null;
  const championIcons = new Map<string, Buffer>();
  const championMap = () => {
    champions ??= (async () => {
      const dd = 'https://ddragon.leagueoflegends.com';
      const [v] = (await (await httpFetch(`${dd}/api/versions.json`, { signal: AbortSignal.timeout(5000) })).json()) as string[];
      const res = await httpFetch(`${dd}/cdn/${v}/data/fr_FR/champion.json`, { signal: AbortSignal.timeout(5000) });
      const data = ((await res.json()) as { data: Record<string, { key: string; name: string; image: { full: string } }> }).data;
      return Object.fromEntries(Object.values(data).map((c) => [c.key, { name: c.name, icon: `/champion/${c.image.full}`, source: `${dd}/cdn/${v}/img/champion/${c.image.full}` }]));
    })().catch(() => {
      champions = null;
      return {};
    });
    return champions;
  };

  // Icons relayed by the API (cached): some networks and browsers block Riot's image server.
  route('GET', '/champion/:file', async ({ params, res }) => {
    const file = params[0];
    let png = championIcons.get(file);
    if (!png) {
      const c = Object.values(await championMap()).find((x) => x.source.endsWith(`/${file}`));
      if (!c) throw new HttpError(404, 'Introuvable');
      const r = await httpFetch(c.source, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new HttpError(502, 'Icône indisponible');
      png = Buffer.from(await r.arrayBuffer());
      championIcons.set(file, png);
    }
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800' });
    res.end(png);
    return undefined;
  });

  route('GET', '/api/sessions/:id/players', async ({ params }) => {
    const s = await store.session(params[0]);
    if (!s) throw new HttpError(404, 'Session introuvable');
    const game = isActive(s) ? await riot.liveGame(s.puuid).catch(() => null) : null;
    if (!game || game.gameId !== s.gameId) return { players: [] };
    const map = await championMap();
    const players = game.participants.map(({ riotId, championId, teamId }) => ({
      riotId,
      championId,
      teamId,
      championName: map[String(championId)]?.name ?? null,
      championIcon: map[String(championId)]?.icon ?? null,
    }));
    return { players };
  });

  // A viewer picks the player the camera follows. The agent answers through its events (status camera).
  route('POST', '/api/sessions/:id/camera', async ({ req, params }) => {
    const s = await store.session(params[0]);
    if (!s) throw new HttpError(404, 'Session introuvable');
    const { riotId } = await readJson<{ riotId?: string }>(req);
    if (!riotId || typeof riotId !== 'string' || riotId.length > 64) throw new HttpError(400, 'Riot ID attendu');
    if (s.status !== 'streaming' || !s.agentId) throw new HttpError(409, 'La caméra se pilote seulement pendant la diffusion');
    s.camera = { riotId, state: 'pending', message: null, at: Date.now() };
    await store.putSession(s);
    await agents.send(s.agentId, { type: 'camera', sessionId: s.id, riotId });
    return { status: 202, body: { camera: s.camera } };
  });

  route('DELETE', '/api/sessions/:id', async ({ params }) => {
    const s = await store.session(params[0]);
    if (!s) throw new HttpError(404, 'Session introuvable');
    if (isActive(s)) await stop(s, 'Stopped by a viewer');
    return sessionView(s);
  });

  // ---------- agents (PC with LoL + OBS) ----------

  route('GET', '/api/agents', async () => ({
    agents: (await agents.list()).map(({ id, name, online, sessionId, lastSeen }) => ({ id, name, online, sessionId, lastSeen })),
  }));

  route('POST', '/api/agent/register', async ({ req }) => {
    checkAgent(req);
    const body = await readJson<{ name?: string; id?: string }>(req);
    const agent = await agents.register(String(body.name || 'PC').slice(0, 40), body.id);
    // An agent that restarts loses whatever it was showing.
    for (const s of await store.sessions()) {
      if (s.agentId === agent.id && isActive(s)) await update(s, 'error', 'Le PC de stream a redémarré');
    }
    void dispatchPending();
    return { id: agent.id };
  });

  // Long poll: returns queued commands, or [] after ~25 s.
  route('GET', '/api/agent/:id/commands', async ({ req, res, params }) => {
    checkAgent(req);
    if (!(await agents.get(params[0]))) throw new HttpError(404, 'Unknown agent, register again');
    void dispatchPending();
    const ctl = new AbortController();
    // res 'close' = client gone (req 'close' can fire as soon as the request is read).
    res.on('close', () => ctl.abort());
    return { commands: await agents.next(params[0], 25_000, ctl.signal) };
  });

  route('POST', '/api/agent/:id/events', async ({ req, params }) => {
    checkAgent(req);
    const agent = await agents.get(params[0]);
    if (!agent) throw new HttpError(404, 'Unknown agent, register again');
    await agents.touch(agent.id);
    const ev = await readJson<{ sessionId?: string; status?: string; error?: string; riotId?: string; message?: string; ok?: boolean }>(req);
    const s = ev.sessionId ? await store.session(ev.sessionId) : null;
    if (!s || s.agentId !== agent.id) throw new HttpError(404, 'Session not assigned to this agent');
    if (!isActive(s)) return { status: 204 };
    if (ev.status === 'camera') {
      if (s.camera && s.camera.riotId === ev.riotId) {
        s.camera = { ...s.camera, state: ev.ok ? 'ok' : 'error', message: String(ev.message ?? '').slice(0, 300) || null, at: Date.now() };
        await store.putSession(s);
      }
      return { status: 204 };
    }
    if (ev.status === 'streaming') await update(s, 'streaming');
    else if (ev.status === 'error') await update(s, 'error', String(ev.error ?? 'Agent error').slice(0, 300));
    else if (ev.status === 'ended') await update(s, 'ended', ev.error ?? null);
    else throw new HttpError(400, 'status must be streaming, error, ended or camera');
    return { status: 204 };
  });

  // ---------- misc ----------

  route('GET', '/health', async () => ({ ok: true }));

  // Prometheus text format: app state (PCs, sessions, friends), HTTP traffic, Node process.
  route('GET', '/metrics', async ({ res }) => {
    const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const out: string[] = [];
    const metric = (name: string, type: string, help: string, rows: [Record<string, string>, number][]) => {
      out.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
      for (const [labels, v] of rows) {
        const l = Object.entries(labels).map(([k, x]) => `${k}="${esc(x)}"`).join(',');
        out.push(`${name}${l ? `{${l}}` : ''} ${v}`);
      }
    };
    const list = await agents.list();
    const sessions = await store.sessions();
    const statuses: SessionStatus[] = ['pending', 'launching', 'streaming', 'ended', 'error'];
    metric('lol_agents', 'gauge', 'Stream PCs known to the API, by state.', [
      [{ state: 'online' }, list.filter((a) => a.online).length],
      [{ state: 'busy' }, list.filter((a) => a.online && a.sessionId).length],
      [{ state: 'offline' }, list.filter((a) => !a.online).length],
    ]);
    metric('lol_sessions', 'gauge', 'Watch sessions, by status.', statuses.map((st) => [{ status: st }, sessions.filter((s) => s.status === st).length]));
    metric('lol_sessions_created_total', 'counter', 'Watch sessions created since the API started.', [[{}, sessionsCreated]]);
    metric('lol_friends', 'gauge', 'Players in the friends list.', [[{}, (await store.friends()).length]]);
    metric('lol_http_requests_total', 'counter', 'HTTP requests, by route and status.', [...httpCount].map(([k, v]) => {
      const [method, route, status] = k.split('|');
      return [{ method, route, status }, v];
    }));
    metric('lol_http_request_seconds_total', 'counter', 'Time spent answering HTTP requests, by route.', [...httpSeconds].map(([k, v]) => {
      const [method, route] = k.split('|');
      return [{ method, route }, v];
    }));
    const cpu = process.cpuUsage();
    const mem = process.memoryUsage();
    metric('process_cpu_seconds_total', 'counter', 'CPU time used by the API process.', [[{}, (cpu.user + cpu.system) / 1e6]]);
    metric('process_resident_memory_bytes', 'gauge', 'Resident memory of the API process.', [[{}, mem.rss]]);
    metric('nodejs_heap_used_bytes', 'gauge', 'V8 heap in use.', [[{}, mem.heapUsed]]);
    metric('process_uptime_seconds', 'gauge', 'Seconds since the API started.', [[{}, (Date.now() - startedAt) / 1000]]);
    res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' });
    res.end(out.join('\n') + '\n');
    return undefined;
  });

  // Load test route (k6 + HPA): bounded local CPU work, no Riot call, no database.
  route('GET', '/api/load', async ({ url }) => {
    const rounds = Math.min(Math.max(Number(url.searchParams.get('rounds')) || 20_000, 1_000), 200_000);
    const t0 = performance.now();
    pbkdf2Sync('lolwatch', 'load-test', rounds, 32, 'sha256');
    return { rounds, ms: Math.round(performance.now() - t0) };
  });
  route('GET', '/', async ({ res }) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(webPage(deps.grafanaPublicUrl ?? ''));
    return undefined;
  });
  route('GET', '/watch/:id', async ({ params, res }) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(watchPage(decodeURIComponent(params[0])));
    return undefined;
  });
  route('GET', '/manifest.webmanifest', async ({ res }) => {
    res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public, max-age=3600' });
    res.end(manifest);
    return undefined;
  });
  route('GET', '/sw.js', async ({ res }) => {
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(serviceWorker);
    return undefined;
  });
  route('GET', '/icon-:size.png', async ({ params, res }) => {
    const png = pwaIcons[params[0]];
    if (!png) throw new HttpError(404, 'Introuvable');
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
    res.end(png);
    return undefined;
  });
  route('GET', '/invade.css', async ({ res }) => {
    res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' });
    res.end(invadeCss);
    return undefined;
  });

  // ---------- background jobs ----------

  let dispatching = false;
  async function dispatchPending() {
    if (dispatching) return;
    dispatching = true;
    try {
      for (const s of await store.sessions()) if (s.status === 'pending') await dispatch(s);
    } catch (e) {
      console.error('dispatch failed:', (e as Error).message);
    } finally {
      dispatching = false;
    }
  }

  // Ends sessions whose game finished, and frees agents that vanished.
  // With several API pods, only the leader runs it (see DataStore.leader).
  async function sweep() {
    if (!(await store.leader())) return;
    for (const s of await store.sessions()) {
      if (!isActive(s)) continue;
      try {
        const agent = s.agentId ? await agents.get(s.agentId) : null;
        if (s.agentId && (!agent || !agent.online)) {
          await update(s, 'error', 'Le PC de stream s’est déconnecté');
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
    const t0 = performance.now();
    let routeLabel = 'unmatched';
    res.on('finish', () => {
      const key = `${req.method}|${routeLabel}|${res.statusCode}`;
      httpCount.set(key, (httpCount.get(key) ?? 0) + 1);
      const rk = `${req.method}|${routeLabel}`;
      httpSeconds.set(rk, (httpSeconds.get(rk) ?? 0) + (performance.now() - t0) / 1000);
    });
    let methodMismatch = false;
    for (const [method, re, h, pattern] of routes) {
      const m = re.exec(path);
      if (!m) continue;
      if (method !== req.method) {
        methodMismatch = true;
        continue;
      }
      routeLabel = pattern;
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
        if (!res.headersSent) send(res, status, { error: status === 500 ? 'Erreur interne' : (e as Error).message });
        return;
      }
    }
    send(res, methodMismatch ? 405 : 404, { error: methodMismatch ? 'Méthode non autorisée' : 'Introuvable' });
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
