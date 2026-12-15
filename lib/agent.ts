// Oracle — agen v1 (read-only).
// Ringkasan + sinyal pasar dari data read-only: top movers, market baru,
// market hampir kedaluwarsa (v0) + pergerakan abnormal, konsensus ekstrem,
// market baru yang bergerak, konvergensi menjelang akhir, dan pergerakan
// besar sejak snapshot sebelumnya (v1). Murni komputasi dari MarketView —
// tanpa trade, tanpa on-chain, tanpa tebakan di luar data.
//
// THRESHOLD — diukur dari data devnet live, BUKAN ditebak:
// Probe 1 Des 2026 ~04:57 WIB (119 market live, 1.957 total):
//   |harga - harga awal|: mean 7,4 poin, median 2,7, p75 9,1, p90 18,8,
//   p95 40,6, max 63,0. Arah seimbang (naik 65 / turun 54).
//   >=10 poin: 28 market; >=15: 14; >=20: 11; >=25: 8; >=30: 7.
//   Konsensus ekstrem (P>=90% / <=10%): 29 market.
//   Baru <24 jam: 21 market, hanya 2 yang bergerak >=10 poin.
//   Berakhir <24 jam: 17 market, 5 bergerak >=15 poin.
//   => ABNORMAL_MIN_DELTA 0,20 (20 poin) ~ p90: hanya ~9% pasar yang
//      lolos, jadi "abnormal" benar-benar berarti tidak biasa.
//   => FRESH_MIN_DELTA 0,05: pasar baru hampir selalu dekat harga awal,
//      jadi 5 poin dalam 24 jam pertama sudah patut dicatat.
//   => EXPIRY_MIN_DELTA 0,15: 5 dari 17 pasar <24 jam lolos — sinyal
//      konvergensi waktu (harga mengerucut ke 0/1 menjelang akhir, sesuai
//      rumus P = Phi((y-x)/lEff), lEff menyusut saat sisa waktu habis).
// Pergerakan terbaru: membandingkan dua snapshot (sebelum vs sekarang).
// Threshold rate 2 poin/jam + minimal 1 poin absolut dikonfirmasi oleh
// scripts/agent-verify.cjs (gap 600 detik + snapshot lama) — lihat
// hidden_files/agent-verify-2026-12-01.json.
import type { MarketView } from "./pmamm";
import type { RadarPool } from "./coingecko";

// ---------------------------------------------------------------------------
// Long-Tail signals (CoinGecko / GeckoTerminal pools) — added 6 Dec 2026.
// Thresholds are COMPUTED from the fetched pool set at runtime, not guessed:
//   * median h24 volume of the set -> volume-surge floor = 3x median.
//   * p90 of |h24 % change| of the set -> surge move floor.
//   * new-pool floor = median h24 volume (a pool <24h old already trading
//     at/above the median volume is a strong early signal).
// See scripts/radar-probe.cjs for the live numbers these formulas produce.
// ---------------------------------------------------------------------------

export const LONGTAIL_SURGE_VOLUME_MULT = 3; // volume >= 3x median volume
export const LONGTAIL_FRESH_MAX_AGE_HOURS = 24;

export interface LongTailMover {
  address: string;
  baseAddress: string;
  name: string;
  baseSymbol: string;
  dex: string;
  priceUsd: number | null;
  changeH24Pct: number | null;
  volumeH24Usd: number;
  reserveUsd: number;
  fdvUsd: number | null;
  ageHours: number | null;
}

export interface LongTailStats {
  poolCount: number;
  medianVolumeH24Usd: number;
  p90AbsChangeH24Pct: number;
  surgeVolumeFloorUsd: number;
  surgeChangeFloorPct: number;
  surgeCount: number;
  freshStrongCount: number;
}

export interface LongTailBrief {
  generatedAt: number;
  stats: LongTailStats;
  /** Volume surge: >= 3x median volume AND +change >= p90 |change|. */
  volumeSurge: LongTailMover[];
  /** New pools (<24h) already trading at/above median volume. */
  freshStrong: LongTailMover[];
  topGainers: LongTailMover[];
  topLosers: LongTailMover[];
  lines: string[];
}

function ltQuantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function toLongTailMover(p: RadarPool, nowMs: number): LongTailMover {
  let ageHours: number | null = null;
  if (p.createdAt) {
    const t = Date.parse(p.createdAt);
    if (isFinite(t)) ageHours = Math.max(0, (nowMs - t) / 3_600_000);
  }
  return {
    address: p.address,
    baseAddress: p.baseAddress,
    name: p.name,
    baseSymbol: p.baseSymbol,
    dex: p.dex,
    priceUsd: p.priceUsd,
    changeH24Pct: p.changeH24Pct,
    volumeH24Usd: p.volumeH24Usd,
    reserveUsd: p.reserveUsd,
    fdvUsd: p.fdvUsd,
    ageHours,
  };
}

function fmtUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}

/**
 * Build the Long-Tail brief from a set of GeckoTerminal pools (pure).
 * `nowMs` is injectable so tests are deterministic.
 */
export function buildLongTailBrief(pools: RadarPool[], nowMs?: number): LongTailBrief {
  const now = nowMs ?? Date.now();
  const movers = pools.map((p) => toLongTailMover(p, now));

  const volumes = movers.map((m) => m.volumeH24Usd).sort((a, b) => a - b);
  const medianVolume = ltQuantile(volumes, 0.5);
  const absChanges = movers
    .map((m) => (m.changeH24Pct === null ? null : Math.abs(m.changeH24Pct)))
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b);
  const p90AbsChange = ltQuantile(absChanges, 0.9);
  const surgeVolumeFloor = LONGTAIL_SURGE_VOLUME_MULT * medianVolume;
  const surgeChangeFloor = p90AbsChange;

  const volumeSurge = movers
    .filter(
      (m) =>
        m.volumeH24Usd >= surgeVolumeFloor &&
        m.changeH24Pct !== null &&
        m.changeH24Pct >= surgeChangeFloor
    )
    .sort((a, b) => b.volumeH24Usd - a.volumeH24Usd)
    .slice(0, 5);
  const freshStrong = movers
    .filter(
      (m) =>
        m.ageHours !== null &&
        m.ageHours <= LONGTAIL_FRESH_MAX_AGE_HOURS &&
        m.volumeH24Usd >= medianVolume
    )
    .sort((a, b) => b.volumeH24Usd - a.volumeH24Usd)
    .slice(0, 5);
  const withChange = movers.filter((m) => m.changeH24Pct !== null);
  const topGainers = [...withChange]
    .sort((a, b) => (b.changeH24Pct ?? 0) - (a.changeH24Pct ?? 0))
    .slice(0, 5);
  const topLosers = [...withChange]
    .sort((a, b) => (a.changeH24Pct ?? 0) - (b.changeH24Pct ?? 0))
    .slice(0, 5);

  const stats: LongTailStats = {
    poolCount: movers.length,
    medianVolumeH24Usd: medianVolume,
    p90AbsChangeH24Pct: p90AbsChange,
    surgeVolumeFloorUsd: surgeVolumeFloor,
    surgeChangeFloorPct: surgeChangeFloor,
    surgeCount: movers.filter(
      (m) =>
        m.volumeH24Usd >= surgeVolumeFloor &&
        m.changeH24Pct !== null &&
        m.changeH24Pct >= surgeChangeFloor
    ).length,
    freshStrongCount: movers.filter(
      (m) =>
        m.ageHours !== null &&
        m.ageHours <= LONGTAIL_FRESH_MAX_AGE_HOURS &&
        m.volumeH24Usd >= medianVolume
    ).length,
  };

  const lines: string[] = [];
  lines.push(
    `${stats.poolCount} trending Solana pools scanned (GeckoTerminal). ` +
      `Median 24h volume ${fmtUsd(medianVolume)}; p90 |24h move| ${p90AbsChange.toFixed(1)}%.`
  );
  if (volumeSurge.length > 0) {
    const top = volumeSurge[0];
    lines.push(
      `Volume surge (≥${LONGTAIL_SURGE_VOLUME_MULT}x median volume + ≥p90 move): ` +
        `${stats.surgeCount} pools — largest "${top.name}" +${(top.changeH24Pct ?? 0).toFixed(1)}% ` +
        `on ${fmtUsd(top.volumeH24Usd)} 24h volume.`
    );
  } else {
    lines.push(
      `No volume surge right now (needs ≥${fmtUsd(surgeVolumeFloor)} 24h volume + ≥${surgeChangeFloor.toFixed(1)}% move).`
    );
  }
  if (freshStrong.length > 0) {
    const top = freshStrong[0];
    lines.push(
      `${stats.freshStrongCount} pools <24h old already trading at/above median volume — ` +
        `strongest "${top.name}" (${fmtUsd(top.volumeH24Usd)} 24h volume).`
    );
  }
  if (topGainers.length > 0) {
    const top = topGainers[0];
    lines.push(
      `Top gainer 24h: "${top.name}" +${(top.changeH24Pct ?? 0).toFixed(1)}%.`
    );
  }
  if (topLosers.length > 0) {
    const top = topLosers[0];
    lines.push(
      `Top loser 24h: "${top.name}" ${(top.changeH24Pct ?? 0).toFixed(1)}%.`
    );
  }
  lines.push(`Paper-trade any radar token — no real funds, P&L tracked on /paper.`);

  return {
    generatedAt: now,
    stats,
    volumeSurge,
    freshStrong,
    topGainers,
    topLosers,
    lines,
  };
}

