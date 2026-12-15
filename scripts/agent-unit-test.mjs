// Oracle — unit test agen v1 (hari-3).
// Menguji implementasi ASLI lib/agent.ts (bukan reimplementasi):
//  - fixture sintetis dengan hasil yang dihitung tangan (deterministik),
//  - cross-check terhadap snapshot devnet asli (probe 1 Des 04:57 WIB):
//    hitung ulang jumlah sinyal dari data mentah, bandingkan dengan buildBrief.
// Usage: node --experimental-strip-types scripts/agent-unit-test.mjs
//   Exit 0 = semua check PASS, 1 = ada FAIL. Devnet data read-only lokal.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  buildBrief,
  buildRecentMovers,
  ABNORMAL_MIN_DELTA,
  EXTREME_HIGH,
  EXTREME_LOW,
  FRESH_MIN_DELTA,
  EXPIRY_MIN_DELTA,
  RECENT_MIN_ABS,
  RECENT_MIN_RATE_PER_HOUR,
} from "../lib/agent.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NOW = 1796076000; // epoch detik (tetap, deterministik)
const H = 3600;

let failures = 0;
function check(name, cond, detail) {
  console.log(`  [${cond ? "PASS" : "FAIL"}] ${name} — ${detail}`);
  if (!cond) failures++;
}
function eq(a, b) { return a === b; }

function mk(id, name, startTs, endTs, priceYes, initBps, resolved = false) {
  return {
    marketId: id, pda: "pda-" + id, name, startTs, endTs, priceYes,
    initialPriceBps: initBps, resolved, winningSide: 0,
    reserveYes: "0", reserveNo: "0",
  };
}

// ---------- 1. Fixture sintetis (hasil dihitung tangan) ----------
console.log("== fixture sintetis ==");
const live = [
  mk("m1", "A biasa naik", NOW - 100 * H, NOW + 240 * H, 0.75, 5000), // +25 abnormal
  mk("m2", "B jatuh", NOW - 100 * H, NOW + 240 * H, 0.05, 5000), // -45 abnormal+ekstrem
  mk("m3", "C melesat", NOW - 100 * H, NOW + 240 * H, 0.96, 3300), // +63 abnormal+ekstrem
  mk("m4", "D diam", NOW - 100 * H, NOW + 240 * H, 0.52, 5000), // +2 bukan apa-apa
  mk("m5", "E baru gerak", NOW - 2 * H, NOW + 240 * H, 0.58, 5000), // +8 fresh
  mk("m6", "F baru diam", NOW - 1 * H, NOW + 240 * H, 0.51, 5000), // +1 bukan fresh
  mk("m7", "G akhir jatuh", NOW - 100 * H, NOW + 2 * H, 0.2, 5000), // -30 abnormal+ekstrem? 20% bukan ekstrem; expiry ya
  mk("m8", "H akhir gerak dikit", NOW - 100 * H, NOW + 23 * H, 0.6, 5000), // +10 bukan expiry
  mk("m9", "I sudah resolved", NOW - 100 * H, NOW + 240 * H, 0.99, 5000, true), // excluded
  mk("m10", "J sudah lewat", NOW - 100 * H, NOW - 1 * H, 0.9, 5000), // excluded
];
const brief = buildBrief(live, { nowSecs: NOW });
check("liveCount=8 (resolved+lewat terbuang)", brief.liveCount === 8, `live=${brief.liveCount}`);
check("topMovers[0]=m3 (+63)", brief.topMovers[0]?.marketId === "m3", `top=${brief.topMovers[0]?.marketId}`);
check("abnormal=4 (m1,m2,m3,m7)", brief.stats.abnormalCount === 4 && brief.abnormal.length === 4, `n=${brief.stats.abnormalCount}`);
check("abnormal top=m3", brief.abnormal[0]?.marketId === "m3", `top=${brief.abnormal[0]?.marketId}`);
check("ekstrem=2 (m2 5%, m3 96%)", brief.stats.extremeCount === 2, `n=${brief.stats.extremeCount}`);
check("fresh=1 (m5)", brief.stats.freshCount === 1 && brief.freshMovers[0]?.marketId === "m5", `n=${brief.stats.freshCount}`);
check("expiry-convergence=1 (m7)", brief.stats.expiryCount === 1 && brief.expiryConvergence[0]?.marketId === "m7", `n=${brief.stats.expiryCount}`);
check("median |delta|=25 poin", Math.abs(brief.stats.medianAbsDelta - 0.25) < 1e-9, `median=${brief.stats.medianAbsDelta}`);
check("p90 |delta|=63 poin", Math.abs(brief.stats.p90AbsDelta - 0.63) < 1e-9, `p90=${brief.stats.p90AbsDelta}`);
check("naik=6 turun=2", brief.stats.upCount === 6 && brief.stats.downCount === 2, `naik=${brief.stats.upCount} turun=${brief.stats.downCount}`);
check("bergerak >=10 poin = 5", brief.stats.movedOver10Count === 5, `n=${brief.stats.movedOver10Count}`);
check("lines menyebut 8 pasar live", brief.lines[0].includes("8 pasar live"), brief.lines[0]);
check("tanpa snapshot: recentWindowMins null + ada baris 'Belum ada snapshot'",
  brief.recentWindowMins === null && brief.lines.some((l) => l.includes("Belum ada snapshot")), `window=${brief.recentWindowMins}`);

