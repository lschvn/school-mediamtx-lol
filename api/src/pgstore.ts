// PostgreSQL storage, shared by every API pod on Kubernetes (DATABASE_URL).
// Sessions, friends, PC agents and their command queues live here, so any pod can
// answer any request: a session created on pod A is read on pod B, and an order
// queued by pod A reaches an agent long-polling pod B.

import pg from 'pg';
import { ONLINE_MS, type Agent, type AgentRegistry, type AgentView, type Command } from './agents.ts';
import { isActive, type DataStore, type Friend, type Session } from './store.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS friends (
  puuid text PRIMARY KEY, game_name text NOT NULL, tag_line text NOT NULL, added_at bigint NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY, game_id bigint NOT NULL, status text NOT NULL, updated_at bigint NOT NULL, data jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_game ON sessions (game_id, status);
CREATE TABLE IF NOT EXISTS agents (
  id text PRIMARY KEY, name text NOT NULL, last_seen bigint NOT NULL, session_id text);
CREATE TABLE IF NOT EXISTS commands (
  id bigserial PRIMARY KEY, agent_id text NOT NULL, body jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS commands_agent ON commands (agent_id, id);
`;

const ACTIVE = ['pending', 'launching', 'streaming'];
const LEADER_LOCK = 4242;

export async function connect(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // Several pods may start together: CREATE IF NOT EXISTS races are serialized by a lock.
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(4241)');
    await c.query(SCHEMA);
    await c.query('SELECT pg_advisory_unlock(4241)');
  } finally {
    c.release();
  }
  return pool;
}

export class PgStore implements DataStore {
  private readonly pool: pg.Pool;
  private leaderClient: pg.PoolClient | null = null;
  private isLeader = false;

  constructor(pool: pg.Pool) {
    this.pool = pool;
  }

  async friends(): Promise<Friend[]> {
    const { rows } = await this.pool.query('SELECT * FROM friends ORDER BY added_at');
    return rows.map((r) => ({ puuid: r.puuid, gameName: r.game_name, tagLine: r.tag_line, addedAt: Number(r.added_at) }));
  }

  async addFriend(f: Friend) {
    await this.pool.query(
      'INSERT INTO friends (puuid, game_name, tag_line, added_at) VALUES ($1,$2,$3,$4) ON CONFLICT (puuid) DO NOTHING',
      [f.puuid, f.gameName, f.tagLine, f.addedAt],
    );
    return f;
  }

  async removeFriend(puuid: string) {
    const { rowCount } = await this.pool.query('DELETE FROM friends WHERE puuid = $1', [puuid]);
    return (rowCount ?? 0) > 0;
  }

  async sessions(): Promise<Session[]> {
    const { rows } = await this.pool.query('SELECT data FROM sessions ORDER BY (data->>\'createdAt\')::bigint');
    return rows.map((r) => r.data as Session);
  }

  async session(id: string) {
    const { rows } = await this.pool.query('SELECT data FROM sessions WHERE id = $1', [id]);
    return (rows[0]?.data as Session) ?? null;
  }

  async activeSessionForGame(gameId: number) {
    const { rows } = await this.pool.query('SELECT data FROM sessions WHERE game_id = $1 AND status = ANY($2) LIMIT 1', [gameId, ACTIVE]);
    return (rows[0]?.data as Session) ?? null;
  }

  async putSession(s: Session) {
    await this.pool.query(
      `INSERT INTO sessions (id, game_id, status, updated_at, data) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, updated_at = EXCLUDED.updated_at, data = EXCLUDED.data`,
      [s.id, s.gameId, s.status, s.updatedAt, s],
    );
    if (!isActive(s)) {
      await this.pool.query('DELETE FROM sessions WHERE status <> ALL($1) AND updated_at < $2', [ACTIVE, Date.now() - 24 * 3600_000]);
    }
    return s;
  }

  // The first pod to take the advisory lock keeps it on a dedicated connection until it dies.
  async leader() {
    if (this.isLeader) return true;
    try {
      this.leaderClient ??= await this.pool.connect();
      const { rows } = await this.leaderClient.query('SELECT pg_try_advisory_lock($1) AS ok', [LEADER_LOCK]);
      this.isLeader = Boolean(rows[0]?.ok);
      if (!this.isLeader) {
        this.leaderClient.release();
        this.leaderClient = null;
      }
    } catch {
      this.leaderClient?.release(true);
      this.leaderClient = null;
      this.isLeader = false;
    }
    return this.isLeader;
  }

  // Gives up leadership (shutdown, tests).
  close() {
    this.leaderClient?.release(true);
    this.leaderClient = null;
    this.isLeader = false;
  }
}

const toAgent = (r: { id: string; name: string; last_seen: string | number; session_id: string | null }): AgentView => ({
  id: r.id,
  name: r.name,
  lastSeen: Number(r.last_seen),
  sessionId: r.session_id,
  online: Date.now() - Number(r.last_seen) < ONLINE_MS,
});

export class PgAgents implements AgentRegistry {
  private readonly pool: pg.Pool;
  private readonly pollMs: number;

  constructor(pool: pg.Pool, pollMs = 500) {
    this.pool = pool;
    this.pollMs = pollMs;
  }

  async register(name: string, id?: string): Promise<Agent> {
    const agentId = id || crypto.randomUUID();
    // A restarted agent forgets its orders and its session.
    await this.pool.query('DELETE FROM commands WHERE agent_id = $1', [agentId]);
    const { rows } = await this.pool.query(
      `INSERT INTO agents (id, name, last_seen, session_id) VALUES ($1,$2,$3,NULL)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, last_seen = EXCLUDED.last_seen, session_id = NULL
       RETURNING *`,
      [agentId, name, Date.now()],
    );
    return toAgent(rows[0]);
  }

  async get(id: string) {
    const { rows } = await this.pool.query('SELECT * FROM agents WHERE id = $1', [id]);
    return rows[0] ? toAgent(rows[0]) : null;
  }

  async list() {
    const { rows } = await this.pool.query('SELECT * FROM agents ORDER BY last_seen DESC');
    return rows.map(toAgent);
  }

  async touch(id: string) {
    await this.pool.query('UPDATE agents SET last_seen = $2 WHERE id = $1', [id, Date.now()]);
  }

  async setSession(id: string, sessionId: string | null) {
    await this.pool.query('UPDATE agents SET session_id = $2 WHERE id = $1', [id, sessionId]);
  }

  // Atomic: two pods dispatching at once never give the same agent two sessions.
  // FOR UPDATE (not SKIP LOCKED): the agent's own long poll updates its row all the time,
  // so skipping locked rows would miss it. The re-check on session_id keeps it race-free.
  async claimIdle(sessionId: string) {
    const { rows } = await this.pool.query(
      `UPDATE agents SET session_id = $1 WHERE session_id IS NULL AND id = (
         SELECT id FROM agents WHERE session_id IS NULL AND last_seen > $2
         ORDER BY last_seen DESC LIMIT 1 FOR UPDATE)
       RETURNING *`,
      [sessionId, Date.now() - ONLINE_MS],
    );
    return rows[0] ? toAgent(rows[0]) : null;
  }

  async send(agentId: string, cmd: Command) {
    await this.pool.query('INSERT INTO commands (agent_id, body) VALUES ($1, $2)', [agentId, cmd]);
  }

  async next(agentId: string, waitMs: number, signal?: AbortSignal): Promise<Command[]> {
    const end = Date.now() + waitMs;
    for (;;) {
      await this.touch(agentId);
      const { rows } = await this.pool.query(
        `DELETE FROM commands WHERE id IN (
           SELECT id FROM commands WHERE agent_id = $1 ORDER BY id FOR UPDATE SKIP LOCKED)
         RETURNING id, body`,
        [agentId],
      );
      if (rows.length) return rows.sort((a, b) => Number(a.id) - Number(b.id)).map((r) => r.body as Command);
      if (signal?.aborted || Date.now() >= end) return [];
      await new Promise((r) => setTimeout(r, this.pollMs));
    }
  }
}
