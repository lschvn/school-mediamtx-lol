// Storage for friends and watch sessions.
// FileStore: JSON file, enough for one API instance (Docker Compose).
// PgStore (pgstore.ts): PostgreSQL, shared by every API pod on Kubernetes.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type Friend = { puuid: string; gameName: string; tagLine: string; addedAt: number };

export type SessionStatus =
  | 'pending'    // waiting for an agent
  | 'launching'  // agent received it, LoL spectator + OBS starting
  | 'streaming'  // agent says OBS is publishing
  | 'ended'
  | 'error';

export type Relay = {
  // Address phones and OBS use (http://PUBLIC_IP:8889).
  publicUrl: string;
  // MediaMTX control API, reachable from the API only.
  apiUrl: string;
  // Kubernetes pod name of the relay, null outside Kubernetes.
  name: string | null;
};

export type Session = {
  id: string;
  puuid: string;
  riotId: string;
  gameId: number;
  platformId: string;
  agentId: string | null;
  status: SessionStatus;
  error: string | null;
  // The relay chosen when the session was created: OBS and phones keep using it for the whole session.
  relay: Relay;
  // Last camera request from a viewer (« follow this player »), and what the agent answered.
  camera?: { riotId: string; state: 'pending' | 'ok' | 'error'; message: string | null; at: number };
  createdAt: number;
  updatedAt: number;
};

export interface DataStore {
  friends(): Promise<Friend[]>;
  addFriend(f: Friend): Promise<Friend>;
  removeFriend(puuid: string): Promise<boolean>;
  sessions(): Promise<Session[]>;
  session(id: string): Promise<Session | null>;
  activeSessionForGame(gameId: number): Promise<Session | null>;
  putSession(s: Session): Promise<Session>;
  // Background jobs (sweep) run on one API instance at a time.
  leader(): Promise<boolean>;
}

type Data = { friends: Friend[]; sessions: Session[] };

export class Store implements DataStore {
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

  async friends() {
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

  async sessions() {
    return [...this.data.sessions];
  }

  async session(id: string) {
    return this.data.sessions.find((s) => s.id === id) ?? null;
  }

  async activeSessionForGame(gameId: number) {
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

  async leader() {
    return true;
  }
}

export const isActive = (s: Session) => s.status === 'pending' || s.status === 'launching' || s.status === 'streaming';
