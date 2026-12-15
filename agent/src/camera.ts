// Camera control while spectating: the viewer picks a player on their phone, the agent points the
// spectator camera at them through the game's local Replay API (https://127.0.0.1:2999, self-signed).
// The game only opens that API when game.cfg says EnableReplayApi=1, and Riot's directed camera
// ([Replay] EnableDirectedCamera) takes the camera back from any selection: both are read when the game starts.

import { readFile, writeFile } from 'node:fs/promises';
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

// Points the camera at a player. The Replay API names the selected unit differently across game
// versions, so each candidate is tried and kept only if the game reports it back as selected.
export async function focusPlayer(riotId: string): Promise<string> {
  const players = await gamePlayers();
  const p = findPlayer(players, riotId);
  if (!p) throw new Error(`${riotId} n’est pas dans cette partie`);
  const probe = await gameRequest('GET', '/replay/render');
  if (probe.status !== 200) {
    throw new Error('Le contrôle de la caméra n’est pas disponible pour cette partie : il le sera à la prochaine partie regardée (l’agent l’active au lancement).');
  }
  for (const name of [p.gameName, p.riotId, p.championName]) {
    if (!name) continue;
    const set = await gameRequest('POST', '/replay/render', { selectionName: name, cameraAttached: true });
    if (set.status !== 200) continue;
    const now = JSON.parse((await gameRequest('GET', '/replay/render')).text) as { selectionName?: string };
    if ((now.selectionName ?? '').toLowerCase() === name.toLowerCase()) return `${p.championName} (${p.riotId})`;
  }
  throw new Error(`Le jeu n’a pas accepté de suivre ${p.riotId}`);
}
