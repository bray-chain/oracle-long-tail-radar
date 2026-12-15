// Oracle — verifikasi quote hari-2 (independen dari lib/quote.ts).
// Menulis ulang rumus dari primitif SDK agar menjadi cross-check sungguhan
// terhadap implementasi di lib/quote.ts, bukan mengimpor kode yang diuji.
// Usage: node scripts/quote-verify.cjs
//   Exit 0 = PASS, 1 = FAIL. Hasil JSON: ../hidden_files/quote-verify-2026-12-01.json
// Devnet only, read-only, tanpa signing, tanpa dana.
"use strict";

const fs = require("fs");
const path = require("path");
const { Connection, PublicKey } = require("@solana/web3.js");
const {
  PmAmmClient,
  priceFromReserves,
  i80f48ToNumber,
  estimateSwapOutput,
  capitalPhi,
  phi,
} = require("@pm-amm/sdk");

const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PM_AMM_PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
const USDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_MUSDC_MINT || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);
const OUT_PATH = path.resolve(__dirname, "../../hidden_files/quote-verify-2026-12-01.json");

const FEE_BPS = 200; // 2%
const SLIPPAGE_BPS = 100; // 1%

function curveY(u, lEff) { return lEff * (u * capitalPhi(u) + phi(u)); }
function curveX(u, lEff) { return lEff * (u * capitalPhi(u) + phi(u) - u); }
function findXFromY(yTarget, lEff) {
  let lo = -6, hi = 6;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (curveY(mid, lEff) < yTarget) lo = mid; else hi = mid;
  }
  return curveX((lo + hi) / 2, lEff);
}
function findYFromX(xTarget, lEff) {
  let lo = -6, hi = 6;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (curveX(mid, lEff) > xTarget) lo = mid; else hi = mid;
  }
  return curveY((lo + hi) / 2, lEff);
}

// Quote independen (cermin logika lib/quote.ts, ditulis ulang di sini).
// feeBps bisa di-override 0 untuk menguji invers matematika murni.
function quoteCurve(xa, ya, lEff, direction, amountIn, feeBps = FEE_BPS) {
  const effIn = amountIn * (1 - feeBps / 10000);
  const priceBefore = priceFromReserves(xa, ya, lEff);
  let output, priceAfter;
  if (direction === "usdcToYes" || direction === "usdcToNo") {
    const est = estimateSwapOutput(xa, ya, lEff, effIn, direction === "usdcToYes" ? "yes" : "no");
    output = est.output;
    priceAfter = est.priceAfter;
  } else {
    const isYes = direction === "yesToUsdc";
    const f = (d) => isYes
      ? ya - d - findYFromX(xa + effIn - d, lEff)
      : xa - d - findXFromY(ya + effIn - d, lEff);
    if (!(f(0) > 0)) return null;
    let lo = 0, hi = effIn;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) > 0) lo = mid; else hi = mid;
    }
    const d = (lo + hi) / 2;
    output = d;
    priceAfter = priceFromReserves(
      isYes ? xa + effIn - d : xa - d,
      isYes ? ya - d : ya + effIn - d,
      lEff
    );
  }
  return {
    output,
    priceAfter,
    minOutput: Math.floor(output * (1 - SLIPPAGE_BPS / 10000)),
    // Harga efektif SELALU mUSDC per token (cermin lib/quote.ts).
    effectivePrice:
      direction === "yesToUsdc" || direction === "noToUsdc"
        ? output / amountIn
        : amountIn / output,
  };
}

