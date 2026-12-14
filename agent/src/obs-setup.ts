// Configures OBS by itself so nobody has to open its menus:
//   - obs-websocket server enabled on 4455, with a password the agent reads back (no question to ask)
//   - Settings > Output > Output Mode: Simple (the agent sets the bitrate of that mode)
// OBS reads these files at startup and rewrites them when it quits, so when something must change the agent
// closes OBS, writes the files, then starts OBS again. When nothing changes, it only starts OBS if it is closed.

import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, posix, win32 } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const OBS_PORT = 4455;

export function obsConfigDir(platform = process.platform, env = process.env, home = homedir()) {
  // Separators of the target platform, not of the machine running the code (tests run everywhere).
  if (platform === 'win32') return win32.join(env.APPDATA ?? win32.join(home, 'AppData', 'Roaming'), 'obs-studio');
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', 'obs-studio');
  return posix.join(env.XDG_CONFIG_HOME ?? posix.join(home, '.config'), 'obs-studio');
}

const WIN_OBS = [
  join(process.env.ProgramFiles ?? 'C:\\Program Files', 'obs-studio', 'bin', '64bit', 'obs64.exe'),
  join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'obs-studio', 'bin', '64bit', 'obs64.exe'),
];

// ---- INI files (OBS writes them with a UTF-8 BOM on Windows) ----

export function iniGet(text: string, section: string, key: string): string | undefined {
  let current = '';
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    const s = /^\[(.+)\]$/.exec(line);
    if (s) current = s[1];
    else if (current === section && line.startsWith(`${key}=`)) return line.slice(key.length + 1);
  }
  return undefined;
}

export function iniSet(text: string, section: string, key: string, value: string): string {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let current = '';
  let sectionEnd = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const s = /^\[(.+)\]$/.exec(line);
    if (s) current = s[1];
    else if (current === section && line.startsWith(`${key}=`)) {
      lines[i] = `${key}=${value}`;
      return bom + lines.join(eol);
    }
    if (current === section && line) sectionEnd = i;
  }
  if (sectionEnd >= 0) lines.splice(sectionEnd + 1, 0, `${key}=${value}`);
  else {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    if (lines.length) lines.push('');
    lines.push(`[${section}]`, `${key}=${value}`, '');
  }
  return bom + lines.join(eol);
}

// ---- What must be written ----

type WsConfig = {
  alerts_enabled?: boolean;
  auth_required?: boolean;
  first_load?: boolean;
  server_enabled?: boolean;
  server_password?: string;
  server_port?: number;
};

// Folder of the profile OBS opens (user.ini since OBS 31, global.ini before), else the first profile.
export function currentProfileDir(dir: string): string | undefined {
  const profiles = join(dir, 'basic', 'profiles');
  if (!existsSync(profiles)) return undefined;
  for (const f of ['user.ini', 'global.ini']) {
    const p = join(dir, f);
    if (!existsSync(p)) continue;
    const name = iniGet(readFileSync(p, 'utf8'), 'Basic', 'ProfileDir');
    if (name && existsSync(join(profiles, name))) return join(profiles, name);
  }
  const first = readdirSync(profiles, { withFileTypes: true }).find((d) => d.isDirectory());
  return first ? join(profiles, first.name) : undefined;
}

export type Plan = { password: string; writes: { path: string; content: string }[] };

// Pure: reads the current files and returns the password and the files to rewrite (none if all is set).
export function planObsConfig(dir: string): Plan {
  const writes: Plan['writes'] = [];

  const wsPath = join(dir, 'plugin_config', 'obs-websocket', 'config.json');
  let ws: WsConfig = {};
  try {
    ws = JSON.parse(readFileSync(wsPath, 'utf8')) as WsConfig;
  } catch {}
  const password = ws.server_password && ws.server_password.length >= 6 ? ws.server_password : randomBytes(12).toString('hex');
  const wanted: WsConfig = { ...ws, alerts_enabled: false, auth_required: true, first_load: false, server_enabled: true, server_password: password, server_port: OBS_PORT };
  if (JSON.stringify(wanted) !== JSON.stringify(ws)) writes.push({ path: wsPath, content: JSON.stringify(wanted, null, 4) });

  const profile = currentProfileDir(dir);
  if (profile) {
    const iniPath = join(profile, 'basic.ini');
    const text = existsSync(iniPath) ? readFileSync(iniPath, 'utf8') : '';
    if (iniGet(text, 'Output', 'Mode') !== 'Simple') writes.push({ path: iniPath, content: iniSet(text, 'Output', 'Mode', 'Simple') });
  }
  return { password, writes };
}

