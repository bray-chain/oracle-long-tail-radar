// Oracle — Long-Tail Radar: CoinGecko data layer (server-side only).
// Two sources, both free, no key committed anywhere:
//   (a) GeckoTerminal API (https://api.geckoterminal.com/api/v2) — NO key,
//       trending pools, new pools, token info, pool OHLCV. This is the
//       workhorse for the radar: it is the only free CoinGecko surface that
//       lists long-tail Solana pools.
//   (b) CoinGecko API v3 (https://api.coingecko.com/api/v3) — optional key
//       from env COINGECKO_API_KEY (Demo key: header x-cg-demo-api-key;
//       Pro/Analyst key: COINGECKO_API_KEY_TYPE=pro, header
//       x-cg-pro-api-key + pro base URL). Keyless fallback works at ~5
//       calls/min, so every call below is cached aggressively (60 s) and
//       the radar pages make at most 2-3 upstream calls per render.
// Rate limits (verified 6 Dec 2026): Demo key 100 calls/min, 10k/month;
// keyless ~5/min shared per IP. Never call these endpoints per keystroke
// or per user — always go through the cached helpers here.

const GT_BASE = "https://api.geckoterminal.com/api/v2";
const CG_BASE = "https://api.coingecko.com/api/v3";
const CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3";

export const RADAR_CACHE_TTL_MS = 60_000; // 60 s server-side cache

// ---------------------------------------------------------------------------
// Cache (in-memory, per server process). Pure helpers exported for tests.
// ---------------------------------------------------------------------------

interface CacheEntry {
  at: number; // epoch ms
  data: unknown;
}

const cache = new Map<string, CacheEntry>();

/** Pure: is a cache entry written at `at` still fresh at `nowMs`? */
export function isCacheFresh(at: number, nowMs: number, ttlMs: number): boolean {
  return nowMs - at < ttlMs && nowMs >= at;
}

export function clearRadarCache(): void {
  cache.clear();
}

export function radarCacheSize(): number {
  return cache.size;
}

async function cachedJson<T>(url: string, ttlMs = RADAR_CACHE_TTL_MS): Promise<T> {
  const now = Date.now();
  const hit = cache.get(url);
  if (hit && isCacheFresh(hit.at, now, ttlMs)) return hit.data as T;
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    // Next fetch cache as a second layer (60 s revalidate).
    next: { revalidate: Math.max(1, Math.floor(ttlMs / 1000)) },
  });
  if (!res.ok) {
    // On upstream failure, serve a stale entry rather than failing the page.
    if (hit) return hit.data as T;
    throw new Error(`CoinGecko/GeckoTerminal ${res.status} for ${new URL(url).pathname}`);
  }
  const data = (await res.json()) as T;
  cache.set(url, { at: now, data });
  return data;
}

// ---------------------------------------------------------------------------
// CoinGecko API v3 (optional key). Key NEVER hard-coded; read from env only.
// ---------------------------------------------------------------------------

function cgHeaders(): Record<string, string> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) return { accept: "application/json" };
  const type = (process.env.COINGECKO_API_KEY_TYPE ?? "demo").toLowerCase();
  return type === "pro"
    ? { accept: "application/json", "x-cg-pro-api-key": key }
    : { accept: "application/json", "x-cg-demo-api-key": key };
}

function cgBase(): string {
  const key = process.env.COINGECKO_API_KEY;
  const type = (process.env.COINGECKO_API_KEY_TYPE ?? "demo").toLowerCase();
  return key && type === "pro" ? CG_PRO_BASE : CG_BASE;
}

export function coingeckoKeyConfigured(): boolean {
  return Boolean(process.env.COINGECKO_API_KEY);
}

