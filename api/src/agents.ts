// PC agents (the Windows machine running LoL + OBS) connect out to the API and
// long-poll for commands, so they work behind a home router without opening ports.
// Agents: in memory, one API instance. PgAgents (pgstore.ts): shared by every API pod.

import { randomUUID } from 'node:crypto';

export type WatchCommand = {
  type: 'watch';
  sessionId: string;
  // The player's Riot ID: the agent finds them in the stream PC's friends list (Riot only lets friends be watched).
  riotId: string;
  gameId: number;
  platformId: string;
  encryptionKey: string;
  observerHost: string;
  whipUrl: string;
};
export type StopCommand = { type: 'stop'; sessionId: string };
// Point the spectator camera at a player of the game (Riot ID).
export type CameraCommand = { type: 'camera'; sessionId: string; riotId: string };
export type Command = WatchCommand | StopCommand | CameraCommand;

export type Agent = {
  id: string;
  name: string;
  lastSeen: number;
  sessionId: string | null;
};

export type AgentView = Agent & { online: boolean };

export const ONLINE_MS = 45_000;

export interface AgentRegistry {
  register(name: string, id?: string): Promise<Agent>;
  get(id: string): Promise<AgentView | null>;
  list(): Promise<AgentView[]>;
  touch(id: string): Promise<void>;
  setSession(id: string, sessionId: string | null): Promise<void>;
  // Assigns sessionId to a free online agent and returns it, or null if none is free.
  claimIdle(sessionId: string): Promise<Agent | null>;
  send(agentId: string, cmd: Command): Promise<void>;
  // Resolves as soon as a command is queued, or with [] after waitMs.
  next(agentId: string, waitMs: number, signal?: AbortSignal): Promise<Command[]>;
}

export class Agents implements AgentRegistry {
  private readonly agents = new Map<string, Agent>();
  private readonly queues = new Map<string, Command[]>();
  private readonly waiters = new Map<string, (c: Command[]) => void>();

  async register(name: string, id?: string): Promise<Agent> {
    const existing = id ? this.agents.get(id) : undefined;
    if (existing) {
      existing.name = name;
      existing.lastSeen = Date.now();
      existing.sessionId = null;
      return existing;
    }
    const agent: Agent = { id: id || randomUUID(), name, lastSeen: Date.now(), sessionId: null };
    this.agents.set(agent.id, agent);
    this.queues.set(agent.id, []);
    return agent;
  }

  private view(a: Agent): AgentView {
    return { ...a, online: this.waiters.has(a.id) || Date.now() - a.lastSeen < ONLINE_MS };
  }

  async get(id: string) {
    const a = this.agents.get(id);
    return a ? this.view(a) : null;
  }

  async list() {
    return [...this.agents.values()].map((a) => this.view(a));
  }

  async touch(id: string) {
    const a = this.agents.get(id);
    if (a) a.lastSeen = Date.now();
  }

  async setSession(id: string, sessionId: string | null) {
    const a = this.agents.get(id);
    if (a) a.sessionId = sessionId;
  }

  // Prefers an agent that is long-polling right now (it gets the order instantly).
  async claimIdle(sessionId: string) {
    let pick: Agent | null = null;
    for (const a of this.agents.values()) {
      if (a.sessionId || !this.view(a).online) continue;
      if (this.waiters.has(a.id)) {
        pick = a;
        break;
      }
      pick ??= a;
    }
    if (pick) pick.sessionId = sessionId;
    return pick;
  }

  async send(agentId: string, cmd: Command) {
    const q = this.queues.get(agentId);
    if (!q) return;
    q.push(cmd);
    const wake = this.waiters.get(agentId);
    if (wake) {
      this.waiters.delete(agentId);
      wake(q.splice(0));
    }
  }

  next(agentId: string, waitMs: number, signal?: AbortSignal): Promise<Command[]> {
    void this.touch(agentId);
    const q = this.queues.get(agentId) ?? [];
    if (q.length) return Promise.resolve(q.splice(0));
    // A second poll from the same agent replaces the first one.
    this.waiters.get(agentId)?.([]);
    return new Promise((resolve) => {
      const done = (cmds: Command[]) => {
        clearTimeout(timer);
        void this.touch(agentId);
        resolve(cmds);
      };
      const timer = setTimeout(() => {
        if (this.waiters.get(agentId) === done) this.waiters.delete(agentId);
        done([]);
      }, waitMs);
      signal?.addEventListener('abort', () => {
        if (this.waiters.get(agentId) === done) this.waiters.delete(agentId);
        done([]);
      });
      this.waiters.set(agentId, done);
    });
  }
}