// ---- OBS process ----

async function obsRunning(): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run('tasklist', ['/FI', 'IMAGENAME eq obs64.exe', '/NH']);
      return stdout.toLowerCase().includes('obs64.exe');
    }
    await run('pgrep', ['-x', 'obs']);
    return true;
  } catch {
    return false;
  }
}

async function quitObs() {
  // Polite close first, so OBS saves its scenes; forced after 20 s.
  if (process.platform === 'win32') await run('taskkill', ['/IM', 'obs64.exe']).catch(() => {});
  else if (process.platform === 'darwin') await run('osascript', ['-e', 'quit app "OBS"']).catch(() => {});
  else await run('pkill', ['-x', 'obs']).catch(() => {});
  for (let i = 0; i < 40 && (await obsRunning()); i++) await sleep(500);
  if (await obsRunning()) {
    if (process.platform === 'win32') await run('taskkill', ['/IM', 'obs64.exe', '/F']).catch(() => {});
    else await run('pkill', ['-9', '-x', 'obs']).catch(() => {});
    await sleep(1000);
  }
}

// Written once on a PC where OBS was never opened (user.ini since OBS 31, global.ini before).
export const FIRST_RUN_INI = '[General]\r\nFirstRun=true\r\nEnableAutoUpdates=false\r\n';

function obsInstalled(): boolean {
  if (process.platform === 'win32') return WIN_OBS.some((p) => existsSync(p));
  if (process.platform === 'darwin') return existsSync('/Applications/OBS.app');
  return true;
}

function startObs(): boolean {
  const opts = { detached: true, stdio: 'ignore' as const };
  if (process.platform === 'win32') {
    const exe = WIN_OBS.find((p) => existsSync(p));
    if (!exe) return false;
    // OBS must start from its own folder, otherwise it can't find its locale files.
    spawn(exe, ['--disable-shutdown-check'], { ...opts, cwd: dirname(exe) }).unref();
    return true;
  }
  if (process.platform === 'darwin') {
    if (!existsSync('/Applications/OBS.app')) return false;
    spawn('open', ['-a', 'OBS', '--args', '--disable-shutdown-check'], opts).unref();
    return true;
  }
  spawn('obs', ['--disable-shutdown-check'], opts).on('error', () => {}).unref();
  return true;
}

async function waitForPort(timeoutMs: number) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const ok = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${OBS_PORT}`, 'obswebsocket.json');
      ws.addEventListener('open', () => (ws.close(), resolve(true)), { once: true });
      ws.addEventListener('error', () => resolve(false), { once: true });
    });
    if (ok) return true;
    await sleep(1000);
  }
  return false;
}

// Returns the WebSocket password, or throws with a message a person can act on.
export async function setupObs(log: (...a: unknown[]) => void): Promise<string> {
  const dir = obsConfigDir();
  if (!existsSync(dir)) {
    if (!obsInstalled()) throw new Error("OBS est introuvable. L'installer (https://obsproject.com, version 30 ou plus) puis relancer l'agent.");
    // OBS installed but never opened: mark its first-run wizard as done and turn off the update prompt,
    // so it starts without any window to answer. OBS creates its default profile (Simple output) itself.
    mkdirSync(dir, { recursive: true });
    for (const f of ['user.ini', 'global.ini']) writeFileSync(join(dir, f), FIRST_RUN_INI);
    log('OBS: première utilisation, configuration initiale créée');
  }
  const plan = planObsConfig(dir);
  const running = await obsRunning();
  if (plan.writes.length) {
    if (running) {
      log('OBS: fermeture pour appliquer la configuration (WebSocket, mode de sortie)…');
      await quitObs();
    }
    for (const w of plan.writes) {
      mkdirSync(dirname(w.path), { recursive: true });
      writeFileSync(w.path, w.content);
    }
    log('OBS: configuration écrite (serveur WebSocket activé, sortie en mode Simple)');
  }
  if (plan.writes.length || !running) {
    if (!startObs()) throw new Error("OBS est introuvable. L'installer (https://obsproject.com) puis relancer l'agent.");
    log('OBS: démarrage…');
  }
  if (!(await waitForPort(60_000))) log(`OBS: le serveur WebSocket ne répond pas encore sur le port ${OBS_PORT}`);
  return plan.password;
}
