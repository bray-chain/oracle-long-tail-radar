// Oracle — quoting akurat pm-AMM (off-chain, read-only, tanpa signing).
//
// TEMUAN HARI-2 (terverifikasi di 10+ market devnet live, lihat
// scripts/quote-verify.cjs):
// - SDK @pm-amm/sdk 0.2.0 TIDAK mengekspor `quoteSwap`. Primitif quote-nya
//   adalah `estimateSwapOutput` (modul math) — itu yang dipakai di sini.
// - `estimateSwapOutput` yang dipanggil dengan reserve mentah (reserveYes /
//   reserveNo apa adanya) memberi quote ABSURD di hampir semua market live:
//   beli 0,01 mUSDC bisa "mendapat" jutaan YES. Penyebabnya: reserve on-chain
//   = kurva aktif + offset umum C (terbukti: C = x - xKurva(u) = y - yKurva(u)
//   sama persis sampai satuan terakhir di 8/8 market yang dicek). C adalah
//   inventaris pasangan YES/NO "mati" di pool (seed/LP), bukan likuiditas
//   aktif. Quote yang benar memakai reserve AKTIF (x-C, y-C).
// - Dengan reserve aktif, harga efektif trade kecil = harga read-path
//   P = Phi((reserveNo-reserveYes)/lEff) sampai <0,1% di semua market,
//   kedua sisi (kecuali sisi yang harganya sudah ekstrem, mis. NO di P=0,997
//   — di sana impact relatif terhadap (1-P) memang besar; itu ekonomi yang
//   benar, bukan bug).
// - Fee swap 2% (SWAP_FEE_BPS=200, SDK) dikenakan pada INPUT — asumsi standar
//   AMM (fee dipotong dari amountIn, dibagi 50% DAO / 50% kreator market).
//   Asumsi ini BELUM bisa dikonfirmasi on-chain (gate write cycle masih
//   terblokir tanpa SOL); akan dicek ulang begitu satu swap nyata jalan.
//   Slippage default 1% di atas quote setelah fee.
//
// Semua fungsi di sini murni matematika (tidak ada RPC, tidak ada signing),
// jadi aman dipakai di browser (TradePanel) maupun di script Node.
import {
  estimateSwapOutput,
  priceFromReserves,
  i80f48ToNumber,
  capitalPhi,
  phi,
  SWAP_FEE_BPS,
} from "@pm-amm/sdk";
import type { MarketAccount } from "@pm-amm/sdk";

export const FEE_BPS = SWAP_FEE_BPS; // 200 = 2%
export const SLIPPAGE_BPS_DEFAULT = 100; // 1%

export type SwapDirection = "usdcToYes" | "usdcToNo" | "yesToUsdc" | "noToUsdc";

export interface MarketCurve {
  price: number; // harga YES read-path, [0,1]
  reserveYes: number; // reserve on-chain mentah (satuan mikro)
  reserveNo: number;
  lZero: number;
  lEff: number;
  remainingSecs: number;
  endTs: number;
  /** Offset umum C: reserve = kurva(u) + C. Sama untuk YES dan NO. */
  offsetC: number;
  /** Reserve aktif (kurva): yang dipakai untuk quote. */
  activeYes: number;
  activeNo: number;
}

export interface Quote {
  direction: SwapDirection;
  /** Yang dibayar user: mUSDC (buy) atau token YES/NO (sell), satuan mikro. */
  amountInMicro: number;
  feeMicro: number;
  effectiveInMicro: number;
  /** Yang diterima user: token YES/NO (buy) atau mUSDC (sell), satuan mikro. */
  outputMicro: number;
  /** minOutput dengan slippage — ini yang dikirim ke program sebagai minOutput. */
  minOutputMicro: number;
  priceBefore: number; // harga YES sebelum trade
  priceAfter: number; // harga YES sesudah trade
  priceImpact: number; // |priceAfter-priceBefore| / priceBefore
  /** Harga efektif: USDC per token (buy) atau USDC diterima per token (sell). */
  effectivePrice: number;
  slippageBps: number;
  quotable: boolean;
  reason?: string;
}

function curveY(u: number, lEff: number): number {
  return lEff * (u * capitalPhi(u) + phi(u));
}
function curveX(u: number, lEff: number): number {
  return lEff * (u * capitalPhi(u) + phi(u) - u);
}

// Sama seperti internal SDK (tidak diekspor SDK): cari x dari y di kurva.
// Dipakai hanya untuk inversi sell-side.
function findXFromY(yTarget: number, lEff: number): number {
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (curveY(mid, lEff) < yTarget) lo = mid;
    else hi = mid;
  }
  return curveX((lo + hi) / 2, lEff);
}
function findYFromX(xTarget: number, lEff: number): number {
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (curveX(mid, lEff) > xTarget) lo = mid;
    else hi = mid;
  }
  return curveY((lo + hi) / 2, lEff);
}

/** Bangun kurva market dari akun on-chain + waktu sekarang. */
export function marketCurve(a: MarketAccount, nowSecs?: number): MarketCurve {
  const now = nowSecs ?? Math.floor(Date.now() / 1000);
  const remaining = Math.max(Number(a.endTs) - now, 0);
  const x = i80f48ToNumber(a.reserveYes);
  const y = i80f48ToNumber(a.reserveNo);
  const lZero = i80f48ToNumber(a.lZero);
  const lEff = lZero * Math.sqrt(remaining);
  const price =
    lEff > 0 ? priceFromReserves(x, y, lEff) : Number(a.initialPriceBps) / 10000;
  // Offset C: x - xKurva(u) == y - yKurva(u) (terbukti empiris di devnet).
  let offsetC = 0;
  let activeYes = x;
  let activeNo = y;
  if (lEff > 0) {
    const u = (y - x) / lEff;
    offsetC = x - curveX(u, lEff);
    activeYes = x - offsetC;
    activeNo = y - offsetC;
  }
  return {
    price: Math.min(0.9999, Math.max(0.0001, price)),
    reserveYes: x,
    reserveNo: y,
    lZero,
    lEff,
    remainingSecs: remaining,
    endTs: Number(a.endTs),
    offsetC,
    activeYes,
    activeNo,
  };
}

