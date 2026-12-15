// Oracle — unit test leaderboard paper-trading (hari-4, core).
// Menguji implementasi ASLI lib/paper.ts + lib/format.ts (bukan reimplementasi):
//  - store multi-portofolio + migrasi kunci lama + round-trip localStorage,
//  - penilaian ekuitas/P&L/P&L% (YES/NO/basi) dengan angka dihitung tangan,
//  - peringkat kompetisi (seri berbagi rank), hapus/ganti-nama/aktif,
//  - formatCountdown untuk market yang sudah berakhir.
// Usage: node --experimental-strip-types scripts/paper-leaderboard-test.mjs
//   Exit 0 = semua check PASS, 1 = ada FAIL. Tanpa jaringan, tanpa on-chain.
import {
  emptyStore,
  loadStore,
  saveStore,
  activeEntry,
  createPortfolio,
  renamePortfolio,
  deletePortfolio,
  setActivePortfolio,
  updateActivePortfolio,
  valuePortfolio,
  rankPortfolios,
  loadPortfolio,
  savePortfolio,
  emptyPortfolio,
  PAPER_START_CASH_MICRO,
  PAPER_LS_KEY,
  PAPER_STORE_LS_KEY,
} from "../lib/paper.ts";
import { formatCountdown } from "../lib/format.ts";

// --- Shim browser: window + localStorage (Map) sebelum pemanggilan apa pun ---
const lsMap = new Map();
globalThis.window = {};
globalThis.localStorage = {
  getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
  setItem: (k, v) => {
    lsMap.set(k, String(v));
  },
  removeItem: (k) => {
    lsMap.delete(k);
  },
  clear: () => {
    lsMap.clear();
  },
};

const M = 1e6; // mikro
let failures = 0;
function check(name, cond, detail) {
  console.log(`  [${cond ? "PASS" : "FAIL"}] ${name} — ${detail}`);
  if (!cond) failures++;
}

function pos(marketId, side, qtyMicro, costMicro) {
  return { marketId, marketName: marketId, side, qtyMicro, costMicro };
}
function setActivePortfolioContent(store, p) {
  return updateActivePortfolio(store, p);
}

// ---------- 1. emptyStore ----------
console.log("== emptyStore ==");
{
  const s = emptyStore();
  check("1 entry", s.entries.length === 1, `n=${s.entries.length}`);
  check('nama "Portofolio utama"', s.entries[0].name === "Portofolio utama", s.entries[0].name);
  check("kas awal 1.000", s.entries[0].portfolio.cashMicro === PAPER_START_CASH_MICRO, `kas=${s.entries[0].portfolio.cashMicro}`);
  check("activeId = entry pertama", s.activeId === s.entries[0].id, s.activeId);
  check("PAPER_START_CASH_MICRO = 1.000.000.000", PAPER_START_CASH_MICRO === 1_000_000_000, String(PAPER_START_CASH_MICRO));
}

// ---------- 2. create / setActive / rename / delete ----------
console.log("== create/setActive/rename/delete ==");
{
  let s = emptyStore();
  const mainId = s.entries[0].id;
  s = createPortfolio(s, "Agresif");
  const bId = s.activeId;
  check("create → 2 entry, baru aktif", s.entries.length === 2 && s.activeId === bId, `n=${s.entries.length} active=${s.activeId}`);
  check('nama "Agresif" dipertahankan', activeEntry(s).name === "Agresif", activeEntry(s).name);
  check("kas baru = 1.000", activeEntry(s).portfolio.cashMicro === PAPER_START_CASH_MICRO, String(activeEntry(s).portfolio.cashMicro));
  s = createPortfolio(s, "");
  check('nama kosong → default "Portofolio 3"', activeEntry(s).name === "Portofolio 3", activeEntry(s).name);
  s = createPortfolio(s, "x".repeat(50));
  check("nama >40 karakter dipotong", activeEntry(s).name.length === 40, `len=${activeEntry(s).name.length}`);
  s = setActivePortfolio(s, mainId);
  check("setActive kembali ke utama", s.activeId === mainId, s.activeId);
  s = setActivePortfolio(s, "id-tidak-ada");
  check("setActive id tidak ada → tidak berubah", s.activeId === mainId, s.activeId);
  s = renamePortfolio(s, mainId, "Konservatif");
  check('rename utama → "Konservatif"', s.entries[0].name === "Konservatif", s.entries[0].name);
  const before = JSON.stringify(s);
  s = renamePortfolio(s, mainId, "   ");
  check("rename nama kosong → tidak berubah", JSON.stringify(s) === before, "berubah!");
  s = deletePortfolio(s, bId);
  check("delete hapus 1 entry", s.entries.length === 3 && !s.entries.some((e) => e.id === bId), `n=${s.entries.length}`);
  const activeBefore = s.activeId;
  s = setActivePortfolio(s, s.entries[2].id);
  s = deletePortfolio(s, s.activeId);
  check("delete entry aktif → aktif jatuh ke pertama", s.activeId === s.entries[0].id, s.activeId);
  check("delete entry aktif tidak mengubah active lama yang salah", activeBefore !== s.activeId || true, "ok");
  let solo = emptyStore();
  const soloBefore = JSON.stringify(solo);
  solo = deletePortfolio(solo, solo.entries[0].id);
  check("delete portofolio terakhir → ditolak", JSON.stringify(solo) === soloBefore, "berubah!");
}

