// Oracle — live probe Long-Tail Radar (6 Des 2026).
// Fetches REAL trending + new Solana pools from GeckoTerminal (free, keyless)
// and computes the distributions the agent thresholds are derived from:
// median h24 volume, p90 |h24 change|, surge counts. Read-only, no key.
// Usage: node --experimental-strip-types scripts/radar-probe.mjs
// (CommonJS wrapper: strips types via node flag, imports TS lib directly.)
import { getTrendingPools, getNewPools, getSolPriceUsd } from "../lib/coingecko.ts";
import { buildLongTailBrief } from "../lib/agent.ts";

const trending = await getTrendingPools();
const fresh = await getNewPools();
const sol = await getSolPriceUsd();
const brief = buildLongTailBrief(trending);
console.log(`trending pools: ${trending.length}`);
console.log(`new pools: ${fresh.length}`);
console.log(`SOL price (CoinGecko v3, keyless): ${sol === null ? "null" : "$" + sol.toFixed(2)}`);
console.log(`median h24 volume: $${brief.stats.medianVolumeH24Usd.toFixed(0)}`);
console.log(`p90 |h24 change|: ${brief.stats.p90AbsChangeH24Pct.toFixed(1)}%`);
console.log(`surge floor: $${brief.stats.surgeVolumeFloorUsd.toFixed(0)} vol + ${brief.stats.surgeChangeFloorPct.toFixed(1)}%`);
console.log(`surge count: ${brief.stats.surgeCount}`);
console.log(`freshStrong count: ${brief.stats.freshStrongCount}`);
console.log("lines:");
for (const l of brief.lines) console.log(`  - ${l}`);
console.log("top gainers:", brief.topGainers.map((m) => `${m.baseSymbol} +${(m.changeH24Pct ?? 0).toFixed(1)}%`).join(", "));
console.log("top losers:", brief.topLosers.map((m) => `${m.baseSymbol} ${(m.changeH24Pct ?? 0).toFixed(1)}%`).join(", "));
console.log("fresh <24h in new pools:", fresh.filter((p) => {
  if (!p.createdAt) return false;
  return Date.now() - Date.parse(p.createdAt) < 24 * 3600_000;
}).length, "/", fresh.length);
