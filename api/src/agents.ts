// PC agents (the Windows machine running LoL + OBS) connect out to the API and
// long-poll for commands, so they work behind a home router without opening ports.

import { randomUUID } from 'node:crypto';

export type WatchCommand = {
  type: 'watch';
  sessionId: string;
  gameId: number;
  platformId: string;
  encryptionKey: string;
  observerHost: string;
  whipUrl: string;
};
export type StopCommand = { type: 'stop'; sessionId: string };
export type Command = WatchCommand | StopCommand;

export type Agent = {
  id: string;
  name: string;
  lastSeen: number;
  sessionId: string | null;
};

const ONLINE_MS = 45_000;

export class Agents {
  private readonly agents = new Map<string, Agent>();
  private readonly queues = new Map<string, Command[]>();
  private readonly waiters = new Map<string, (c: Command[]) => void>();

  register(name: string, id?: string): Agent {
    const existing = id ? this.agents.get(id) : undefined;
    if (existing) {
      existing.name = name;
      existing.lastSeen = Date.now();
      return existing;
    }
    const agent: Agent = { id: id || randomUUID(), name, lastSeen: Date.now(), sessionId: null };
    this.agents.set(agent.id, agent);
    this.queues.set(agent.id, []);
    return agent;
  }

  get(id: string) {
    return this.agents.get(id) ?? null;
  }

  list() {
    return [...this.agents.values()].map((a) => ({ ...a, online: this.online(a) }));
  }

  online(a: Agent) {
    return this.waiters.has(a.id) || Date.now() - a.lastSeen < ONLINE_MS;
  }

  touch(id: string) {
    const a = this.agents.get(id);
    if (a) a.lastSeen = Date.now();
  }

  // A free agent, preferring one that is long-polling right now (it gets the order instantly).
  idle(): Agent | null {
    let fallback: Agent | null = null;
    for (const a of this.agents.values()) {
      if (a.sessionId || !this.online(a)) continue;
      if (this.waiters.has(a.id)) return a;
      fallback ??= a;
    }
    return fallback;
  }

  send(agentId: string, cmd: Command) {
    const q = this.queues.get(agentId);
    if (!q) return;
    q.push(cmd);
    const wake = this.waiters.get(agentId);
    if (wake) {
      this.waiters.delete(agentId);
      wake(q.splice(0));
    }
  }

  // Resolves as soon as a command is queued, or with [] after waitMs.
  next(agentId: string, waitMs: number, signal?: AbortSignal): Promise<Command[]> {
    this.touch(agentId);
    const q = this.queues.get(agentId) ?? [];
    if (q.length) return Promise.resolve(q.splice(0));
    // A second poll from the same agent replaces the first one.
    this.waiters.get(agentId)?.([]);
    return new Promise((resolve) => {
      const done = (cmds: Command[]) => {
        clearTimeout(timer);
        this.touch(agentId);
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