function unquotable(
  direction: SwapDirection,
  amountInMicro: number,
  reason: string
): Quote {
  return {
    direction,
    amountInMicro,
    feeMicro: 0,
    effectiveInMicro: 0,
    outputMicro: 0,
    minOutputMicro: 0,
    priceBefore: 0.5,
    priceAfter: 0.5,
    priceImpact: 0,
    effectivePrice: 0,
    slippageBps: SLIPPAGE_BPS_DEFAULT,
    quotable: false,
    reason,
  };
}

/**
 * Quote satu swap. Buy (usdcToYes/usdcToNo): amountIn = mUSDC mikro.
 * Sell (yesToUsdc/noToUsdc): amountIn = token YES/NO mikro.
 * Sell dihitung sebagai invers eksak buy di kurva yang sama (biseksi),
 * karena SDK tidak menyediakan quote jual.
 */
export function quoteSwap(
  curve: MarketCurve,
  direction: SwapDirection,
  amountInMicro: number,
  slippageBps: number = SLIPPAGE_BPS_DEFAULT
): Quote {
  if (!isFinite(amountInMicro) || amountInMicro <= 0) {
    return unquotable(direction, amountInMicro, "jumlah harus > 0");
  }
  if (curve.lEff <= 0 || curve.remainingSecs <= 0) {
    return unquotable(direction, amountInMicro, "market kedaluwarsa / tanpa likuiditas");
  }
  if (!(curve.activeYes > 0) || !(curve.activeNo > 0)) {
    return unquotable(direction, amountInMicro, "reserve aktif tidak valid");
  }
  // Guard: u di luar [-6, 6] membuat biseksi kurva jenuh (limit yang sama
  // dipakai SDK). Market seperti itu praktis tidak bisa di-quote.
  const u = (curve.activeNo - curve.activeYes) / curve.lEff;
  if (!isFinite(u) || Math.abs(u) > 5.9) {
    return unquotable(direction, amountInMicro, "harga terlalu ekstrem untuk di-quote");
  }

  const feeMicro = (amountInMicro * FEE_BPS) / 10000;
  const effectiveIn = amountInMicro - feeMicro;
  const priceBefore = curve.price;

  let output = 0;
  let priceAfter = priceBefore;

  if (direction === "usdcToYes" || direction === "usdcToNo") {
    const side = direction === "usdcToYes" ? "yes" : "no";
    const est = estimateSwapOutput(
      curve.activeYes,
      curve.activeNo,
      curve.lEff,
      effectiveIn,
      side
    );
    output = est.output;
    priceAfter = est.priceAfter;
  } else {
    // Sell: cari d (USDC keluar) sehingga state pasca-jual tetap di kurva.
    // yesToUsdc: (ya - d) = findYFromX(xa + qEff - d)
    // noToUsdc:  (xa - d) = findXFromY(ya + qEff - d)
    const isYes = direction === "yesToUsdc";
    const xa = curve.activeYes;
    const ya = curve.activeNo;
    const q = effectiveIn;
    const f = (d: number) =>
      isYes
        ? ya - d - findYFromX(xa + q - d, curve.lEff)
        : xa - d - findXFromY(ya + q - d, curve.lEff);
    // f(0) > 0, f(q) < 0, monoton turun -> satu akar di (0, q).
    if (!(f(0) > 0)) {
      return unquotable(direction, amountInMicro, "sell tidak valid di kurva ini");
    }
    let lo = 0;
    let hi = q;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) > 0) lo = mid;
      else hi = mid;
    }
    const d = (lo + hi) / 2;
    output = d;
    const xaAfter = isYes ? xa + q - d : xa - d;
    const yaAfter = isYes ? ya - d : ya + q - d;
    priceAfter = priceFromReserves(xaAfter, yaAfter, curve.lEff);
  }

  if (!isFinite(output) || output <= 0) {
    return unquotable(direction, amountInMicro, "quote menghasilkan output 0");
  }
  const priceImpact =
    priceBefore > 0 ? Math.abs(priceAfter - priceBefore) / priceBefore : 0;
  const minOutputMicro = Math.max(
    0,
    Math.floor(output * (1 - slippageBps / 10000))
  );
  // Harga efektif SELALU mUSDC per token (kontrak interface di atas):
  // buy = mUSDC dibayar / token diterima; sell = mUSDC diterima / token
  // dijual. amountIn/output mentah hanya benar untuk buy — untuk sell ia
  // terbalik (token per mUSDC) dan menyesatkan di UI.
  const isSell = direction === "yesToUsdc" || direction === "noToUsdc";
  const effectivePrice = isSell
    ? output / amountInMicro
    : amountInMicro / output;
  return {
    direction,
    amountInMicro,
    feeMicro,
    effectiveInMicro: effectiveIn,
    outputMicro: output,
    minOutputMicro,
    priceBefore,
    priceAfter,
    priceImpact,
    effectivePrice,
    slippageBps,
    quotable: true,
  };
}