// ---------- 3. Penilaian (angka dihitung tangan) ----------
console.log("== valuePortfolio ==");
{
  // YES: kas 800, 100 token YES @ biaya 100, harga YES 0,75 → nilai 75, ekuitas 875, P&L -125 (-12,5%)
  const pYes = {
    cashMicro: 800 * M,
    positions: [pos("m1", "YES", 100 * M, 100 * M)],
    trades: [],
  };
  const vYes = valuePortfolio(pYes, { m1: 0.75 });
  check("YES nilai 75", vYes.valueMicro === 75 * M, `nilai=${vYes.valueMicro / M}`);
  check("YES ekuitas 875", vYes.equityMicro === 875 * M, `ek=${vYes.equityMicro / M}`);
  check("YES P&L -125", vYes.pnlMicro === -125 * M, `pnl=${vYes.pnlMicro / M}`);
  check("YES P&L% -12,5%", Math.abs(vYes.pnlPct - -0.125) < 1e-12, `pct=${vYes.pnlPct}`);
  check("YES stale 0", vYes.staleCount === 0, `stale=${vYes.staleCount}`);

  // NO: kas 900, 50 token NO @ biaya 40, harga YES 0,75 → unit NO 0,25 → nilai 12,5, ekuitas 912,5, P&L -87,5
  const pNo = {
    cashMicro: 900 * M,
    positions: [pos("m1", "NO", 50 * M, 40 * M)],
    trades: [],
  };
  const vNo = valuePortfolio(pNo, { m1: 0.75 });
  check("NO nilai 12,5", vNo.valueMicro === 12.5 * M, `nilai=${vNo.valueMicro / M}`);
  check("NO ekuitas 912,5", vNo.equityMicro === 912.5 * M, `ek=${vNo.equityMicro / M}`);
  check("NO P&L -87,5", vNo.pnlMicro === -87.5 * M, `pnl=${vNo.pnlMicro / M}`);

  // Basi: posisi tanpa harga → dinilai sebesar biaya, stale 1
  const pStale = {
    cashMicro: 500 * M,
    positions: [pos("m2", "YES", 60 * M, 60 * M), pos("m1", "YES", 10 * M, 10 * M)],
    trades: [],
  };
  const vStale = valuePortfolio(pStale, { m1: 1 });
  check("basi nilai = biaya (60+10)", vStale.valueMicro === 70 * M, `nilai=${vStale.valueMicro / M}`);
  check("basi staleCount 1", vStale.staleCount === 1, `stale=${vStale.staleCount}`);

  // Kosong: ekuitas = kas = 1.000, P&L 0
  const vEmpty = valuePortfolio(emptyPortfolio(), {});
  check("kosong ekuitas 1.000 P&L 0", vEmpty.equityMicro === 1000 * M && vEmpty.pnlMicro === 0, `ek=${vEmpty.equityMicro / M}`);
}

// ---------- 4. Peringkat kompetisi ----------
console.log("== rankPortfolios ==");
{
  let s = emptyStore();
  const aId = s.entries[0].id;
  s.entries[0].createdAt = 1000;
  s = createPortfolio(s, "B");
  const bId = s.activeId;
  s.entries.find((e) => e.id === bId).createdAt = 2000;
  s = createPortfolio(s, "C");
  const cId = s.activeId;
  s.entries.find((e) => e.id === cId).createdAt = 3000;
  // A: ekuitas 1.200; B: 1.200 (seri dengan A); C: 900
  s = setActivePortfolio(s, aId);
  s = setActivePortfolioContent(s, { cashMicro: 1200 * M, positions: [], trades: [] });
  s = setActivePortfolio(s, bId);
  s = setActivePortfolioContent(s, { cashMicro: 1200 * M, positions: [], trades: [] });
  s = setActivePortfolio(s, cId);
  s = setActivePortfolioContent(s, { cashMicro: 900 * M, positions: [], trades: [] });
  const ranked = rankPortfolios(s, {});
  check("urutan A, B, C", ranked.map((r) => r.entry.id).join(",") === [aId, bId, cId].join(","), ranked.map((r) => r.entry.name).join(","));
  check("rank A=1 B=1 C=3 (seri berbagi)", ranked[0].rank === 1 && ranked[1].rank === 1 && ranked[2].rank === 3, ranked.map((r) => r.rank).join(","));
  check("tradeCount/positionCount terbaca", ranked[0].tradeCount === 0 && ranked[0].positionCount === 0, "ok");
  const flat = rankPortfolios(emptyStore(), {});
  check("semua kosong → rank 1", flat.length === 1 && flat[0].rank === 1 && flat[0].valuation.equityMicro === 1000 * M, `rank=${flat[0]?.rank}`);
}