export const ABNORMAL_MIN_DELTA = 0.2; // 20 poin vs harga awal (~p90)
export const EXTREME_HIGH = 0.9; // harga YES >= 90%
export const EXTREME_LOW = 0.1; // harga YES <= 10%
export const FRESH_MAX_AGE_SECS = 24 * 3600; // pasar "baru": mulai < 24 jam lalu
export const FRESH_MIN_DELTA = 0.05; // 5 poin
export const EXPIRY_MAX_REMAIN_SECS = 24 * 3600; // berakhir < 24 jam lagi
export const EXPIRY_MIN_DELTA = 0.15; // 15 poin
export const RECENT_MIN_ABS = 0.01; // pergerakan terbaru: minimal 1 poin
export const RECENT_MIN_RATE_PER_HOUR = 0.02; // dan minimal 2 poin/jam

export interface Mover {
  marketId: string;
  name: string;
  priceYes: number;
  initialPrice: number;
  delta: number; // priceYes - initialPrice (poin desimal, bisa negatif)
  endTs: number; // epoch detik (untuk countdown di UI)
}

export interface RecentMover {
  marketId: string;
  name: string;
  prevPrice: number;
  priceYes: number;
  /** Perubahan harga dalam poin persen (bisa negatif). */
  deltaPoints: number;
  /** Perubahan per jam dalam poin persen (bisa negatif). */
  ratePerHour: number;
  windowMins: number;
}

/** Snapshot pasar sebelumnya (dari oracle/data/baseline-snapshot.json). */
export interface PreviousSnapshot {
  fetchedAt: number; // epoch detik
  markets: Array<{
    marketId: string;
    name: string;
    priceYes: number;
    initialPriceBps: number;
    startTs: number;
    endTs: number;
  }>;
}

export interface AgentStats {
  medianAbsDelta: number; // poin desimal
  p90AbsDelta: number;
  upCount: number;
  downCount: number;
  movedOver10Count: number; // |delta| >= 10 poin
  abnormalCount: number;
  extremeCount: number;
  freshCount: number;
  expiryCount: number;
  /** Total pasar berakhir < 24 jam (SEBELUM dipotong jadi 5 untuk tampil). */
  expiringSoonCount: number;
}

export interface AgentBrief {
  generatedAt: number; // epoch ms
  liveCount: number;
  topMovers: Mover[];
  newest: MarketView[];
  expiringSoon: MarketView[];
  /** |delta| >= 20 poin vs harga awal (top 5). */
  abnormal: Mover[];
  /** Harga YES >= 90% atau <= 10% (top 5 by |delta|). */
  extreme: Mover[];
  /** Mulai < 24 jam lalu dan |delta| >= 5 poin (top 5). */
  freshMovers: Mover[];
  /** Berakhir < 24 jam lagi dan |delta| >= 15 poin (top 5). */
  expiryConvergence: Mover[];
  /** Bergerak >= 1 poin dengan laju >= 2 poin/jam sejak snapshot (top 5). */
  recentMovers: RecentMover[];
  /** Jendela perbandingan snapshot dalam menit; null = tidak ada snapshot. */
  recentWindowMins: number | null;
  /** Umur snapshot pembanding dalam menit; null = tidak ada snapshot. */
  baselineAgeMins: number | null;
  stats: AgentStats;
  /** Ringkasan (Bahasa Indonesia). */
  lines: string[];
}

const DAY = 86400;

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function toMover(m: MarketView): Mover {
  const initial = m.initialPriceBps / 10000;
  // Bulatkan ke 4 desimal (0,01 poin): 0,6-0,5 harus 0,1 persis, bukan
  // 0,09999999999999998 — supaya ambang batas (>= 10 poin dst.) berperilaku
  // seperti yang diharapkan manusia, bukan artefak float.
  const delta = Math.round((m.priceYes - initial) * 10000) / 10000;
  return {
    marketId: m.marketId,
    name: m.name,
    priceYes: m.priceYes,
    initialPrice: initial,
    delta,
    endTs: m.endTs,
  };
}

