import { createServer } from 'node:http';
import { Agents, type AgentRegistry } from './agents.ts';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { KubeRelays, StaticRelays, type Relays } from './relays.ts';
import { RiotClient } from './riot.ts';
import { Store, type DataStore } from './store.ts';

let store: DataStore;
let agents: AgentRegistry;
if (config.databaseUrl) {
  // Several API pods (Kubernetes): shared state in PostgreSQL.
  const { connect, PgAgents, PgStore } = await import('./pgstore.ts');
  const pool = await connect(config.databaseUrl);
  store = new PgStore(pool);
  agents = new PgAgents(pool);
} else {
  const file = new Store(config.dataDir);
  await file.load();
  store = file;
  agents = new Agents();
}

const relays: Relays =
  config.relays === 'kubernetes' ? new KubeRelays() : new StaticRelays(config.mediamtxPublicUrl, config.mediamtxApiUrl);

const app = createApp({
  riot: new RiotClient({
    apiKey: config.riotApiKey,
    platform: config.riotPlatform,
    region: config.riotRegion,
    liveCacheMs: config.liveCacheMs,
  }),
  store,
  agents,
  relays,
  mediamtxPublicUrl: config.mediamtxPublicUrl,
  mediamtxApiUrl: config.mediamtxApiUrl,
  agentToken: config.agentToken,
  grafanaPublicUrl: config.grafanaPublicUrl,
});

const server = createServer((req, res) => void app.handle(req, res));
// Agent long polls last 25 s.
server.requestTimeout = 60_000;
server.listen(config.port, () =>
  console.log(
    `LoL Watch API on :${config.port} (storage ${config.databaseUrl ? 'postgresql' : 'file'}, relays ${config.relays === 'kubernetes' ? 'kubernetes' : config.mediamtxPublicUrl})`,
  ),
);

const timer = setInterval(() => void app.sweep(), 30_000);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    clearInterval(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