/** SOL price in USD from CoinGecko v3 (cached 60 s). Keyless fallback. */
export async function getSolPriceUsd(): Promise<number | null> {
  try {
    const url = `${cgBase()}/simple/price?ids=solana&vs_currencies=usd`;
    const res = await fetch(url, {
      headers: cgHeaders(),
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { solana?: { usd?: number } };
    const p = j?.solana?.usd;
    return typeof p === "number" && isFinite(p) && p > 0 ? p : null;
  } catch {
    return null;
  }
}

export interface CoinMarketData {
  coingeckoId: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  marketCapUsd: number | null;
  volumeH24Usd: number | null;
  changeH24Pct: number | null;
  athUsd: number | null;
  athChangePct: number | null;
  homepage: string | null;
}

/** Market data for a CoinGecko coin id (only when a token has one). */
export async function getCoinMarket(coingeckoId: string): Promise<CoinMarketData | null> {
  try {
    const url =
      `${cgBase()}/coins/${encodeURIComponent(coingeckoId)}` +
      `?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false`;
    const res = await fetch(url, {
      headers: cgHeaders(),
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    const j = (await res.json()) as {
      id: string;
      name?: string;
      symbol?: string;
      market_data?: {
        current_price?: { usd?: number };
        market_cap?: { usd?: number };
        total_volume?: { usd?: number };
        price_change_percentage_24h?: number;
        ath?: { usd?: number };
        ath_change_percentage?: { usd?: number };
      };
      links?: { homepage?: string[] };
    };
    const md = j.market_data;
    return {
      coingeckoId: j.id,
      name: j.name ?? j.id,
      symbol: (j.symbol ?? "").toUpperCase(),
      priceUsd: numOrNull(md?.current_price?.usd),
      marketCapUsd: numOrNull(md?.market_cap?.usd),
      volumeH24Usd: numOrNull(md?.total_volume?.usd),
      changeH24Pct: numOrNull(md?.price_change_percentage_24h),
      athUsd: numOrNull(md?.ath?.usd),
      athChangePct: numOrNull(md?.ath_change_percentage?.usd),
      homepage: j.links?.homepage?.find((h) => h) ?? null,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// GeckoTerminal — parsing (pure functions, unit-tested)
// ---------------------------------------------------------------------------

export interface RadarPool {
  address: string;
  name: string; // "TOKEN / SOL"
  baseSymbol: string;
  baseName: string;
  baseAddress: string;
  dex: string;
  priceUsd: number | null;
  changeH24Pct: number | null;
  changeH1Pct: number | null;
  volumeH24Usd: number;
  volumeH1Usd: number;
  reserveUsd: number; // liquidity in USD
  fdvUsd: number | null;
  marketCapUsd: number | null;
  createdAt: string | null; // ISO
  txnsH24: number;
}

export interface RadarToken {
  address: string;
  name: string;
  symbol: string;
  decimals: number | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  volumeH24Usd: number;
  reserveUsd: number;
  coingeckoCoinId: string | null;
  imageUrl: string | null;
  topPoolAddress: string | null;
}

export interface OhlcvBar {
  ts: number; // epoch seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return isFinite(n) ? n : null;
}

function numOrZero(v: unknown): number {
  const n = numOrNull(v);
  return n === null ? 0 : n;
}

/** Parse one GeckoTerminal pool object into a RadarPool. Never throws. */
export function parsePool(raw: unknown): RadarPool | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as {
    attributes?: Record<string, unknown>;
    relationships?: {
      base_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  };
  const a = r.attributes ?? {};
  const address = typeof a.address === "string" ? a.address : "";
  if (!address) return null;
  const baseId =
    typeof r.relationships?.base_token?.data?.id === "string"
      ? r.relationships.base_token.data.id
      : "";
  const baseAddress = baseId.startsWith("solana_") ? baseId.slice("solana_".length) : baseId;
  const name = typeof a.name === "string" ? a.name : "";
  const [baseSymbol = "", ] = name.split(" / ");
  const pc = (a.price_change_percentage ?? {}) as Record<string, unknown>;
  const vol = (a.volume_usd ?? {}) as Record<string, unknown>;
  const tx = (a.transactions ?? {}) as Record<string, { buys?: unknown; sells?: unknown }>;
  const h24 = tx.h24 ?? {};
  return {
    address,
    name,
    baseSymbol: baseSymbol.trim(),
    baseName: baseSymbol.trim(),
    baseAddress,
    dex:
      typeof r.relationships?.dex?.data?.id === "string"
        ? r.relationships.dex.data.id
        : "unknown",
    priceUsd: numOrNull(a.base_token_price_usd),
    changeH24Pct: numOrNull(pc.h24),
    changeH1Pct: numOrNull(pc.h1),
    volumeH24Usd: numOrZero(vol.h24),
    volumeH1Usd: numOrZero(vol.h1),
    reserveUsd: numOrZero(a.reserve_in_usd),
    fdvUsd: numOrNull(a.fdv_usd),
    marketCapUsd: numOrNull(a.market_cap_usd),
    createdAt: typeof a.pool_created_at === "string" ? a.pool_created_at : null,
    txnsH24: numOrZero(h24.buys) + numOrZero(h24.sells),
  };
}

/** Parse a GeckoTerminal /tokens/{address} response into a RadarToken. */
export function parseToken(raw: unknown): RadarToken | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as {
    data?: {
      attributes?: Record<string, unknown>;
      relationships?: { top_pools?: { data?: Array<{ id?: string }> } };
    };
  };
  const a = r.data?.attributes ?? {};
  const address = typeof a.address === "string" ? a.address : "";
  if (!address) return null;
  const vol = (a.volume_usd ?? {}) as Record<string, unknown>;
  const topPool = r.data?.relationships?.top_pools?.data?.[0]?.id ?? "";
  return {
    address,
    name: typeof a.name === "string" ? a.name : address,
    symbol: typeof a.symbol === "string" ? a.symbol : "",
    decimals: numOrNull(a.decimals),
    priceUsd: numOrNull(a.price_usd),
    fdvUsd: numOrNull(a.fdv_usd),
    marketCapUsd: numOrNull(a.market_cap_usd),
    volumeH24Usd: numOrZero(vol.h24),
    reserveUsd: numOrZero(a.total_reserve_in_usd),
    coingeckoCoinId:
      typeof a.coingecko_coin_id === "string" ? a.coingecko_coin_id : null,
    imageUrl: typeof a.image_url === "string" ? a.image_url : null,
    topPoolAddress: topPool.startsWith("solana_")
      ? topPool.slice("solana_".length)
      : topPool || null,
  };
}

/** Parse a GeckoTerminal OHLCV list: [ts, open, high, low, close, volume]. */
export function parseOhlcv(raw: unknown): OhlcvBar[] {
  if (!raw || typeof raw !== "object") return [];
  const list = (raw as { data?: { attributes?: { ohlcv_list?: unknown } } }).data
    ?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) return [];
  const out: OhlcvBar[] = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [ts, o, h, l, c, v] = row.map((x) => Number(x));
    if (![ts, o, h, l, c, v].every((n) => isFinite(n))) continue;
    out.push({ ts, open: o, high: h, low: l, close: c, volumeUsd: v });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

export interface PoolFilter {
  minLiquidityUsd?: number;
  minVolumeH24Usd?: number;
}

/** Filter + sort pools: volume 24h desc, after minimum liquidity/volume. */
export function filterPools(pools: RadarPool[], f: PoolFilter = {}): RadarPool[] {
  const minLiq = f.minLiquidityUsd ?? 0;
  const minVol = f.minVolumeH24Usd ?? 0;
  return pools
    .filter((p) => p.reserveUsd >= minLiq && p.volumeH24Usd >= minVol)
    .sort((a, b) => b.volumeH24Usd - a.volumeH24Usd);
}

/** Top gainers / losers by 24h change (pools without a change are skipped). */
export function topMovers(
  pools: RadarPool[],
  dir: "gainers" | "losers",
  n = 10
): RadarPool[] {
  const withChange = pools.filter((p) => p.changeH24Pct !== null);
  const sorted = withChange.sort((a, b) =>
    dir === "gainers"
      ? (b.changeH24Pct ?? 0) - (a.changeH24Pct ?? 0)
      : (a.changeH24Pct ?? 0) - (b.changeH24Pct ?? 0)
  );
  return sorted.slice(0, n);
}

/** Pool age in hours from its created_at ISO string (null = unknown). */
export function poolAgeHours(p: RadarPool, nowMs: number): number | null {
  if (!p.createdAt) return null;
  const t = Date.parse(p.createdAt);
  if (!isFinite(t)) return null;
  return Math.max(0, (nowMs - t) / 3_600_000);
}

/** Human pool-age label ("45m", "3.2h", "1.5d", "—"). */
export function poolAgeLabel(p: RadarPool): string {
  const h = poolAgeHours(p, Date.now());
  if (h === null) return "—";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 24) return `${h.toFixed(1)}h`;
  return `${(h / 24).toFixed(1)}d`;
}

// ---------------------------------------------------------------------------
// GeckoTerminal — cached fetchers (server-side)
// ---------------------------------------------------------------------------

interface GtListResponse {
  data?: unknown[];
}

async function fetchPools(path: string): Promise<RadarPool[]> {
  const j = await cachedJson<GtListResponse>(`${GT_BASE}${path}`);
  const arr = Array.isArray(j?.data) ? j.data : [];
  return arr.map(parsePool).filter((p): p is RadarPool => p !== null);
}

/** Trending Solana pools (GeckoTerminal, keyless). */
export function getTrendingPools(): Promise<RadarPool[]> {
  return fetchPools("/networks/solana/trending_pools");
}

/** Newest Solana pools, page 1 (20 pools). */
export function getNewPools(): Promise<RadarPool[]> {
  return fetchPools("/networks/solana/new_pools?page=1");
}

/** Token info by Solana mint address. */
export async function getTokenInfo(address: string): Promise<RadarToken | null> {
  const j = await cachedJson<unknown>(
    `${GT_BASE}/networks/solana/tokens/${encodeURIComponent(address)}`
  );
  return parseToken(j);
}

/** Top pools for a token (used on the token detail page). */
export async function getTokenPools(address: string): Promise<RadarPool[]> {
  return fetchPools(`/networks/solana/tokens/${encodeURIComponent(address)}/pools`);
}

/** Daily OHLCV for a pool (up to `limit` days, oldest first). */
export async function getPoolOhlcv(
  poolAddress: string,
  limit = 30
): Promise<OhlcvBar[]> {
  const j = await cachedJson<unknown>(
    `${GT_BASE}/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/day?aggregate=1&limit=${limit}`
  );
  return parseOhlcv(j);
}
