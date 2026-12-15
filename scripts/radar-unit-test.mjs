// Oracle — unit test Long-Tail Radar (6 Des 2026).
// Menguji implementasi ASLI lib/coingecko.ts, lib/agent.ts (buildLongTailBrief)
// dan lib/paper.ts (paper-trade token) dengan fixture sintetis yang hasilnya
// dihitung tangan (deterministik, tanpa network).
// Usage: node --experimental-strip-types scripts/radar-unit-test.mjs
//   Exit 0 = semua check PASS, 1 = ada FAIL.
import {
  parsePool,
  parseToken,
  parseOhlcv,
  filterPools,
  topMovers,
  poolAgeHours,
  isCacheFresh,
  RADAR_CACHE_TTL_MS,
} from "../lib/coingecko.ts";
import { buildLongTailBrief, LONGTAIL_SURGE_VOLUME_MULT } from "../lib/agent.ts";
import {
  emptyPortfolio,
  executePaperTokenBuy,
  executePaperTokenSell,
  valuePortfolio,
  positionValue,
  positionPnl,
  avgCost,
  radarMarketId,
  PAPER_START_CASH_MICRO,
} from "../lib/paper.ts";

const NOW_MS = 1796515200_000; // 2026-12-06 00:00 UTC (tetap, deterministik)
const H = 3_600_000;

let failures = 0;
function check(name, cond, detail) {
  console.log(`  [${cond ? "PASS" : "FAIL"}] ${name} — ${detail}`);
  if (!cond) failures++;
}
function approx(a, b, eps = 1e-9) {
  return Math.abs(a - b) < eps;
}

// ---------- 1. parsePool (fixture GeckoTerminal asli, dipotong) ----------
console.log("== parsePool ==");
const rawPool = {
  id: "solana_HDdRBMyVg8BXH8Zwz3EYLhsBfssS3RDncM16xa16bypB",
  type: "pool",
  attributes: {
    base_token_price_usd: "0.000273575862841677",
    address: "HDdRBMyVg8BXH8Zwz3EYLhsBfssS3RDncM16xa16bypB",
    name: "P=NIS / SOL",
    pool_created_at: "2026-12-05T00:35:16Z",
    fdv_usd: "270347.10470061",
    market_cap_usd: null,
    price_change_percentage: { m5: "4.116", h1: "-23.855", h24: "-43.969" },
    transactions: { h24: { buys: 24247, sells: 19506 } },
    volume_usd: { h1: "42668.6372442272", h24: "2088483.3663131" },
    reserve_in_usd: "43313.5926",
  },
  relationships: {
    base_token: { data: { id: "solana_8qaUqpEvLPLL7Yy8Qrh9U3Bm2XfQgaHRRSc3iDe7pump", type: "token" } },
    dex: { data: { id: "pumpswap", type: "dex" } },
  },
};
const p = parsePool(rawPool);
check("parsePool: address", p?.address === "HDdRBMyVg8BXH8Zwz3EYLhsBfssS3RDncM16xa16bypB", p?.address ?? "null");
check("parsePool: baseSymbol P=NIS", p?.baseSymbol === "P=NIS", p?.baseSymbol ?? "null");
check("parsePool: baseAddress", p?.baseAddress === "8qaUqpEvLPLL7Yy8Qrh9U3Bm2XfQgaHRRSc3iDe7pump", p?.baseAddress ?? "null");
check("parsePool: priceUsd", approx(p?.priceUsd ?? 0, 0.000273575862841677), String(p?.priceUsd));
check("parsePool: changeH24 -43.969", approx(p?.changeH24Pct ?? 0, -43.969), String(p?.changeH24Pct));
check("parsePool: volumeH24", approx(p?.volumeH24Usd ?? 0, 2088483.3663131), String(p?.volumeH24Usd));
check("parsePool: reserve", approx(p?.reserveUsd ?? 0, 43313.5926), String(p?.reserveUsd));
check("parsePool: fdv", approx(p?.fdvUsd ?? 0, 270347.10470061), String(p?.fdvUsd));
check("parsePool: marketCap null", p?.marketCapUsd === null, String(p?.marketCapUsd));
check("parsePool: txnsH24 43753", p?.txnsH24 === 43753, String(p?.txnsH24));
check("parsePool: dex pumpswap", p?.dex === "pumpswap", p?.dex ?? "null");
check("parsePool: null/angka rusak -> null", parsePool(null) === null && parsePool({ attributes: {} }) === null, "ok");
check("poolAgeHours ~23.4 jam", (() => {
  const h = poolAgeHours(p, NOW_MS);
  return h !== null && Math.abs(h - 23.41) < 0.05;
})(), String(poolAgeHours(p, NOW_MS)));

