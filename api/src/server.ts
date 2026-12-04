import { createServer } from 'node:http';
import { Agents } from './agents.ts';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { RiotClient } from './riot.ts';
import { Store } from './store.ts';

const store = new Store(config.dataDir);
await store.load();

const app = createApp({
  riot: new RiotClient({
    apiKey: config.riotApiKey,
    platform: config.riotPlatform,
    region: config.riotRegion,
    liveCacheMs: config.liveCacheMs,
  }),
  store,
  agents: new Agents(),
  mediamtxPublicUrl: config.mediamtxPublicUrl,
  mediamtxApiUrl: config.mediamtxApiUrl,
  agentToken: config.agentToken,
});

const server = createServer((req, res) => void app.handle(req, res));
// Agent long polls last 25 s.
server.requestTimeout = 60_000;
server.listen(config.port, () => console.log(`LoL Watch API on :${config.port} (relay ${config.mediamtxPublicUrl})`));

const timer = setInterval(() => void app.sweep(), 30_000);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    clearInterval(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
