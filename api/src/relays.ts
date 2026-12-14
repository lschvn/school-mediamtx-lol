// Which MediaMTX relay a new session uses.
// StaticRelays: one relay from the environment (Docker Compose, VM).
// KubeRelays: the Ready "app=mediamtx" pods of the namespace, each reachable on the
// public IP of its node (hostPort 8889 / 8189). The least busy one gets the session.

import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import type { Relay, Session } from './store.ts';

export interface Relays {
  pick(active: Session[]): Promise<Relay>;
}

export class StaticRelays implements Relays {
  private readonly relay: Relay;
  constructor(publicUrl: string, apiUrl: string) {
    this.relay = { publicUrl, apiUrl, name: null };
  }
  async pick() {
    return this.relay;
  }
}

type Pod = {
  metadata: { name: string };
  spec: { nodeName?: string };
  status: { phase?: string; podIP?: string; conditions?: { type: string; status: string }[] };
};
type Node = { status: { addresses?: { type: string; address: string }[] } };

const SA = '/var/run/secrets/kubernetes.io/serviceaccount';

export class KubeRelays implements Relays {
  private readonly namespace: string;
  private readonly selector: string;
  private readonly nodeIps = new Map<string, { ip: string; at: number }>();

  constructor(selector = 'app=mediamtx') {
    this.namespace = readFileSync(`${SA}/namespace`, 'utf8').trim();
    this.selector = selector;
  }

  // Kubernetes API with the pod's service account (RBAC: list pods, get nodes).
  private kube<T>(path: string): Promise<T> {
    const token = readFileSync(`${SA}/token`, 'utf8').trim();
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: process.env.KUBERNETES_SERVICE_HOST,
          port: Number(process.env.KUBERNETES_SERVICE_PORT ?? 443),
          path,
          ca: readFileSync(`${SA}/ca.crt`),
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
          timeout: 5000,
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (c) => (body += c));
          res.on('end', () =>
            res.statusCode === 200 ? resolve(JSON.parse(body) as T) : reject(new Error(`Kubernetes API ${path}: ${res.statusCode} ${body.slice(0, 200)}`)),
          );
        },
      );
      req.on('timeout', () => req.destroy(new Error('Kubernetes API timeout')));
      req.on('error', reject);
      req.end();
    });
  }

  private async externalIp(node: string) {
    const cached = this.nodeIps.get(node);
    if (cached && Date.now() - cached.at < 300_000) return cached.ip;
    const n = await this.kube<Node>(`/api/v1/nodes/${encodeURIComponent(node)}`);
    const ip = n.status.addresses?.find((a) => a.type === 'ExternalIP')?.address;
    if (!ip) throw new Error(`Node ${node} has no ExternalIP`);
    this.nodeIps.set(node, { ip, at: Date.now() });
    return ip;
  }

  async list(): Promise<Relay[]> {
    const { items } = await this.kube<{ items: Pod[] }>(
      `/api/v1/namespaces/${this.namespace}/pods?labelSelector=${encodeURIComponent(this.selector)}`,
    );
    const ready = items.filter(
      (p) => p.status.phase === 'Running' && p.status.podIP && p.spec.nodeName && p.status.conditions?.some((c) => c.type === 'Ready' && c.status === 'True'),
    );
    return Promise.all(
      ready.map(async (p) => ({
        name: p.metadata.name,
        publicUrl: `http://${await this.externalIp(p.spec.nodeName!)}:8889`,
        apiUrl: `http://${p.status.podIP}:9997`,
      })),
    );
  }

  async pick(active: Session[]) {
    const relays = await this.list();
    if (!relays.length) throw Object.assign(new Error('Aucun relais MediaMTX n’est prêt'), { status: 503 });
    const load = (r: Relay) => active.filter((s) => s.relay?.name === r.name).length;
    return relays.reduce((best, r) => (load(r) < load(best) ? r : best));
  }
}
