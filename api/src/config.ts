// Every setting comes from the environment so the same image runs locally and on the cloud VM.

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return v;
}

const trimSlash = (s: string) => s.replace(/\/+$/, '');

export const config = {
  port: Number(process.env.PORT ?? 3000),
  riotApiKey: required('RIOT_API_KEY'),
  // Platform routing (euw1, na1, kr…) for summoner/spectator, regional routing (europe, americas, asia) for accounts.
  riotPlatform: process.env.RIOT_PLATFORM ?? 'euw1',
  riotRegion: process.env.RIOT_REGION ?? 'europe',
  // Address phones and OBS use to reach MediaMTX. Must be reachable from outside (LAN IP or public IP).
  // Relays: "static" (one MediaMTX, MEDIAMTX_PUBLIC_URL) or "kubernetes" (Ready app=mediamtx pods of the namespace).
  relays: process.env.RELAYS === 'kubernetes' ? ('kubernetes' as const) : ('static' as const),
  mediamtxPublicUrl: trimSlash(process.env.RELAYS === 'kubernetes' ? (process.env.MEDIAMTX_PUBLIC_URL ?? 'http://unused:8889') : required('MEDIAMTX_PUBLIC_URL')),
  // MediaMTX control API, reached from the API container (docker network).
  mediamtxApiUrl: trimSlash(process.env.MEDIAMTX_API_URL ?? 'http://mediamtx:9997'),
  // Shared secret the PC agent presents. Keeps strangers from receiving spectator keys.
  agentToken: required('AGENT_TOKEN'),
  // PostgreSQL shared by every API pod. Without it: JSON file in DATA_DIR (one instance only).
  databaseUrl: process.env.DATABASE_URL ?? '',
  dataDir: process.env.DATA_DIR ?? './data',
  // How long a live-game lookup is reused before asking Riot again.
  liveCacheMs: Number(process.env.LIVE_CACHE_MS ?? 30_000),
  // Public Grafana address (cloud VM): the web app embeds its dashboard. Empty: no « Supervision » panel.
  grafanaPublicUrl: trimSlash(process.env.GRAFANA_PUBLIC_URL ?? ''),
};

export type Config = typeof config;
