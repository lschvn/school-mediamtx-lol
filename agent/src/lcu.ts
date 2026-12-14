// League Client Update (LCU) local API: launch and quit the spectator.
// Credentials come from the client's lockfile: "name:pid:port:password:protocol".

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type Lockfile = { pid: number; port: number; password: string; protocol: string };

export function defaultLolDir() {
  return process.platform === 'darwin' ? '/Applications/League of Legends.app/Contents/LoL' : 'C:\\Riot Games\\League of Legends';
}

export function parseLockfile(text: string): Lockfile {
  const [, pid, port, password, protocol] = text.trim().split(':');
  if (!port || !password) throw new Error('Unreadable lockfile');
  return { pid: Number(pid), port: Number(port), password, protocol: protocol || 'https' };
}

export async function readLockfile(lolDir: string): Promise<Lockfile> {
  try {
    return parseLockfile(await readFile(join(lolDir, 'lockfile'), 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Le client League of Legends n’est pas lancé sur le PC de stream (pas de lockfile dans ${lolDir}). Le lancer et se connecter.`);
    }
    throw e;
  }
}

// The LCU uses a self-signed certificate on 127.0.0.1, so TLS checks are off for this one call only.
function lcuRequest(lock: Lockfile, method: string, path: string, body?: unknown): Promise<{ status: number; text: string }> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: lock.port,
        path,
        method,
        rejectUnauthorized: false,
        timeout: 10_000,
        headers: {
          authorization: 'Basic ' + Buffer.from(`riot:${lock.password}`).toString('base64'),
          accept: 'application/json',
          ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('LCU timeout')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

export type WatchOrder = { riotId?: string; observerHost: string; encryptionKey: string; gameId: number; platformId: string };

type ChatFriend = { gameName?: string; gameTag?: string; puuid?: string; lol?: { gameId?: string; gameStatus?: string; spectatorKey?: string; puuid?: string } };

// The friend entry of a Riot ID in the client's friends list, as Riot only lets online friends be watched.
export function findFriend(friends: ChatFriend[], riotId: string) {
  const want = riotId.trim().toLowerCase();
  return friends.find((f) => `${f.gameName ?? ''}#${f.gameTag ?? ''}`.toLowerCase() === want);
}

// States where the account of the stream PC is queueing for its own game and cannot open a spectator.
// (ChampSelect is not one: the client also shows it while it waits out the spectator delay.)
const BUSY_PHASES = ['Matchmaking', 'ReadyCheck'];

// Launches the spectator the way the client does for a friend: their spectator key comes from their presence.
// Riot refuses the brief's call (watch/launch with the public observer key) since the friends-only rule,
// so that call is only kept for orders without a Riot ID.
export async function launchSpectator(lolDir: string, o: WatchOrder) {
  const lock = await readLockfile(lolDir);
  const phase = await lcuRequest(lock, 'GET', '/lol-gameflow/v1/gameflow-phase');
  if (phase.status === 200 && BUSY_PHASES.includes(JSON.parse(phase.text)))
    throw new Error('Le compte Riot du PC de stream est en file d’attente : il ne peut pas regarder une partie.');
  if (o.riotId) {
    const res = await lcuRequest(lock, 'GET', '/lol-chat/v1/friends');
    const friend = res.status === 200 ? findFriend(JSON.parse(res.text) as ChatFriend[], o.riotId) : undefined;
    if (!friend) throw new Error(`${o.riotId} n’est pas dans les amis du compte Riot du PC de stream : Riot ne permet de regarder que ses amis. L’ajouter en ami sur ce compte.`);
    const key = friend.lol?.spectatorKey;
    const puuid = friend.lol?.puuid || friend.puuid;
    if (!key || !puuid || friend.lol?.gameStatus !== 'inGame')
      throw new Error(`Le client LoL ne voit pas ${o.riotId} en partie (statut « ${friend.lol?.gameStatus ?? 'inconnu'} »). Réessayer dans un instant.`);
    const launch = await lcuRequest(lock, 'POST', '/lol-spectator/v1/spectate/launch', {
      dropInSpectateGameId: friend.gameName ?? '',
      gameQueueType: '',
      allowObserveMode: 'ALL',
      puuid,
      spectatorKey: key,
    });
    if (launch.status >= 300) throw new Error(`Le client League of Legends a refusé de lancer le spectateur (HTTP ${launch.status}) ${launch.text.slice(0, 200)}`);
    return;
  }
  const args = [`spectator ${o.observerHost} ${o.encryptionKey} ${o.gameId} ${o.platformId}`, '-UseRads', '-GameBaseDir=..'];
  const res = await lcuRequest(lock, 'POST', '/lol-gameflow/v1/watch/launch', args);
  if (res.status >= 300) throw new Error(`Le client League of Legends a refusé de lancer le spectateur (HTTP ${res.status}) ${res.text.slice(0, 200)}`);
}

const GAME_PROCESS = process.platform === 'darwin' ? 'LeagueofLegends' : 'League of Legends.exe';

export async function gameRunning(): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run('tasklist', ['/FI', `IMAGENAME eq ${GAME_PROCESS}`, '/NH']);
      return stdout.includes(GAME_PROCESS);
    }
    await run('pgrep', ['-x', GAME_PROCESS]);
    return true;
  } catch {
    return false;
  }
}

// When Riot refuses the spectator (only online friends can be watched), the game stays open behind an
// "Échec de la connexion" dialog: a standard Windows dialog (class #32770) owned by the game process.
const DIALOG_CHECK = `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class LwDlg {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  public static bool Has(int[] pids) {
    bool found = false;
    EnumWindows((h, l) => {
      int pid; GetWindowThreadProcessId(h, out pid);
      if (Array.IndexOf(pids, pid) < 0 || !IsWindowVisible(h)) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() == "#32770") { found = true; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@
$p = @(Get-Process 'League of Legends' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
if ($p.Count -and [LwDlg]::Has($p)) { 'dialog' }`;

export async function spectatorDialogOpen(): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', DIALOG_CHECK], { timeout: 15_000 });
    return stdout.includes('dialog');
  } catch {
    return false;
  }
}

// Leaving the spectator = closing the game window, then telling the client: otherwise it stays in
// "Reconnect" and refuses the next spectator ("Already in game"). The client itself stays open.
export async function quitSpectator(lolDir?: string) {
  if (await gameRunning()) {
    if (process.platform === 'win32') await run('taskkill', ['/IM', GAME_PROCESS, '/F']).catch(() => {});
    else await run('pkill', ['-x', GAME_PROCESS]).catch(() => {});
  }
  if (!lolDir) return;
  const lock = await readLockfile(lolDir).catch(() => null);
  if (!lock) return;
  for (let i = 0; i < 10; i++) {
    const phase = await lcuRequest(lock, 'GET', '/lol-gameflow/v1/gameflow-phase').catch(() => null);
    const p = phase?.status === 200 ? (JSON.parse(phase.text) as string) : 'None';
    if (!['InProgress', 'Reconnect', 'WaitingForStats', 'PreEndOfGame', 'EndOfGame', 'ChampSelect', 'GameStart'].includes(p)) return;
    await lcuRequest(lock, 'POST', '/lol-gameflow/v1/spectate/quit').catch(() => null);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export async function waitForGame(timeoutMs: number, signal?: AbortSignal) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (signal?.aborted) throw new Error('Cancelled');
    if (await gameRunning()) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('La fenêtre du spectateur ne s’est pas ouverte à temps');
}