function byAbsDelta(a: Mover, b: Mover): number {
  return Math.abs(b.delta) - Math.abs(a.delta);
}

function fmtPct(p: number): string {
  return `${(p * 100).toFixed(1)}%`;
}

function fmtPts(delta: number): string {
  return `${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(1)} poin`;
}

/**
 * Pergerakan besar sejak snapshot sebelumnya (pure function).
 * Membandingkan market yang ada di KEDUA snapshot; mengembalikan yang
 * bergerak >= RECENT_MIN_ABS dengan laju >= RECENT_MIN_RATE_PER_HOUR,
 * diurutkan by |laju| terbesar. Window dalam detik.
 */
export function buildRecentMovers(
  prev: PreviousSnapshot,
  curr: MarketView[],
  windowSecs?: number
): RecentMover[] {
  const w = windowSecs ?? Math.max(1, Math.floor(Date.now() / 1000) - prev.fetchedAt);
  const windowMins = w / 60;
  const prevMap = new Map(prev.markets.map((m) => [m.marketId, m]));
  const out: RecentMover[] = [];
  for (const m of curr) {
    const p = prevMap.get(m.marketId);
    if (!p) continue;
    const d = Math.round((m.priceYes - p.priceYes) * 10000) / 10000;
    const deltaPoints = d * 100;
    const ratePerHour = (d * 3600) / w * 100;
    if (Math.abs(d) >= RECENT_MIN_ABS && Math.abs(ratePerHour) >= RECENT_MIN_RATE_PER_HOUR * 100) {
      out.push({
        marketId: m.marketId,
        name: m.name,
        prevPrice: p.priceYes,
        priceYes: m.priceYes,
        deltaPoints,
        ratePerHour,
        windowMins,
      });
    }
  }
  return out
    .sort((a, b) => Math.abs(b.ratePerHour) - Math.abs(a.ratePerHour))
    .slice(0, 5);
}

