// Camera control while spectating: the viewer picks a player on their phone, the agent points the
// spectator camera at them through the game's local Replay API (https://127.0.0.1:2999, self-signed).
// The game only opens that API when game.cfg says EnableReplayApi=1, and Riot's directed camera
// ([Replay] EnableDirectedCamera) takes the camera back from any selection: both are read when the game starts.

import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { request } from 'node:https';
import { join } from 'node:path';

// Sets key=value in [section] of an ini file, adding the key or the section when missing.
export function withIni(cfg: string, section: string, key: string, value: string): string {
  const nl = cfg.includes('\r\n') ? '\r\n' : '\n';
  const lines = cfg.split(/\r?\n/);
  let inSection = false;
  let header = -1;
  for (let i = 0; i < lines.length; i++) {
    const h = /^\[(.+)\]\s*$/.exec(lines[i]);
    if (h) {
      inSection = h[1] === section;
      if (inSection) header = i;
      continue;
    }
    if (inSection && lines[i].split('=')[0].trim() === key) {
      if (lines[i] === `${key}=${value}`) return cfg;
      lines[i] = `${key}=${value}`;
      return lines.join(nl);
    }
  }
  if (header < 0) return `[${section}]${nl}${key}=${value}${nl}${cfg}`;
  lines.splice(header + 1, 0, `${key}=${value}`);
  return lines.join(nl);
}

// Replay API on (camera control), Riot's directed camera off (it takes the camera back from any selection).
export const withReplayApi = (cfg: string) =>
  withIni(withIni(cfg, 'General', 'EnableReplayApi', '1'), 'Replay', 'EnableDirectedCamera', '0');

export async function enableReplayApi(lolDir: string): Promise<boolean> {
  const file = join(lolDir, 'Config', 'game.cfg');
  const before = await readFile(file, 'utf8').catch(() => '');
  const after = withReplayApi(before);
  if (after === before) return false;
  await writeFile(file, after, 'utf8');
  return true;
}

function gameRequest(method: string, path: string, body?: unknown): Promise<{ status: number; text: string }> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: 2999,
        path,
        method,
        rejectUnauthorized: false,
        timeout: 5000,
        headers: { accept: 'application/json', ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}) },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('game API timeout')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

export type GamePlayer = { riotId: string; gameName: string; championName: string; team: string };

export async function gamePlayers(): Promise<GamePlayer[]> {
  const res = await gameRequest('GET', '/liveclientdata/playerlist');
  if (res.status !== 200) throw new Error('La partie n’est pas encore affichée sur le PC de stream');
  const list = JSON.parse(res.text) as { riotId?: string; riotIdGameName?: string; summonerName?: string; championName?: string; team?: string }[];
  return list.map((p) => {
    const riotId = p.riotId ?? p.summonerName ?? '';
    return { riotId, gameName: p.riotIdGameName ?? riotId.split('#')[0], championName: p.championName ?? '', team: p.team ?? '' };
  });
}

// Finds the player whatever the case, by full Riot ID or by name alone.
export function findPlayer(players: GamePlayer[], riotId: string) {
  const want = riotId.trim().toLowerCase();
  const name = want.split('#')[0];
  return players.find((p) => p.riotId.toLowerCase() === want) ?? players.find((p) => p.gameName.toLowerCase() === name);
}

// Where a player's portrait sits in the spectator HUD: blue team (ORDER) on the left, red (CHAOS) on the
// right, in the order of the game's player list (top, jungle, mid, bottom, support).
export function portraitSlot(players: GamePlayer[], p: GamePlayer): { side: 'left' | 'right'; slot: number } | null {
  const team = players.filter((x) => x.team === p.team);
  const slot = team.indexOf(p);
  if (slot < 0 || slot > 4) return null;
  return { side: p.team === 'CHAOS' ? 'right' : 'left', slot };
}

// Double-clicks the portrait: in a live spectated game this is what locks the camera on a player (the Replay
// API only selects). Windows only. The game window comes to the front and the mouse goes back where it was.
const CLICK_PS = `
param([string]$Side, [int]$Slot)
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class LW {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
$h = (Get-Process 'League of Legends' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle
if (-not $h) { Write-Output 'no-window'; exit 2 }
if ([LW]::IsIconic($h)) { [LW]::ShowWindow($h, 9) | Out-Null; Start-Sleep -Milliseconds 800 }
[LW]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [LW]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
[LW]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 300
$r = New-Object LW+RECT; [LW]::GetClientRect($h, [ref]$r) | Out-Null
$w = $r.R - $r.L; $ht = $r.B - $r.T
$fx = if ($Side -eq 'left') { 0.027 } else { 0.973 }
$fy = @(0.163, 0.258, 0.353, 0.448, 0.543)[$Slot]
$p = New-Object LW+POINT; $p.X = [int]($w * $fx); $p.Y = [int]($ht * $fy)
[LW]::ClientToScreen($h, [ref]$p) | Out-Null
$old = New-Object LW+POINT; [LW]::GetCursorPos([ref]$old) | Out-Null
[LW]::SetCursorPos($p.X, $p.Y) | Out-Null; Start-Sleep -Milliseconds 80
foreach ($i in 1..2) { [LW]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 30; [LW]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 70 }
Start-Sleep -Milliseconds 100
# A mouse left on a screen edge scrolls the map away from the player: park it in the middle of the game instead.
$tl = New-Object LW+POINT; [LW]::ClientToScreen($h, [ref]$tl) | Out-Null
$m = 12
if ($old.X -le $tl.X + $m -or $old.Y -le $tl.Y + $m -or $old.X -ge $tl.X + $w - $m -or $old.Y -ge $tl.Y + $ht - $m) {
  [LW]::SetCursorPos($tl.X + [int]($w / 2), $tl.Y + [int]($ht / 2)) | Out-Null
} else { [LW]::SetCursorPos($old.X, $old.Y) | Out-Null }
Write-Output 'ok'
`;

function clickPortrait(side: 'left' | 'right', slot: number): Promise<void> {
  const script = `& { ${CLICK_PS} } -Side ${side} -Slot ${slot}`;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) =>
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { timeout: 15_000, windowsHide: true }, (err, out) => {
      if (err) return reject(new Error('Le clic sur le portrait a échoué'));
      if (!String(out).includes('ok')) return reject(new Error('La fenêtre de la partie est introuvable sur le PC de stream'));
      resolve();
    }),
  );
}

// Points the camera at a player: select through the Replay API, then double-click the portrait (Windows) so
// the camera stays locked on them.
export async function focusPlayer(riotId: string): Promise<string> {
  const players = await gamePlayers();
  const p = findPlayer(players, riotId);
  if (!p) throw new Error(`${riotId} n’est pas dans cette partie`);
  // The game knows players by their name (the champion name is refused).
  await gameRequest('POST', '/replay/render', { selectionName: p.gameName, cameraAttached: true }).catch(() => null);
  const where = portraitSlot(players, p);
  if (process.platform !== 'win32' || !where) {
    throw new Error('Le suivi de joueur n’est disponible que sur un PC de stream Windows');
  }
  await clickPortrait(where.side, where.slot);
  return `${p.championName} (${p.riotId})`;
}
