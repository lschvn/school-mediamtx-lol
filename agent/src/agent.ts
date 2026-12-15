// PC agent: runs next to the League client and OBS, takes orders from the API.
//   watch -> LCU launches the spectator, OBS captures the game window and publishes over WHIP
//   stop  -> OBS stops, the spectator window is closed
//
// Configuration: environment variables, or agent/.env (see .env.example).
// AGENT_DRY_RUN=1 logs the orders without touching LoL or OBS (to test the API from any machine).

import { hostname } from 'node:os';
import { loadConfig, pauseBeforeExit, savedFile } from './config.ts';
import { setupObs } from './obs-setup.ts';
import { enableReplayApi, focusPlayer } from './camera.ts';
import { defaultLolDir, gameRunning, launchSpectator, quitSpectator, spectatorDialogOpen, waitForGame } from './lcu.ts';
import { Obs, prepareScene, startWhip, stopStream } from './obs.ts';

await loadConfig();

// Local OBS: enable its WebSocket server and Simple output mode, start it, and use the password it was given.
// OBS_SETUP=0 keeps OBS untouched (then OBS_WS_PASSWORD must be set by hand).
const obsUrl0 = process.env.OBS_WS_URL ?? 'ws://127.0.0.1:4455';
if (process.env.AGENT_DRY_RUN !== '1' && process.env.OBS_SETUP !== '0' && /^wss?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(obsUrl0)) {
  try {
    process.env.OBS_WS_PASSWORD = await setupObs((...a) => console.log(new Date().toLocaleTimeString(), ...a));
  } catch (e) {
    console.error((e as Error).message);
  }
}

const missing: string[] = [];
const env = (k: string, d?: string) => {
  const v = process.env[k] ?? d;
  if (v === undefined) missing.push(k);
  return v ?? '';
};

const cfg = {
  api: env('API_URL').replace(/\/+$/, ''),
  token: env('AGENT_TOKEN'),
  name: env('AGENT_NAME', hostname()),
  lolDir: env('LOL_DIR', defaultLolDir()),
  obsUrl: env('OBS_WS_URL', 'ws://127.0.0.1:4455'),
  obsPassword: env('OBS_WS_PASSWORD', ''),
  dryRun: env('AGENT_DRY_RUN', '') === '1',
  video: {
    width: Number(env('VIDEO_WIDTH', '1280')),
    height: Number(env('VIDEO_HEIGHT', '720')),
    fps: Number(env('VIDEO_FPS', '30')),
    kbps: Number(env('VIDEO_KBPS', '3000')),
  },
};

if (missing.length) {
  console.error(`Missing ${missing.join(', ')}. Copy agent/.env.example to agent/.env and fill it in, or use an executable built by scripts/build-agent.sh.`);
  await pauseBeforeExit();
  process.exit(1);
}

type Command =
  | { type: 'watch'; sessionId: string; riotId?: string; gameId: number; platformId: string; encryptionKey: string; observerHost: string; whipUrl: string }
  | { type: 'stop'; sessionId: string }
  | { type: 'camera'; sessionId: string; riotId: string };

const obs = new Obs(cfg.obsUrl, cfg.obsPassword);
const log = (...a: unknown[]) => console.log(new Date().toLocaleTimeString(), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(cfg.api + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-agent-token': cfg.token },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(40_000),
  });
  if (res.status === 401) throw Object.assign(new Error(`The API refused AGENT_TOKEN. Ask the admin for the current one, then delete ${savedFile} to enter it again.`), { fatal: true });
  if (res.status === 404 && path.startsWith('/api/agent/')) throw Object.assign(new Error('unknown agent'), { reregister: true });
  if (!res.ok) throw new Error(`API ${method} ${path}: ${res.status}`);
  return (res.status === 204 ? null : await res.json()) as T;
}

const report = (sessionId: string, status: 'streaming' | 'error' | 'ended', error?: string) =>
  api('POST', `/api/agent/${agentId}/events`, { sessionId, status, error }).catch((e) => log('report failed:', (e as Error).message));

let agentId = '';
let current: { sessionId: string; abort: AbortController } | null = null;

async function watch(cmd: Extract<Command, { type: 'watch' }>) {
  current?.abort.abort();
  const abort = new AbortController();
  current = { sessionId: cmd.sessionId, abort };
  log(`watch ${cmd.platformId} game ${cmd.gameId} -> ${cmd.whipUrl}`);
  if (cfg.dryRun) {
    log('[dry run] would launch the spectator and start OBS');
    return report(cmd.sessionId, 'streaming');
  }
  try {
    await prepareScene(obs, cfg.video);
    await quitSpectator(cfg.lolDir); // a previous game still open would block the launch
    // Lets viewers move the camera (Replay API), read by the game when it starts.
    if (await enableReplayApi(cfg.lolDir).catch(() => false)) log('Replay API enabled in game.cfg (camera control)');
    await launchSpectator(cfg.lolDir, cmd);
    // Riot delays spectating a friend: the game window opens 2 to 3 minutes after the launch.
    log('spectator launched, waiting for the game window (Riot delays spectating by a few minutes)…');
    await waitForGame(360_000, abort.signal);
    // Let the loading screen draw before publishing.
    await sleep(3000);
    if (abort.signal.aborted) return;
    await startWhip(obs, cmd.whipUrl);
    log('OBS is streaming');
    await report(cmd.sessionId, 'streaming');
    void watchGameExit(cmd.sessionId, abort.signal);
    if (cmd.riotId) void followWatched(cmd.sessionId, cmd.riotId, abort.signal);
  } catch (e) {
    if (abort.signal.aborted) return;
    log('watch failed:', (e as Error).message);
    await stopStream(obs);
    await report(cmd.sessionId, 'error', (e as Error).message);
    if (current?.sessionId === cmd.sessionId) current = null;
  }
}

