// Oracle — test regresi bug effectivePrice sell-side di lib/quote.ts.
// Menguji implementasi ASLI lib/quote.ts (bukan reimplementasi):
//   harga efektif harus SELALU mUSDC per token di keempat arah
//   (buy YES ~= P, buy NO ~= 1-P, sell YES ~= P, sell NO ~= 1-P).
//   Bug lama: sell memakai amountIn/output (token per mUSDC), jadi harga
//   jual tampil terbalik di TradePanel + PaperPanel (mis. 1,54 padahal
//   nilai sebenarnya ~0,65). Toleransi 3% menampung fee 2% + impact
//   trade kecil; nilai lama yang terbalik meleset >100% sehingga
//   check ini pasti menangkap regresi.
// Kurva sintetis HARUS di atas kurva (reserve aktif = titik kurva, tanpa
// offset C — temuan hari-2: reserve mentah di luar kurva memberi quote
// absurd). Tanpa jaringan, tanpa on-chain.
// Usage: node --experimental-strip-types scripts/quote-price-test.mjs
//   Exit 0 = semua check PASS, 1 = ada FAIL.
import { quoteSwap } from "../lib/quote.ts";
import { priceFromReserves, capitalPhi, phi } from "@pm-amm/sdk";

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) pass++;
  else fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

// Titik kurva (sama seperti internal SDK / lib/quote.ts).
function curveY(u, lEff) {
  return lEff * (u * capitalPhi(u) + phi(u));
}
function curveX(u, lEff) {
  return lEff * (u * capitalPhi(u) + phi(u) - u);
}

const now = Math.floor(Date.now() / 1000);
const lEff = 100_000_000; // reserve ~20-70 token, trade 0,01 benar-benar kecil
const curves = [0.5, -1.0].map((u) => {
  const xa = curveX(u, lEff);
  const ya = curveY(u, lEff);
  return { u, xa, ya, lEff, P: priceFromReserves(xa, ya, lEff) };
});

for (const c of curves) {
  const curve = {
    price: c.P,
    reserveYes: c.xa,
    reserveNo: c.ya,
    lZero: c.lEff,
    lEff: c.lEff,
    remainingSecs: 86400,
    endTs: now + 86400,
    offsetC: 0,
    activeYes: c.xa,
    activeNo: c.ya,
  };
  console.log(`[quote-price-test] kurva u=${c.u}: P=${c.P.toFixed(4)}`);
  const dirs = [
    ["usdcToYes", c.P, "buy YES"],
    ["usdcToNo", 1 - c.P, "buy NO"],
    ["yesToUsdc", c.P, "sell YES"],
    ["noToUsdc", 1 - c.P, "sell NO"],
  ];
  for (const [dir, target, label] of dirs) {
    if (target < 0.05) {
      console.log(`  SKIP ${label} (target ${target.toFixed(4)} terlalu kecil)`);
      continue;
    }
    const q = quoteSwap(curve, dir, 10_000);
    const okQuotable = q.quotable && q.outputMicro > 0;
    const relErr = Math.abs(q.effectivePrice - target) / target;
    check(
      `u=${c.u} ${label}: effectivePrice ~= target (<3%)`,
      okQuotable && relErr < 0.03,
      `eff=${q.effectivePrice.toFixed(4)} target=${target.toFixed(4)} relErr=${(relErr * 100).toFixed(2)}%`
    );
    // Harga efektif harus di (0,1) — nilai lama yang terbalik >1.
    check(
      `u=${c.u} ${label}: effectivePrice di (0,1)`,
      q.effectivePrice > 0 && q.effectivePrice < 1,
      `eff=${q.effectivePrice.toFixed(4)}`
    );
  }
  // Trade realistis: jual 0,05 token — harga tetap mUSDC per token (<10%).
  for (const [dir, target, label] of [["yesToUsdc", c.P, "sell YES 0,05"], ["noToUsdc", 1 - c.P, "sell NO 0,05"]]) {
    if (target < 0.05) continue;
    const q = quoteSwap(curve, dir, 50_000);
    const relErr = Math.abs(q.effectivePrice - target) / target;
    check(
      `u=${c.u} ${label}: effectivePrice ~= target (<10%)`,
      q.quotable && relErr < 0.1,
      `eff=${q.effectivePrice.toFixed(4)} target=${target.toFixed(4)}`
    );
  }
}

console.log(`[quote-price-test] ${pass} PASS, ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