// ---------- 2. buildRecentMovers (sintetis) ----------
console.log("== buildRecentMovers sintetis ==");
const prev = {
  fetchedAt: NOW - 600,
  markets: [
    { marketId: "m1", name: "A", priceYes: 0.7, initialPriceBps: 5000, startTs: 0, endTs: 0 },
    { marketId: "m2", name: "B", priceYes: 0.1, initialPriceBps: 5000, startTs: 0, endTs: 0 },
    { marketId: "m3", name: "C", priceYes: 0.96, initialPriceBps: 3300, startTs: 0, endTs: 0 },
    { marketId: "m4", name: "D", priceYes: 0.52, initialPriceBps: 5000, startTs: 0, endTs: 0 },
    { marketId: "mX", name: "hilang", priceYes: 0.5, initialPriceBps: 5000, startTs: 0, endTs: 0 },
  ],
};
const curr = [
  mk("m1", "A", NOW - 100 * H, NOW + 240 * H, 0.75, 5000), // +5 poin / 10 mnt = +30/jam
  mk("m2", "B", NOW - 100 * H, NOW + 240 * H, 0.09, 5000), // -1 poin = -6/jam
  mk("m3", "C", NOW - 100 * H, NOW + 240 * H, 0.96, 3300), // 0
  mk("m4", "D", NOW - 100 * H, NOW + 240 * H, 0.525, 5000), // +0.5 poin tapi <1 absolut -> bukan
  mk("mY", "baru", NOW - 1 * H, NOW + 240 * H, 0.9, 5000), // tidak ada di prev -> bukan
];
const recent = buildRecentMovers(prev, curr, 600);
check("recent=2 (m1,m2)", recent.length === 2, `n=${recent.length}`);
check("recent[0]=m1 laju +30/jam", recent[0]?.marketId === "m1" && Math.abs(recent[0].ratePerHour - 30) < 1e-9, `id=${recent[0]?.marketId} rate=${recent[0]?.ratePerHour}`);
check("recent[1]=m2 laju -6/jam", recent[1]?.marketId === "m2" && Math.abs(recent[1].ratePerHour + 6) < 1e-9, `id=${recent[1]?.marketId} rate=${recent[1]?.ratePerHour}`);
check("recent windowMins=10", Math.abs(recent[0].windowMins - 10) < 1e-9, `w=${recent[0]?.windowMins}`);
const brief2 = buildBrief(curr, { nowSecs: NOW, previous: prev });
check("buildBrief+previous: recentWindowMins=10", Math.abs((brief2.recentWindowMins ?? -1) - 10) < 1e-9, `w=${brief2.recentWindowMins}`);
check("buildBrief+previous: 2 recent movers", brief2.recentMovers.length === 2, `n=${brief2.recentMovers.length}`);
check("threshold diekspor sesuai desain", ABNORMAL_MIN_DELTA === 0.2 && EXTREME_HIGH === 0.9 && EXTREME_LOW === 0.1 && FRESH_MIN_DELTA === 0.05 && EXPIRY_MIN_DELTA === 0.15 && RECENT_MIN_ABS === 0.01 && RECENT_MIN_RATE_PER_HOUR === 0.02, "konstanta OK");