// ---------- 2. parseToken + parseOhlcv ----------
console.log("== parseToken / parseOhlcv ==");
const rawToken = {
  data: {
    attributes: {
      address: "8qaUqpEvLPLL7Yy8Qrh9U3Bm2XfQgaHRRSc3iDe7pump",
      name: "p=nis",
      symbol: "P=NIS",
      decimals: 6,
      price_usd: "0.0002735758628",
      fdv_usd: "270347.104741795",
      total_reserve_in_usd: "37785.880182977887",
      volume_usd: { h24: "2892603.27426907" },
      market_cap_usd: null,
      coingecko_coin_id: null,
      image_url: "https://assets.geckoterminal.com/x.png",
    },
    relationships: {
      top_pools: { data: [{ id: "solana_HDdRBMyVg8BXH8Zwz3EYLhsBfssS3RDncM16xa16bypB", type: "pool" }] },
    },
  },
};
const t = parseToken(rawToken);
check("parseToken: symbol", t?.symbol === "P=NIS", t?.symbol ?? "null");
check("parseToken: priceUsd", approx(t?.priceUsd ?? 0, 0.0002735758628), String(t?.priceUsd));
check("parseToken: topPoolAddress", t?.topPoolAddress === "HDdRBMyVg8BXH8Zwz3EYLhsBfssS3RDncM16xa16bypB", t?.topPoolAddress ?? "null");
check("parseToken: coingeckoCoinId null", t?.coingeckoCoinId === null, String(t?.coingeckoCoinId));
check("parseToken: rusak -> null", parseToken({}) === null, "ok");

const rawOhlcv = {
  data: {
    attributes: {
      ohlcv_list: [
        [1796428800, 0.000024, 0.001733, 0.0000177, 0.000486, 8102442.12],
        [1796515200, 0.000486, 0.000585, 0.000258, 0.000273, 339795.2],
        ["jelek", 1, 2, 3, 4, 5], // baris rusak dibuang
      ],
    },
  },
};
const bars = parseOhlcv(rawOhlcv);
check("parseOhlcv: 2 bar valid", bars.length === 2, `n=${bars.length}`);
check("parseOhlcv: urut ts naik", bars[0].ts === 1796428800 && bars[1].ts === 1796515200, `${bars[0]?.ts},${bars[1]?.ts}`);
check("parseOhlcv: close bar 2", approx(bars[1].close, 0.000273), String(bars[1]?.close));
check("parseOhlcv: kosong -> []", parseOhlcv({}).length === 0, "ok");