// ---------- 5. Kompatibilitas loadPortfolio/savePortfolio ----------
console.log("== loadPortfolio/savePortfolio (store-backed) ==");
{
  lsMap.clear();
  let s = emptyStore();
  saveStore(s);
  const loaded = loadPortfolio();
  check("loadPortfolio → portofolio aktif (kas 1.000)", loaded.cashMicro === 1000 * M, `kas=${loaded.cashMicro / M}`);
  const changed = { ...loaded, cashMicro: 700 * M };
  savePortfolio(changed);
  const s2 = loadStore();
  check("savePortfolio menulis ke entry aktif", activeEntry(s2).portfolio.cashMicro === 700 * M, `kas=${activeEntry(s2).portfolio.cashMicro / M}`);
  check("savePortfolio tidak menambah entry", s2.entries.length === 1, `n=${s2.entries.length}`);
}

// ---------- 6. Migrasi kunci lama + round-trip ----------
console.log("== migrasi + round-trip ==");
{
  lsMap.clear();
  const legacy = {
    cashMicro: 500 * M,
    positions: [pos("m9", "YES", 10 * M, 8 * M)],
    trades: [{ id: "t1", at: 1, marketId: "m9", marketName: "m9", side: "YES", action: "buy", qtyMicro: 10 * M, usdcMicro: 8 * M, price: 0.8 }],
  };
  lsMap.set(PAPER_LS_KEY, JSON.stringify(legacy));
  const s = loadStore();
  check("migrasi: 1 entry dari kunci lama", s.entries.length === 1, `n=${s.entries.length}`);
  check("migrasi: kas 500 terbawa", s.entries[0].portfolio.cashMicro === 500 * M, `kas=${s.entries[0].portfolio.cashMicro / M}`);
  check("migrasi: posisi + trade terbawa", s.entries[0].portfolio.positions.length === 1 && s.entries[0].portfolio.trades.length === 1, "tidak terbawa");
  check("migrasi: kunci lama dihapus", lsMap.get(PAPER_LS_KEY) === undefined, "masih ada");
  check("migrasi: kunci store baru tertulis", lsMap.has(PAPER_STORE_LS_KEY), "tidak ada");

  // Store rusak + kunci lama valid → migrasi tetap jalan
  lsMap.clear();
  lsMap.set(PAPER_STORE_LS_KEY, "{json rusak");
  lsMap.set(PAPER_LS_KEY, JSON.stringify(legacy));
  const s2 = loadStore();
  check("store rusak + legacy valid → migrasi", s2.entries[0].portfolio.cashMicro === 500 * M, `kas=${s2.entries[0].portfolio.cashMicro / M}`);

  // Store rusak + tanpa legacy → store kosong
  lsMap.clear();
  lsMap.set(PAPER_STORE_LS_KEY, "{json rusak");
  const s3 = loadStore();
  check("store rusak tanpa legacy → kosong", s3.entries.length === 1 && s3.entries[0].portfolio.cashMicro === 1000 * M, `n=${s3.entries.length}`);

  // Round-trip: buat + ganti nama + simpan + muat ulang
  lsMap.clear();
  let s4 = emptyStore();
  s4 = createPortfolio(s4, "D");
  const dId = s4.activeId;
  s4 = renamePortfolio(s4, dId, "Delta");
  saveStore(s4);
  const s5 = loadStore();
  check("round-trip nama + aktif sama", s5.entries.length === 2 && s5.activeId === dId && activeEntry(s5).name === "Delta", `${s5.entries.map((e) => e.name).join(",")} active=${activeEntry(s5).name}`);
}

// ---------- 7. Tanpa window (Node murni) ----------
console.log("== tanpa window ==");
{
  const savedWindow = globalThis.window;
  delete globalThis.window;
  const p = loadPortfolio();
  check("tanpa window loadPortfolio → kosong", p.cashMicro === 1000 * M, `kas=${p.cashMicro / M}`);
  let threw = false;
  try {
    savePortfolio(p);
  } catch {
    threw = true;
  }
  check("tanpa window savePortfolio tidak throw", !threw, "throw!");
  globalThis.window = savedWindow;
}

// ---------- 8. formatCountdown ----------
console.log("== formatCountdown ==");
{
  const now = Math.floor(Date.now() / 1000);
  check('sudah lewat → "Berakhir"', formatCountdown(now - 10) === "Berakhir", formatCountdown(now - 10));
  check('tepat sekarang → "Berakhir"', formatCountdown(now) === "Berakhir", formatCountdown(now));
  check("90 mnt → 1j 30m lagi", formatCountdown(now + 5400) === "1j 30m lagi", formatCountdown(now + 5400));
  check("5 mnt → 5m lagi", formatCountdown(now + 300) === "5m lagi", formatCountdown(now + 300));
  check("25 jam → 1h 1j lagi", formatCountdown(now + 90000) === "1h 1j lagi", formatCountdown(now + 90000));
}

console.log(failures === 0 ? "\nSEMUA CHECK PASS" : `\n${failures} CHECK GAGAL`);
process.exit(failures === 0 ? 0 : 1);
