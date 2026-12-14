// Thin client for the two Riot endpoints the brief needs:
//   account-v1   Riot ID (name#tag) -> PUUID
//   spectator-v5 PUUID -> active game (gameId + observer encryption key)

export class RiotError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Account = { puuid: string; gameName: string; tagLine: string };

export type LiveParticipant = {
  puuid: string | null;
  riotId: string;
  championId: number;
  teamId: number;
  spell1Id: number;
  spell2Id: number;
  bot: boolean;
};

export type LiveGame = {
  gameId: number;
  platformId: string;
  queueId: number;
  gameMode: string;
  mapId: number;
  // Epoch ms; 0 while the game is still loading.
  startedAt: number;
  // Seconds since the game started, as reported by Riot.
  lengthSec: number;
  encryptionKey: string;
  observerHost: string;
  participants: LiveParticipant[];
};

type FetchLike = typeof fetch;

export type RiotClientOptions = {
  apiKey: string;
  platform: string;
  region: string;
  liveCacheMs: number;
  fetch?: FetchLike;
};

export function parseRiotId(input: string): { gameName: string; tagLine: string } | null {
  const s = input.trim();
  const i = s.lastIndexOf('#');
  if (i <= 0 || i === s.length - 1) return null;
  const gameName = s.slice(0, i).trim();
  const tagLine = s.slice(i + 1).trim();
  if (!gameName || !tagLine || gameName.length > 16 || tagLine.length > 5) return null;
  return { gameName, tagLine };
}

export class RiotClient {
  private readonly opts: RiotClientOptions;
  private readonly fetch: FetchLike;
  private readonly accounts = new Map<string, Account>();
  private readonly live = new Map<string, { at: number; game: LiveGame | null }>();
  // Requests for the same PUUID share one call while it is in flight.
  private readonly inflight = new Map<string, Promise<LiveGame | null>>();
  private blockedUntil = 0;

  constructor(opts: RiotClientOptions) {
    this.opts = opts;
    this.fetch = opts.fetch ?? fetch;
  }

  private async get<T>(host: string, path: string): Promise<T | null> {
    if (Date.now() < this.blockedUntil) {
      throw new RiotError(429, `Limite de requêtes Riot atteinte, réessayer dans ${Math.ceil((this.blockedUntil - Date.now()) / 1000)} s`);
    }
    const res = await this.fetch(`https://${host}.api.riotgames.com${path}`, {
      headers: { 'X-Riot-Token': this.opts.apiKey },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return null;
    if (res.status === 429) {
      const retry = Number(res.headers.get('retry-after') ?? 10);
      this.blockedUntil = Date.now() + retry * 1000;
      throw new RiotError(429, `Limite de requêtes Riot atteinte, réessayer dans ${retry} s`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new RiotError(502, 'Riot a refusé la clé API (une clé de développement expire après 24 h)');
    }
    if (!res.ok) throw new RiotError(502, `Riot a répondu ${res.status}`);
    return (await res.json()) as T;
  }

  async account(gameName: string, tagLine: string): Promise<Account | null> {
    const key = `${gameName}#${tagLine}`.toLowerCase();
    const hit = this.accounts.get(key);
    if (hit) return hit;
    const acc = await this.get<Account>(
      this.opts.region,
      `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`,
    );
    if (acc) this.accounts.set(key, acc);
    return acc;
  }

  async accountByPuuid(puuid: string): Promise<Account | null> {
    return this.get<Account>(this.opts.region, `/riot/account/v1/accounts/by-puuid/${encodeURIComponent(puuid)}`);
  }

  // Cached: friends lists poll this, and a development key only allows 100 calls per 2 minutes.
  async liveGame(puuid: string, { fresh = false } = {}): Promise<LiveGame | null> {
    const cached = this.live.get(puuid);
    if (!fresh && cached && Date.now() - cached.at < this.opts.liveCacheMs) return cached.game;
    const pending = this.inflight.get(puuid);
    if (pending) return pending;
    const p = this.get<RawGame>(this.opts.platform, `/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(puuid)}`)
      .then((raw) => {
        const game = raw ? toLiveGame(raw, this.opts.platform) : null;
        this.live.set(puuid, { at: Date.now(), game });
        return game;
      })
      .finally(() => this.inflight.delete(puuid));
    this.inflight.set(puuid, p);
    return p;
  }
}

type RawGame = {
  gameId: number;
  platformId?: string;
  gameQueueConfigId?: number;
  gameMode: string;
  mapId: number;
  gameStartTime: number;
  gameLength: number;
  observers: { encryptionKey: string };
  participants: {
    puuid?: string | null;
    riotId?: string;
    championId: number;
    teamId: number;
    spell1Id: number;
    spell2Id: number;
    bot?: boolean;
  }[];
};

function toLiveGame(raw: RawGame, platform: string): LiveGame {
  const platformId = (raw.platformId ?? platform).toUpperCase();
  return {
    gameId: raw.gameId,
    platformId,
    queueId: raw.gameQueueConfigId ?? 0,
    gameMode: raw.gameMode,
    mapId: raw.mapId,
    startedAt: raw.gameStartTime,
    lengthSec: raw.gameLength,
    encryptionKey: raw.observers.encryptionKey,
    // Same host the brief passes to the LCU: spectator.<platform>.lol.pvp.net:8080
    observerHost: `spectator.${platformId.toLowerCase()}.lol.pvp.net:8080`,
    participants: raw.participants.map((p) => ({
      puuid: p.puuid ?? null,
      riotId: p.riotId ?? 'Unknown',
      championId: p.championId,
      teamId: p.teamId,
      spell1Id: p.spell1Id,
      spell2Id: p.spell2Id,
      bot: Boolean(p.bot),
    })),
  };
}