// The game window can close on its own (replay data unavailable, game over): stop OBS and tell the API.
// Riot can also refuse the spectator (the player is not an online friend of this PC's account): the game
// then stays open behind an error dialog, which only shows up in the first moments.
const REFUSAL_WINDOW_MS = 180_000;
const REFUSED = "Riot a refusé le mode spectateur : le joueur doit être ami (et en ligne) avec le compte Riot du PC de stream";

async function watchGameExit(sessionId: string, signal: AbortSignal) {
  const started = Date.now();
  while (!signal.aborted) {
    await sleep(5000);
    if (signal.aborted || current?.sessionId !== sessionId) return;
    const refused = Date.now() - started < REFUSAL_WINDOW_MS && (await spectatorDialogOpen());
    if (signal.aborted || current?.sessionId !== sessionId) return;
    if (!refused && (await gameRunning())) continue;
    log(refused ? 'the spectator shows a connection error, stopping OBS' : 'the spectator window closed, stopping OBS');
    current = null;
    await stopStream(obs);
    if (refused) await quitSpectator(cfg.lolDir);
    await report(sessionId, 'error', refused ? REFUSED : 'Le spectateur s’est fermé (partie terminée ou données de replay indisponibles)');
    return;
  }
}

// The spectator starts on Riot's directed camera, which wanders: lock it on the watched player as soon
// as the game accepts it (the loading screen can last a while).
async function followWatched(sessionId: string, riotId: string, signal: AbortSignal) {
  for (let i = 0; i < 40 && !signal.aborted && current?.sessionId === sessionId; i++) {
    try {
      log(`camera follows ${await focusPlayer(riotId)}`);
      return;
    } catch {
      await sleep(5000);
    }
  }
}

async function camera(cmd: Extract<Command, { type: 'camera' }>) {
  if (current?.sessionId !== cmd.sessionId) return;
  try {
    const who = await focusPlayer(cmd.riotId);
    log(`camera follows ${who}`);
    await api('POST', `/api/agent/${agentId}/events`, { sessionId: cmd.sessionId, status: 'camera', riotId: cmd.riotId, ok: true, message: who });
  } catch (e) {
    log('camera:', (e as Error).message);
    await api('POST', `/api/agent/${agentId}/events`, { sessionId: cmd.sessionId, status: 'camera', riotId: cmd.riotId, ok: false, message: (e as Error).message }).catch(() => {});
  }
}

async function stop(cmd: Extract<Command, { type: 'stop' }>) {
  if (current && current.sessionId !== cmd.sessionId) return;
  current?.abort.abort();
  current = null;
  log(`stop ${cmd.sessionId}`);
  if (cfg.dryRun) return;
  await stopStream(obs);
  await quitSpectator(cfg.lolDir);
}

async function register() {
  const { id } = await api<{ id: string }>('POST', '/api/agent/register', { name: cfg.name, id: agentId || undefined });
  agentId = id;
  log(`registered as "${cfg.name}" (${id}) on ${cfg.api}`);
}

async function main() {
  log(`LoL Watch agent${cfg.dryRun ? ' (dry run)' : ''} — LoL: ${cfg.lolDir}, OBS: ${cfg.obsUrl}`);
  if (!cfg.dryRun) {
    try {
      await obs.connect();
      log('OBS connected');
    } catch (e) {
      log('warning:', (e as Error).message);
    }
  }
  let backoff = 1000;
  for (;;) {
    try {
      if (!agentId) await register();
      const { commands } = await api<{ commands: Command[] }>('GET', `/api/agent/${agentId}/commands`);
      backoff = 1000;
      for (const c of commands) {
        // Watch runs in the background so a "stop" can arrive while the game loads.
        if (c.type === 'watch') void watch(c);
        else if (c.type === 'camera') void camera(c);
        else await stop(c);
      }
    } catch (e) {
      const err = e as Error & { fatal?: boolean; reregister?: boolean };
      if (err.fatal) {
        console.error(err.message);
        await pauseBeforeExit();
        process.exit(1);
      }
      if (err.reregister) agentId = '';
      log(`API unreachable (${err.message}), retrying in ${backoff / 1000}s`);
      await sleep(backoff);
      backoff = Math.min(backoff * 2, 30_000);
    }
  }
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    if (current) await report(current.sessionId, 'ended', 'The agent was stopped');
    if (!cfg.dryRun) await stopStream(obs);
    obs.close();
    process.exit(0);
  });
}

void main();