export function buildBrief(
  markets: MarketView[],
  opts?: { nowSecs?: number; previous?: PreviousSnapshot | null }
): AgentBrief {
  const now = opts?.nowSecs ?? Math.floor(Date.now() / 1000);
  const live = markets.filter((m) => !m.resolved && m.endTs > now);
  const movers = live.map(toMover);

  const topMovers = [...movers].sort(byAbsDelta).slice(0, 5);
  const newest = [...live].sort((a, b) => b.startTs - a.startTs).slice(0, 5);
  // Jumlah total dihitung SEBELUM slice(0,5): baris ringkasan harus menyebut
  // jumlah sebenarnya (20), bukan batas tampil (5).
  const expiringSoonAll = live.filter((m) => m.endTs - now <= DAY);
  const expiringSoon = [...expiringSoonAll]
    .sort((a, b) => a.endTs - b.endTs)
    .slice(0, 5);

  // --- v1: sinyal ---
  const abnormal = movers
    .filter((m) => Math.abs(m.delta) >= ABNORMAL_MIN_DELTA)
    .sort(byAbsDelta)
    .slice(0, 5);
  const extreme = movers
    .filter((m) => m.priceYes >= EXTREME_HIGH || m.priceYes <= EXTREME_LOW)
    .sort(byAbsDelta)
    .slice(0, 5);
  const freshAll = live
    .filter((m) => now - m.startTs <= FRESH_MAX_AGE_SECS)
    .map(toMover)
    .filter((m) => Math.abs(m.delta) >= FRESH_MIN_DELTA)
    .sort(byAbsDelta);
  const freshMovers = freshAll.slice(0, 5);
  const expiryAll = live
    .filter((m) => m.endTs - now <= EXPIRY_MAX_REMAIN_SECS)
    .map(toMover)
    .filter((m) => Math.abs(m.delta) >= EXPIRY_MIN_DELTA)
    .sort(byAbsDelta);
  const expiryConvergence = expiryAll.slice(0, 5);

  const absDeltas = movers.map((m) => Math.abs(m.delta)).sort((a, b) => a - b);
  const stats: AgentStats = {
    medianAbsDelta: quantile(absDeltas, 0.5),
    p90AbsDelta: quantile(absDeltas, 0.9),
    upCount: movers.filter((m) => m.delta > 0).length,
    downCount: movers.filter((m) => m.delta < 0).length,
    movedOver10Count: movers.filter((m) => Math.abs(m.delta) >= 0.1).length,
    abnormalCount: movers.filter((m) => Math.abs(m.delta) >= ABNORMAL_MIN_DELTA).length,
    extremeCount: movers.filter((m) => m.priceYes >= EXTREME_HIGH || m.priceYes <= EXTREME_LOW).length,
    freshCount: freshAll.length,
    expiryCount: expiryAll.length,
    expiringSoonCount: expiringSoonAll.length,
  };

  // --- v1: pergerakan terbaru vs snapshot ---
  const prev = opts?.previous ?? null;
  let recentMovers: RecentMover[] = [];
  let recentWindowMins: number | null = null;
  let baselineAgeMins: number | null = null;
  if (prev) {
    const windowSecs = Math.max(60, now - prev.fetchedAt);
    recentWindowMins = windowSecs / 60;
    baselineAgeMins = windowSecs / 60;
    recentMovers = buildRecentMovers(prev, live, windowSecs);
  }

  const lines: string[] = [];
  lines.push(`${live.length} pasar live di devnet saat ini.`);
  lines.push(
    `Pergerakan median ${(stats.medianAbsDelta * 100).toFixed(1)} poin dari harga awal; ` +
      `${stats.movedOver10Count} pasar bergerak ≥10 poin (naik ${stats.upCount}, turun ${stats.downCount}).`
  );
  if (abnormal.length > 0) {
    const top = abnormal[0];
    const dir = top.delta >= 0 ? "naik" : "turun";
    lines.push(
      `Abnormal (≥20 poin vs harga awal): ${stats.abnormalCount} pasar — terbesar "${top.name}" ${dir} ` +
        `${fmtPts(top.delta)} (${fmtPct(top.initialPrice)} → ${fmtPct(top.priceYes)}).`
    );
  } else {
    lines.push(`Tidak ada pergerakan abnormal (≥20 poin vs harga awal) saat ini.`);
  }
  if (extreme.length > 0) {
    const top = extreme[0];
    lines.push(
      `${stats.extremeCount} pasar hampir pasti (harga ≥90% atau ≤10%), mis. "${top.name}" ${fmtPct(top.priceYes)}.`
    );
  }
  if (freshMovers.length > 0) {
    const top = freshMovers[0];
    lines.push(
      `Pasar baru (<24 jam) yang sudah bergerak ≥5 poin: ${stats.freshCount} — "${top.name}" ${fmtPts(top.delta)}.`
    );
  }
  if (expiryConvergence.length > 0) {
    const top = expiryConvergence[0];
    lines.push(
      `${stats.expiryCount} pasar berakhir <24 jam bergerak ≥15 poin — harga mengerucut menjelang akhir, mis. "${top.name}" ${fmtPct(top.priceYes)}.`
    );
  }
  if (prev) {
    if (recentMovers.length > 0) {
      const top = recentMovers[0];
      const dir = top.deltaPoints >= 0 ? "naik" : "turun";
      lines.push(
        `Sejak ${recentWindowMins!.toFixed(0)} mnt lalu, pergerakan terbesar: "${top.name}" ${dir} ` +
          `${top.deltaPoints >= 0 ? "+" : ""}${top.deltaPoints.toFixed(1)} poin (${top.ratePerHour >= 0 ? "+" : ""}${top.ratePerHour.toFixed(1)} poin/jam).`
      );
    } else {
      lines.push(
        `Tidak ada pasar yang bergerak ≥1 poin sejak snapshot ${recentWindowMins!.toFixed(0)} mnt lalu.`
      );
    }
  } else {
    lines.push(`Belum ada snapshot pembanding untuk sinyal pergerakan terbaru.`);
  }
  if (expiringSoon.length > 0) {
    lines.push(
      `${stats.expiringSoonCount} pasar berakhir < 24 jam, paling cepat "${expiringSoon[0].name}".`
    );
  }
  if (newest.length > 0) {
    lines.push(`Market terbaru: "${newest[0].name}".`);
  }

  return {
    generatedAt: Date.now(),
    liveCount: live.length,
    topMovers,
    newest,
    expiringSoon,
    abnormal,
    extreme,
    freshMovers,
    expiryConvergence,
    recentMovers,
    recentWindowMins,
    baselineAgeMins,
    stats,
    lines,
  };
}