// ---------- 3. filterPools + topMovers ----------
console.log("== filterPools / topMovers ==");
function mkPool(addr, sym, vol24, liq, ch24, createdHoursAgo) {
  return {
    address: addr, name: `${sym} / SOL`, baseSymbol: sym, baseName: sym,
    baseAddress: `mint-${sym}`, dex: "pumpswap",
    priceUsd: 0.001, changeH24Pct: ch24, changeH1Pct: 0,
    volumeH24Usd: vol24, volumeH1Usd: 0, reserveUsd: liq,
    fdvUsd: 100000, marketCapUsd: null,
    createdAt: new Date(NOW_MS - createdHoursAgo * H).toISOString(),
    txnsH24: 100,
  };
}
const poolSet = [
  mkPool("a", "AAA", 5000, 20000, 120, 100),
  mkPool("b", "BBB", 3000, 500, 45, 5), // likuiditas kecil
  mkPool("c", "CCC", 8000, 30000, -60, 200),
  mkPool("d", "DDD", 100, 100, 300, 2), // volume kecil
  mkPool("e", "EEE", 6000, 25000, null, 50), // tanpa change
];
const filtered = filterPools(poolSet, { minLiquidityUsd: 10000, minVolumeH24Usd: 1000 });
check("filterPools: 3 lolos (b,d gugur)", filtered.length === 3, `n=${filtered.length}`);
check("filterPools: urut volume desc (c,e,a)", filtered.map((x) => x.baseSymbol).join(",") === "CCC,EEE,AAA", filtered.map((x) => x.baseSymbol).join(","));
check("topMovers gainers: DDD,AAA", topMovers(poolSet, "gainers", 2).map((x) => x.baseSymbol).join(",") === "DDD,AAA", topMovers(poolSet, "gainers", 2).map((x) => x.baseSymbol).join(","));
check("topMovers losers: CCC,BBB", topMovers(poolSet, "losers", 2).map((x) => x.baseSymbol).join(",") === "CCC,BBB", topMovers(poolSet, "losers", 2).map((x) => x.baseSymbol).join(","));
check("topMovers: EEE (null change) tidak masuk", !topMovers(poolSet, "gainers", 10).some((x) => x.baseSymbol === "EEE"), "ok");

// ---------- 4. Cache TTL (pure) ----------
console.log("== cache TTL ==");
check("TTL = 60 detik", RADAR_CACHE_TTL_MS === 60_000, String(RADAR_CACHE_TTL_MS));
check("isCacheFresh: 59 detik -> fresh", isCacheFresh(1000, 60_000, 60_000) === true, "ok");
check("isCacheFresh: 60 detik -> basi", isCacheFresh(1000, 61_000, 60_000) === false, "ok");
check("isCacheFresh: waktu mundur -> tidak fresh", isCacheFresh(5000, 1000, 60_000) === false, "ok");

// ---------- 5. buildLongTailBrief (ambang dihitung dari data) ----------
console.log("== buildLongTailBrief ==");
// 10 pool: volume [100,200,300,400,500,600,700,800,900,10000]
// median (quantile 0.5, indeks 5) = 600 -> surge floor = 3*600 = 1800.
// |change|: [5,10,15,20,25,30,35,40,45,200] -> p90 (indeks 9) = 200.
// Surge butuh volume >=1800 DAN change >= +200: hanya pool J (10000, +200).
// Fresh <24h + volume >= median 600: B(5h,300)? tidak; F(2h,700)? ya; J(1h,10000)? ya.
const ltPools = [
  mkPool("p1", "A", 100, 1000, 5, 100),
  mkPool("p2", "B", 200, 1000, -10, 5),
  mkPool("p3", "C", 300, 1000, 15, 100),
  mkPool("p4", "D", 400, 1000, -20, 100),
  mkPool("p5", "E", 500, 1000, 25, 100),
  mkPool("p6", "F", 600, 1000, -30, 2),
  mkPool("p7", "G", 700, 1000, 35, 100),
  mkPool("p8", "H", 800, 1000, -40, 100),
  mkPool("p9", "I", 900, 1000, 45, 100),
  mkPool("p10", "J", 10000, 1000, 200, 1),
];
const brief = buildLongTailBrief(ltPools, NOW_MS);
check("median volume = 600", approx(brief.stats.medianVolumeH24Usd, 600), String(brief.stats.medianVolumeH24Usd));
check("p90 |change| = 200", approx(brief.stats.p90AbsChangeH24Pct, 200), String(brief.stats.p90AbsChangeH24Pct));
check("surge floor = 1800 (3x median)", approx(brief.stats.surgeVolumeFloorUsd, 1800), String(brief.stats.surgeVolumeFloorUsd));
check("surge = 1 (hanya J)", brief.stats.surgeCount === 1 && brief.volumeSurge[0]?.baseSymbol === "J", `n=${brief.stats.surgeCount}`);
check("freshStrong = 2 (F,J)", brief.stats.freshStrongCount === 2, `n=${brief.stats.freshStrongCount}`);
check("topGainers[0] = J (+200)", brief.topGainers[0]?.baseSymbol === "J", brief.topGainers[0]?.baseSymbol ?? "null");
check("topLosers[0] = H (-40)", brief.topLosers[0]?.baseSymbol === "H", brief.topLosers[0]?.baseSymbol ?? "null");
check("multiplier diekspor = 3", LONGTAIL_SURGE_VOLUME_MULT === 3, String(LONGTAIL_SURGE_VOLUME_MULT));
check("lines menyebut 10 pools", brief.lines[0].includes("10 trending"), brief.lines[0]);
check("brief kosong: 0 pool, tanpa crash", (() => {
  const b = buildLongTailBrief([], NOW_MS);
  return b.stats.poolCount === 0 && b.volumeSurge.length === 0 && b.lines.length > 0;
})(), "ok");