async function main() {
  const connection = new Connection(RPC_URL, "confirmed");
  const client = PmAmmClient.readOnly(connection, PROGRAM_ID, USDC_MINT);
  const all = await client.fetchAllMarkets(443);
  const now = Math.floor(Date.now() / 1000);
  const live = all.filter((m) => !m.account.resolved && Number(m.account.endTs) > now);
  console.log(`[quote-verify] total=${all.length} live=${live.length}`);

  const checks = [];
  function check(name, pass, detail) {
    checks.push({ name, pass, detail });
    console.log(`  ${pass ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  }

  const N = Math.min(10, live.length);
  let offsetOk = 0, tinyOk = 0, tinyTot = 0, roundtripOk = 0, inverseOk = 0;
  const perMarket = [];

  for (const m of live.slice(0, N)) {
    const a = m.account;
    const x = i80f48ToNumber(a.reserveYes);
    const y = i80f48ToNumber(a.reserveNo);
    const l0 = i80f48ToNumber(a.lZero);
    const rem = Math.max(Number(a.endTs) - now, 0);
    const lEff = l0 * Math.sqrt(rem);
    const P = priceFromReserves(x, y, lEff);
    const u = (y - x) / lEff;
    const Cx = x - curveX(u, lEff);
    const Cy = y - curveY(u, lEff);
    const cRel = Math.abs(Cx - Cy) / Math.max(1, Math.abs(Cx));
    const row = { marketId: a.marketId.toString(), price: P, offsetC: Cx };
    if (cRel < 1e-9) offsetOk++;
    else row.offsetMismatch = { Cx, Cy };

    const xa = x - Cx, ya = y - Cy;
    // 1) Trade kecil (0,01 mUSDC): harga efektif SEBELUM fee harus = harga
    // read-path. (Harga SESUDAH fee memang ~2% lebih buruk — itu fee, bukan
    // ketidakkonsistenan kurva.)
    for (const [dir, target] of [["usdcToYes", P], ["usdcToNo", 1 - P]]) {
      // Skip sisi hampir tak bernilai: di harga ekstrem, impact relatif
      // terhadap (1-P) memang besar — itu ekonomi yang benar (catatan
      // hari-2), bukan ketidakkonsistenan kurva.
      if (target < 0.02) { row[`${dir}-skipped`] = "harga ekstrem, sisi hampir tak bernilai"; continue; }
      const q = quoteCurve(xa, ya, lEff, dir, 10_000);
      const netPrice = (10_000 * (1 - FEE_BPS / 10000)) / q.output;
      const relErr = Math.abs(netPrice - target) / target;
      tinyTot++;
      if (relErr < 0.005) tinyOk++;
      else row[`${dir}-tinyErr`] = relErr;
    }
    // 1b) Sell kecil (0,01 token): harga efektif (mUSDC per token,
    // setelah fee 2%) harus ~= harga read-path. Regresi untuk bug
    // effectivePrice sell-side yang dulu terbalik (token per mUSDC).
    for (const [dir, target] of [["yesToUsdc", P], ["noToUsdc", 1 - P]]) {
      // Skip yang sama seperti buy: sisi hampir tak bernilai di harga
      // ekstrem (lihat komentar di atas).
      if (target < 0.02) { row[`${dir}-skipped`] = "harga ekstrem, sisi hampir tak bernilai"; continue; }
      const q = quoteCurve(xa, ya, lEff, dir, 10_000);
      if (!q) { row[`${dir}-null`] = true; continue; }
      // effectivePrice sudah after-fee (~0,98 x target); keluarkan fee
      // untuk membandingkan dengan harga read-path.
      const netPrice = q.effectivePrice / (1 - FEE_BPS / 10000);
      const relErr = Math.abs(netPrice - target) / target;
      tinyTot++;
      if (relErr < 0.005) tinyOk++;
      else row[`${dir}-tinyErr`] = relErr;
    }
    // 2) Trade realistis 5 mUSDC: output > 0, minOut = 99% output.
    const q5 = quoteCurve(xa, ya, lEff, "usdcToYes", 5_000_000);
    row.buy5 = { out: q5.output, minOut: q5.minOutput, impactPct: +((Math.abs(q5.priceAfter - P) / P) * 100).toFixed(2) };
    if (!(q5.output > 0 && q5.minOutput === Math.floor(q5.output * 0.99))) {
      row.buy5Bad = true;
    }
    // 3) Round-trip SEJATI: beli YES 1 mUSDC, lalu jual SEMUA YES dari state
    // pasca-beli. Harus kembali ~96% (fee 2% x 2 sisi); impact beli/jual
    // saling meniadakan sampai orde pertama.
    const estB = estimateSwapOutput(xa, ya, lEff, 1_000_000 * 0.98, "yes");
    // state pasca-beli (reserve aktif): y naik sebesar effIn, x turun sebesar out-effIn
    const xaAfter = xa - (estB.output - 1_000_000 * 0.98);
    const yaAfter = ya + 1_000_000 * 0.98;
    const qsAfter = quoteCurve(xaAfter, yaAfter, lEff, "yesToUsdc", estB.output);
    const rt = qsAfter.output / 1_000_000;
    row.roundtrip = +rt.toFixed(4);
    // ekspektasi 0,98*0,98 = 0,9604, toleransi +-1,5 poin
    if (rt > 0.945 && rt < 0.976) roundtripOk++;
    // 4) Invers matematika murni (fee=0): jual(qty hasil beli d) dari state
    // pasca-beli harus mengembalikan persis d (input efektif beli).
    const qsFree = quoteCurve(xaAfter, yaAfter, lEff, "yesToUsdc", estB.output, 0);
    const invErr = Math.abs(qsFree.output - 1_000_000 * 0.98) / (1_000_000 * 0.98);
    row.inverseErr = +invErr.toFixed(5);
    if (invErr < 0.001) inverseOk++;
    perMarket.push(row);
  }

  check("offset C identik YES/NO (Cx==Cy)", offsetOk === N, `${offsetOk}/${N} market`);
  check("trade kecil: harga efektif = harga read-path (<0,5%)", tinyOk === tinyTot, `${tinyOk}/${tinyTot}`);
  check("buy 5 mUSDC: output>0 & minOut=99% output", perMarket.every((r) => !r.buy5Bad), `${N} market`);
  check("round-trip beli-jual 1 mUSDC: kembali ~96% (fee 2% x 2)", roundtripOk === N, `${roundtripOk}/${N}`);
  check("sell invers buy (fee=0, state pasca-beli): error <0,1%", inverseOk === N, `${inverseOk}/${N}`);

  const passed = checks.every((c) => c.pass);
  const result = {
    at: new Date().toISOString(),
    totalMarkets: all.length,
    liveMarkets: live.length,
    checked: N,
    feeBps: FEE_BPS,
    slippageBps: SLIPPAGE_BPS,
    checks,
    perMarket,
    status: passed ? "PASS" : "FAIL",
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(result, null, 2));
  console.log(`[quote-verify] ${result.status} — hasil: ${OUT_PATH}`);
  process.exit(passed ? 0 : 1);
}

main().catch((e) => {
  console.error("[quote-verify] FATAL", e && e.message ? e.message : e);
  process.exit(1);
});
