// Oracle — probe distribusi sinyal agen v1 (hari-3).
// Satu snapshot live devnet: distribusi |harga - harga awal|, hitung kandidat
// tiap sinyal, simpan snapshot untuk perbandingan dua-snapshot.
// Usage: node scripts/agent-probe.cjs [--save]
// Devnet only, read-only, tanpa signing, tanpa dana.
"use strict";

const fs = require("fs");
const path = require("path");
const { Connection, PublicKey } = require("@solana/web3.js");
const { PmAmmClient, priceFromReserves, i80f48ToNumber } = require("@pm-amm/sdk");

const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PM_AMM_PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
const USDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_MUSDC_MINT || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);
const SNAP_DIR = path.resolve(__dirname, "../../hidden_files/agent-snapshots");

function price(a, nowSecs) {
  const remaining = Math.max(Number(a.endTs) - nowSecs, 0);
  const x = i80f48ToNumber(a.reserveYes);
  const y = i80f48ToNumber(a.reserveNo);
  const lZero = i80f48ToNumber(a.lZero);
  const lEff = lZero * Math.sqrt(remaining);
  if (!isFinite(lEff) || lEff <= 0) return Number(a.initialPriceBps) / 10000;
  return Math.min(0.9999, Math.max(0.0001, priceFromReserves(x, y, lEff)));
}

function quantile(sorted, q) {
  if (sorted.length === 0) return NaN;
  const i = Math.min(sorted.length - 1, Math.floor(q * sorted.length));
  return sorted[i];
}

async function main() {
  const connection = new Connection(RPC_URL, "confirmed");
  const client = PmAmmClient.readOnly(connection, PROGRAM_ID, USDC_MINT);
  const all = await client.fetchAllMarkets(443);
  const nowSecs = Math.floor(Date.now() / 1000);
  const live = all
    .filter((m) => !m.account.resolved && Number(m.account.endTs) > nowSecs)
    .map((m) => {
      const a = m.account;
      const p = price(a, nowSecs);
      const init = Number(a.initialPriceBps) / 10000;
      return {
        marketId: a.marketId.toString(),
        name: Buffer.from(a.name).toString("utf8").replace(/\0+$/g, ""),
        startTs: Number(a.startTs),
        endTs: Number(a.endTs),
        priceYes: p,
        initialPriceBps: a.initialPriceBps,
        delta: p - init,
        absDelta: Math.abs(p - init),
        ageH: (nowSecs - Number(a.startTs)) / 3600,
        remainH: (Number(a.endTs) - nowSecs) / 3600,
      };
    });

  console.log(`total=${all.length} live=${live.length} now=${new Date(nowSecs * 1000).toISOString()}`);

  const abs = live.map((m) => m.absDelta).sort((x, y) => x - y);
  const sum = abs.reduce((s, v) => s + v, 0);
  console.log("== distribusi |delta| (poin desimal; x100 = poin persen) ==");
  console.log(`  mean=${(sum / abs.length).toFixed(4)} median=${quantile(abs, 0.5).toFixed(4)} ` +
    `p75=${quantile(abs, 0.75).toFixed(4)} p90=${quantile(abs, 0.9).toFixed(4)} ` +
    `p95=${quantile(abs, 0.95).toFixed(4)} p99=${quantile(abs, 0.99).toFixed(4)} max=${abs[abs.length - 1].toFixed(4)}`);
  for (const t of [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4]) {
    console.log(`  |delta| >= ${(t * 100).toFixed(0)} poin: ${live.filter((m) => m.absDelta >= t).length} market`);
  }
  const up = live.filter((m) => m.delta > 0).length;
  console.log(`  arah: naik=${up} turun=${live.length - up}`);

  console.log("== kandidat sinyal ==");
  const extreme = live.filter((m) => m.priceYes >= 0.9 || m.priceYes <= 0.1);
  console.log(`  konsensus ekstrem (P>=90% atau <=10%): ${extreme.length}`);
  for (const win of [6, 24]) {
    const fresh = live.filter((m) => m.ageH <= win);
    console.log(`  baru <${win} jam: ${fresh.length} market, di antaranya |delta|>=10 poin: ${fresh.filter((m) => m.absDelta >= 0.1).length}, >=20 poin: ${fresh.filter((m) => m.absDelta >= 0.2).length}`);
  }
  const exp = live.filter((m) => m.remainH <= 24);
  console.log(`  berakhir <24 jam: ${exp.length} market, |delta|>=15 poin: ${exp.filter((m) => m.absDelta >= 0.15).length}, >=25 poin: ${exp.filter((m) => m.absDelta >= 0.25).length}`);
  console.log("  top 10 |delta|:");
  [...live].sort((a, b) => b.absDelta - a.absDelta).slice(0, 10).forEach((m) => {
    console.log(`    ${m.marketId} "${m.name}" ${(m.priceYes * 100).toFixed(1)}% init ${(m.initialPriceBps / 100).toFixed(0)}% d=${(m.delta * 100).toFixed(1)} umur ${m.ageH.toFixed(1)}j sisa ${m.remainH.toFixed(1)}j`);
  });

  if (process.argv.includes("--save")) {
    fs.mkdirSync(SNAP_DIR, { recursive: true });
    const snap = { fetchedAt: nowSecs, fetchedAtIso: new Date(nowSecs * 1000).toISOString(), markets: live };
    const p = path.join(SNAP_DIR, `snapshot-${nowSecs}.json`);
    fs.writeFileSync(p, JSON.stringify(snap, null, 1));
    console.log(`snapshot disimpan: ${p}`);
  }
}

main().catch((e) => { console.error("PROBE GAGAL:", e); process.exit(1); });