// ---------- 6. Paper-trade token ----------
console.log("== paper-trade token ==");
const ADDR = "8qaUqpEvLPLL7Yy8Qrh9U3Bm2XfQgaHRRSc3iDe7pump";
const input = { tokenAddress: ADDR, tokenName: "p=nis", tokenSymbol: "P=NIS", priceUsd: 0.0002735758628 };
const start = emptyPortfolio();
check("kas awal 1000", start.cashMicro === PAPER_START_CASH_MICRO, String(start.cashMicro));

// Beli 10 mUSDC @ 0.0002735758628 -> ~36552.9323 token -> qtyMicro 36552932329 (floor).
const bought = executePaperTokenBuy(start, input, 10_000_000);
check("buy: bukan error", !("error" in bought), "error" in bought ? bought.error : "ok");
if (!("error" in bought)) {
  check("buy: kas 990", bought.cashMicro === 990_000_000, String(bought.cashMicro));
  check("buy: 1 posisi LONG", bought.positions.length === 1 && bought.positions[0].side === "LONG", JSON.stringify(bought.positions.map((x) => x.side)));
  check("buy: kind token + marketId radar:", bought.positions[0].kind === "token" && bought.positions[0].marketId === radarMarketId(ADDR), bought.positions[0].marketId);
  check("buy: qtyMicro 36552932329", bought.positions[0].qtyMicro === 36552932329, String(bought.positions[0].qtyMicro));
  check("buy: avgCost = harga beli", approx(avgCost(bought.positions[0]), 0.0002735758628, 1e-9), String(avgCost(bought.positions[0])));
  check("buy: 1 trade LONG", bought.trades.length === 1 && bought.trades[0].side === "LONG" && bought.trades[0].kind === "token", JSON.stringify(bought.trades[0]));

  // Harga naik 2x -> nilai posisi ~20, kas 990, ekuitas ~1010, P&L ~+10.
  const v2x = valuePortfolio(bought, { [radarMarketId(ADDR)]: 0.0005471517256 });
  check("value 2x: equity ~1010", Math.abs(v2x.equityMicro / 1e6 - 1010) < 0.02, (v2x.equityMicro / 1e6).toFixed(4));
  check("value 2x: pnl ~+10", Math.abs(v2x.pnlMicro / 1e6 - 10) < 0.02, (v2x.pnlMicro / 1e6).toFixed(4));
  check("value 2x: stale 0", v2x.staleCount === 0, String(v2x.staleCount));

  // Harga tidak termuat -> dinilai pakai biaya (stale), P&L 0.
  const vStale = valuePortfolio(bought, {});
  check("value tanpa harga: equity 1000 (stale)", vStale.equityMicro === PAPER_START_CASH_MICRO && vStale.staleCount === 1, `${vStale.equityMicro} stale=${vStale.staleCount}`);

  // Jual setengah @ harga 2x -> terima ~10, kas 1000, sisa posisi setengah.
  const half = Math.floor(bought.positions[0].qtyMicro / 2);
  const sold = executePaperTokenSell(bought, ADDR, half, 0.0005471517256);
  check("sell setengah: bukan error", !("error" in sold), "error" in sold ? sold.error : "ok");
  if (!("error" in sold)) {
    check("sell: kas ~1000", Math.abs(sold.cashMicro / 1e6 - 1000) < 0.02, (sold.cashMicro / 1e6).toFixed(4));
    check("sell: posisi tersisa setengah", sold.positions.length === 1 && Math.abs(sold.positions[0].qtyMicro - (bought.positions[0].qtyMicro - half)) <= 1, String(sold.positions[0]?.qtyMicro));
    check("sell: 2 trades", sold.trades.length === 2, String(sold.trades.length));
    // Jual semua -> posisi hilang, kas ~1010 (10 untung dari setengah pertama + 10 dari setengah kedua... cek: total terima ~20, kas 990+20=1010).
    const soldAll = executePaperTokenSell(sold, ADDR, sold.positions[0].qtyMicro, 0.0005471517256);
    check("sell semua: bukan error", !("error" in soldAll), "error" in soldAll ? soldAll.error : "ok");
    if (!("error" in soldAll)) {
      check("sell semua: posisi 0", soldAll.positions.length === 0, String(soldAll.positions.length));
      check("sell semua: kas ~1010", Math.abs(soldAll.cashMicro / 1e6 - 1010) < 0.05, (soldAll.cashMicro / 1e6).toFixed(4));
    }
  }

  // positionValue / positionPnl langsung.
  const pos = bought.positions[0];
  check("positionValue 2x ~20", Math.abs(positionValue(pos, 0.0005471517256) / 1e6 - 20) < 0.02, (positionValue(pos, 0.0005471517256) / 1e6).toFixed(4));
  check("positionPnl 2x ~+10", Math.abs(positionPnl(pos, 0.0005471517256) / 1e6 - 10) < 0.02, (positionPnl(pos, 0.0005471517256) / 1e6).toFixed(4));
}

