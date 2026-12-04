// Tiny JSON file store. Enough for a class project with one API instance;
// writes are serialized and atomic (write to temp, then rename).

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type Friend = { puuid: string; gameName: string; tagLine: string; addedAt: number };

export type SessionStatus =
  | 'pending'    // waiting for an agent
  | 'launching'  // agent received it, LoL spectator + OBS starting
  | 'streaming'  // agent says OBS is publishing
  | 'ended'
  | 'error';

export type Session = {
  id: string;
  puuid: string;
  riotId: string;
  gameId: number;
  platformId: string;
  agentId: string | null;
  status: SessionStatus;
  error: string | null;
  createdAt: number;
  updatedAt: number;
};

type Data = { friends: Friend[]; sessions: Session[] };

export class Store {
  private data: Data = { friends: [], sessions: [] };
  private readonly file: string;
  private readonly dir: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(dir: string) {
    this.dir = dir;
    this.file = join(dir, 'db.json');
  }

  async load() {
    await mkdir(this.dir, { recursive: true });
    try {
      this.data = { friends: [], sessions: [], ...JSON.parse(await readFile(this.file, 'utf8')) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }

  private save() {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.queue = this.queue.then(async () => {
      const tmp = `${this.file}.tmp`;
      await writeFile(tmp, snapshot);
      await rename(tmp, this.file);
    });
    return this.queue;
  }

  friends() {
    return [...this.data.friends];
  }

  async addFriend(f: Friend) {
    const existing = this.data.friends.find((x) => x.puuid === f.puuid);
    if (existing) return existing;
    this.data.friends.push(f);
    await this.save();
    return f;
  }

  async removeFriend(puuid: string) {
    const before = this.data.friends.length;
    this.data.friends = this.data.friends.filter((f) => f.puuid !== puuid);
    if (this.data.friends.length !== before) await this.save();
    return this.data.friends.length !== before;
  }

  sessions() {
    return [...this.data.sessions];
  }

  session(id: string) {
    return this.data.sessions.find((s) => s.id === id) ?? null;
  }

  activeSessionForGame(gameId: number) {
    return this.data.sessions.find((s) => s.gameId === gameId && isActive(s)) ?? null;
  }

  async putSession(s: Session) {
    const i = this.data.sessions.findIndex((x) => x.id === s.id);
    if (i === -1) this.data.sessions.push(s);
    else this.data.sessions[i] = s;
    // Keep the file small: drop finished sessions older than a day.
    const cutoff = Date.now() - 24 * 3600_000;
    this.data.sessions = this.data.sessions.filter((x) => isActive(x) || x.updatedAt > cutoff);
    await this.save();
    return s;
  }
}

export const isActive = (s: Session) => s.status === 'pending' || s.status === 'launching' || s.status === 'streaming';