// ---------- 3. Cross-check snapshot devnet asli ----------
console.log("== cross-check snapshot devnet asli (probe 1 Des 04:57 WIB) ==");
const snapPath = path.resolve(__dirname, "../../hidden_files/agent-snapshots/snapshot-1796075870.json");
const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));
const snapMarkets = snap.markets.map((m) => ({
  marketId: m.marketId, pda: "", name: m.name, startTs: m.startTs, endTs: m.endTs,
  priceYes: m.priceYes, initialPriceBps: m.initialPriceBps, resolved: false,
  winningSide: 0, reserveYes: "0", reserveNo: "0",
}));
const b3 = buildBrief(snapMarkets, { nowSecs: snap.fetchedAt });
// Hitung ulang independen dari data mentah (definisi yang sama, ditulis ulang).
const nowS = snap.fetchedAt;
const expAbnormal = snap.markets.filter((m) => Math.abs(m.delta) >= 0.2).length;
const expExtreme = snap.markets.filter((m) => m.priceYes >= 0.9 || m.priceYes <= 0.1).length;
const expFresh = snap.markets.filter((m) => nowS - m.startTs <= 24 * 3600 && Math.abs(m.delta) >= 0.05).length;
const expExpiry = snap.markets.filter((m) => m.endTs - nowS <= 24 * 3600 && Math.abs(m.delta) >= 0.15).length;
check("live=119 (sesuai probe)", b3.liveCount === 119, `live=${b3.liveCount}`);
check("abnormal=11 (sesuai probe)", b3.stats.abnormalCount === 11 && b3.stats.abnormalCount === expAbnormal, `n=${b3.stats.abnormalCount}`);
check("ekstrem=29 (sesuai probe)", b3.stats.extremeCount === 29 && b3.stats.extremeCount === expExtreme, `n=${b3.stats.extremeCount}`);
check("fresh cocok hitung-ulang", b3.stats.freshCount === expFresh, `lib=${b3.stats.freshCount} ulang=${expFresh}`);
check("expiry cocok hitung-ulang", b3.stats.expiryCount === expExpiry, `lib=${b3.stats.expiryCount} ulang=${expExpiry}`);
check("top abnormal = 9638676802948 (+63)", b3.abnormal[0]?.marketId === "9638676802948", `id=${b3.abnormal[0]?.marketId}`);
// Snapshot sama sebagai prev+curr -> tidak ada pergerakan (tidak ada false positive).
const b4 = buildBrief(snapMarkets, { nowSecs: snap.fetchedAt, previous: { fetchedAt: snap.fetchedAt - 600, markets: snap.markets } });
check("prev==curr: 0 recent movers", b4.recentMovers.length === 0, `n=${b4.recentMovers.length}`);

// ---------- 4. Regresi: jumlah "berakhir <24 jam" = total, bukan batas tampil ----------
// (Bug v0: baris ringkasan memakai expiringSoon.length SETELAH slice(0,5),
//  jadi menampilkan "5 pasar" padahal sebenarnya 20.)
console.log("== regresi jumlah expiringSoon ==");
const expiring7 = [1, 2, 3, 4, 5, 6, 7].map((i) =>
  mk(`e${i}`, `Expiring ${i}`, NOW - 100 * H, NOW + i * H, 0.5 + i * 0.01, 5000)
);
const b5 = buildBrief(expiring7, { nowSecs: NOW });
check("expiringSoonCount=7 (total)", b5.stats.expiringSoonCount === 7, `n=${b5.stats.expiringSoonCount}`);
check("expiringSoon tampil=5 (batas tampil)", b5.expiringSoon.length === 5, `n=${b5.expiringSoon.length}`);
check("baris ringkasan menyebut 7 pasar berakhir", b5.lines.some((l) => l.startsWith("7 pasar berakhir < 24 jam")), b5.lines.find((l) => l.includes("berakhir < 24 jam")) ?? "(tidak ada)");

console.log(failures === 0 ? "SEMUA CHECK PASS" : `${failures} CHECK FAIL`);
process.exit(failures === 0 ? 0 : 1);