// Error paths.
const errCash = executePaperTokenBuy(start, input, 2_000_000_000);
check("buy melebihi kas -> error", "error" in errCash, "error" in errCash ? errCash.error : "no error");
const errPrice = executePaperTokenBuy(start, { ...input, priceUsd: 0 }, 10_000_000);
check("buy harga 0 -> error", "error" in errPrice, "error" in errPrice ? errPrice.error : "no error");
const errSell = executePaperTokenSell(start, ADDR, 1_000_000, 0.001);
check("sell tanpa posisi -> error", "error" in errSell, "error" in errSell ? errSell.error : "no error");
const errSellQty = executePaperTokenSell(
  "error" in bought ? start : bought, ADDR, 999_999_999_999, 0.001
);
check("sell melebihi posisi -> error", "error" in errSellQty, "error" in errSellQty ? errSellQty.error : "no error");

// Posisi pasar lama TIDAK berubah perilakunya (regresi).
const marketPos = { marketId: "123", marketName: "M", side: "YES", qtyMicro: 1_000_000, costMicro: 500_000 };
check("regresi: positionValue pasar YES @0.6 = 600k", positionValue(marketPos, 0.6) === 600_000, String(positionValue(marketPos, 0.6)));
const marketPosNo = { ...marketPos, side: "NO" };
check("regresi: positionValue pasar NO @0.6 = 400k", positionValue(marketPosNo, 0.6) === 400_000, String(positionValue(marketPosNo, 0.6)));

console.log(failures === 0 ? "SEMUA CHECK PASS" : `${failures} CHECK FAIL`);
process.exit(failures === 0 ? 0 : 1);
