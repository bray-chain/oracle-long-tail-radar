// Oracle — paper trading (simulasi lokal, localStorage).
// TIDAK ada transaksi on-chain: buy/sell dieksekusi pada harga quote devnet
// live (lib/quote.ts), posisi + P&L dihitung dari harga read-path saat ini.
// Uang paper BUKAN mUSDC asli dan tidak bisa diuangkan — murni latihan/demo.
import type { Quote } from "./quote";

export const PAPER_LS_KEY = "oracle-paper-v1";
export const PAPER_START_CASH_MICRO = 1_000_000_000; // 1000 paper mUSDC

export interface PaperPosition {
  marketId: string;
  marketName: string;
  side: "YES" | "NO" | "LONG";
  /** Token YES/NO yang dipegang, satuan mikro (6 desimal). */
  qtyMicro: number;
  /** Total mUSDC mikro yang sudah dibayar untuk posisi ini. */
  costMicro: number;
  /**
   * Jenis posisi. Tidak ada = "market" (pasar pm-AMM lama).
   * "token" = posisi LONG token long-tail dari radar CoinGecko:
   * marketId = `radar:<mint address>`, qtyMicro = jumlah token x 1e6,
   * costMicro = mUSDC mikro yang dibayar, harga = USD per token.
   */
  kind?: "market" | "token";
  /** Alamat mint token (hanya untuk kind "token"). */
  tokenAddress?: string;
}

export interface PaperTrade {
  id: string;
  at: number; // epoch ms
  marketId: string;
  marketName: string;
  side: "YES" | "NO" | "LONG";
  action: "buy" | "sell";
  qtyMicro: number;
  /** mUSDC mikro dibayar (buy) / diterima (sell). */
  usdcMicro: number;
  /** Harga efektif per token saat eksekusi. */
  price: number;
  /** "token" untuk trade token radar; tidak ada = trade pasar lama. */
  kind?: "market" | "token";
}

export interface PaperPortfolio {
  cashMicro: number;
  positions: PaperPosition[];
  trades: PaperTrade[];
}

export function emptyPortfolio(): PaperPortfolio {
  return { cashMicro: PAPER_START_CASH_MICRO, positions: [], trades: [] };
}

// ---------------------------------------------------------------------------
// Multi-portofolio (leaderboard paper-trading).
// Semua portofolio tersimpan di localStorage browser ini saja — simulasi
// lokal, bukan trader sungguhan, bukan uang asli. Setiap portofolio mulai
// dari kas 1.000 paper mUSDC; peringkat dihitung dari ekuitas
// (kas + nilai posisi pada harga devnet live saat ini).
// ---------------------------------------------------------------------------

export const PAPER_STORE_LS_KEY = "oracle-paper-store-v1";

export interface PaperPortfolioEntry {
  id: string;
  name: string;
  /** epoch ms saat portofolio dibuat (penentu urutan seri). */
  createdAt: number;
  portfolio: PaperPortfolio;
}

export interface PaperStore {
  activeId: string;
  entries: PaperPortfolioEntry[];
}

function newEntryId(): string {
  return `p-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function isPortfolio(p: unknown): p is PaperPortfolio {
  if (!p || typeof p !== "object") return false;
  const q = p as PaperPortfolio;
  return (
    isFinite(q.cashMicro) && Array.isArray(q.positions) && Array.isArray(q.trades)
  );
}

function isStore(s: unknown): s is PaperStore {
  if (!s || typeof s !== "object") return false;
  const q = s as PaperStore;
  if (typeof q.activeId !== "string" || !Array.isArray(q.entries) || q.entries.length === 0) {
    return false;
  }
  return q.entries.every(
    (e) =>
      e &&
      typeof e.id === "string" &&
      typeof e.name === "string" &&
      isFinite(e.createdAt) &&
      isPortfolio(e.portfolio)
  );
}

export function emptyStore(): PaperStore {
  const entry: PaperPortfolioEntry = {
    id: "main",
    name: "Portofolio utama",
    createdAt: Date.now(),
    portfolio: emptyPortfolio(),
  };
  return { activeId: entry.id, entries: [entry] };
}

/**
 * Muat store. Urutan: (1) kunci store baru bila valid; (2) migrasi dari
 * kunci portofolio tunggal lama (`oracle-paper-v1`) bila ada — portofolio
 * lama jadi "Portofolio utama" dan kunci lama dihapus; (3) store kosong.
 * Tidak pernah throw.
 */
export function loadStore(): PaperStore {
  if (typeof window === "undefined") return emptyStore();
  try {
    const raw = localStorage.getItem(PAPER_STORE_LS_KEY);
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isStore(parsed)) {
          // activeId harus menunjuk ke entry yang ada; kalau tidak, pakai pertama.
          if (!parsed.entries.some((e) => e.id === parsed.activeId)) {
            parsed.activeId = parsed.entries[0].id;
          }
          return parsed;
        }
      } catch {
        // kunci store rusak — jangan batalkan seluruh muat; lanjut ke migrasi kunci lama
      }
    }
    // Migrasi kunci lama (hari-2): satu portofolio tanpa nama.
    const legacy = localStorage.getItem(PAPER_LS_KEY);
    if (legacy) {
      const p: unknown = JSON.parse(legacy);
      if (isPortfolio(p)) {
        const store: PaperStore = {
          activeId: "main",
          entries: [
            {
              id: "main",
              name: "Portofolio utama",
              createdAt: Date.now(),
              portfolio: p,
            },
          ],
        };
        try {
          localStorage.setItem(PAPER_STORE_LS_KEY, JSON.stringify(store));
          localStorage.removeItem(PAPER_LS_KEY);
        } catch {
          // penyimpanan gagal — kembalikan store hasil migrasi di memori saja
        }
        return store;
      }
    }
  } catch {
    // JSON rusak / localStorage tidak tersedia — jatuh ke store kosong
  }
  return emptyStore();
}

export function saveStore(s: PaperStore): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PAPER_STORE_LS_KEY, JSON.stringify(s));
  } catch {
    // kuota penuh / mode privat — portofolio tetap di memori sesi ini saja
  }
}

export function activeEntry(s: PaperStore): PaperPortfolioEntry {
  return s.entries.find((e) => e.id === s.activeId) ?? s.entries[0];
}

/** Buat portofolio baru (kas awal 1.000) dan jadikan aktif. Nama kosong → default. */
export function createPortfolio(s: PaperStore, name: string): PaperStore {
  const clean = name.trim().slice(0, 40);
  const entry: PaperPortfolioEntry = {
    id: newEntryId(),
    name: clean || `Portofolio ${s.entries.length + 1}`,
    createdAt: Date.now(),
    portfolio: emptyPortfolio(),
  };
  return { activeId: entry.id, entries: [...s.entries, entry] };
}

export function renamePortfolio(s: PaperStore, id: string, name: string): PaperStore {
  const clean = name.trim().slice(0, 40);
  if (!clean) return s;
  return {
    ...s,
    entries: s.entries.map((e) => (e.id === id ? { ...e, name: clean } : e)),
  };
}

/** Hapus portofolio. Portofolio terakhir tidak bisa dihapus (kembalikan store apa adanya). */
export function deletePortfolio(s: PaperStore, id: string): PaperStore {
  if (s.entries.length <= 1) return s;
  const entries = s.entries.filter((e) => e.id !== id);
  if (entries.length === s.entries.length) return s; // id tidak ada
  return {
    activeId: s.activeId === id ? entries[0].id : s.activeId,
    entries,
  };
}

export function setActivePortfolio(s: PaperStore, id: string): PaperStore {
  if (!s.entries.some((e) => e.id === id)) return s;
  return { ...s, activeId: id };
}

/** Ganti isi portofolio aktif (dipakai loadPortfolio/savePortfolio + eksekusi trade). */
export function updateActivePortfolio(s: PaperStore, p: PaperPortfolio): PaperStore {
  return {
    ...s,
    entries: s.entries.map((e) =>
      e.id === s.activeId ? { ...e, portfolio: p } : e
    ),
  };
}

// --- Penilaian (fungsi murni, bisa diuji tanpa browser) ---

export interface PortfolioValuation {
  /** Nilai posisi (mikro mUSDC) pada harga yang tersedia. */
  valueMicro: number;
  /** Ekuitas = kas + nilai posisi. */
  equityMicro: number;
  /** P&L total (realisasi + belum) vs kas awal 1.000. */
  pnlMicro: number;
  /** P&L / kas awal. */
  pnlPct: number;
  /** Jumlah posisi yang harganya tidak termuat (dinilai pakai biaya). */
  staleCount: number;
}

/**
 * Nilai satu portofolio pada harga YES read-path per market.
 * Posisi yang harganya tidak ada di `prices` dinilai sebesar biayanya
 * (P&L 0 untuk posisi itu) dan dihitung sebagai stale — jangan pernah
 * mengarang harga.
 */
export function valuePortfolio(
  p: PaperPortfolio,
  prices: Record<string, number>
): PortfolioValuation {
  let valueMicro = 0;
  let staleCount = 0;
  for (const pos of p.positions) {
    const price = prices[pos.marketId];
    if (price === undefined || !isFinite(price)) {
      valueMicro += pos.costMicro;
      staleCount += 1;
    } else {
      valueMicro += positionValue(pos, price);
    }
  }
  const equityMicro = p.cashMicro + valueMicro;
  const pnlMicro = equityMicro - PAPER_START_CASH_MICRO;
  return {
    valueMicro,
    equityMicro,
    pnlMicro,
    pnlPct: pnlMicro / PAPER_START_CASH_MICRO,
    staleCount,
  };
}

export interface RankedPortfolio {
  entry: PaperPortfolioEntry;
  rank: number; // peringkat kompetisi: seri berbagi rank yang sama
  valuation: PortfolioValuation;
  positionCount: number;
  tradeCount: number;
}

/**
 * Peringkat semua portofolio: ekuitas tertinggi dulu; seri ekuitas →
 * P&L tertinggi dulu; masih seri → yang dibuat lebih dulu di atas.
 * Rank kompetisi: entri dengan ekuitas sama berbagi rank (1, 2, 2, 4).
 */
export function rankPortfolios(
  s: PaperStore,
  prices: Record<string, number>
): RankedPortfolio[] {
  const rows: RankedPortfolio[] = s.entries.map((entry) => ({
    entry,
    rank: 0,
    valuation: valuePortfolio(entry.portfolio, prices),
    positionCount: entry.portfolio.positions.length,
    tradeCount: entry.portfolio.trades.length,
  }));
  rows.sort((a, b) => {
    if (b.valuation.equityMicro !== a.valuation.equityMicro) {
      return b.valuation.equityMicro - a.valuation.equityMicro;
    }
    if (b.valuation.pnlMicro !== a.valuation.pnlMicro) {
      return b.valuation.pnlMicro - a.valuation.pnlMicro;
    }
    return a.entry.createdAt - b.entry.createdAt;
  });
  let rank = 0;
  let prevEquity: number | null = null;
  rows.forEach((row, i) => {
    if (prevEquity === null || row.valuation.equityMicro !== prevEquity) {
      rank = i + 1;
      prevEquity = row.valuation.equityMicro;
    }
    row.rank = rank;
  });
  return rows;
}

export function loadPortfolio(): PaperPortfolio {
  if (typeof window === "undefined") return emptyPortfolio();
  return activeEntry(loadStore()).portfolio;
}

export function savePortfolio(p: PaperPortfolio): void {
  if (typeof window === "undefined") return;
  saveStore(updateActivePortfolio(loadStore(), p));
}

function posKey(marketId: string, side: "YES" | "NO" | "LONG"): string {
  return `${marketId}:${side}`;
}

export function findPosition(
  p: PaperPortfolio,
  marketId: string,
  side: "YES" | "NO" | "LONG"
): PaperPosition | undefined {
  return p.positions.find((x) => posKey(x.marketId, x.side) === posKey(marketId, side));
}

/** ID pasar untuk posisi token radar: `radar:<mint address>`. */
export function radarMarketId(tokenAddress: string): string {
  return `radar:${tokenAddress}`;
}

/** Harga rata-rata per token posisi (mUSDC per 1 token penuh). */
export function avgCost(pos: PaperPosition): number {
  if (pos.qtyMicro <= 0) return 0;
  return pos.costMicro / pos.qtyMicro;
}

/**
 * Nilai posisi saat ini (mikro mUSDC).
 * Pasar pm-AMM: `price` = harga YES [0,1] (sisi NO = 1 - harga).
 * Token radar: `price` = USD per token; qtyMicro = token x 1e6, jadi nilai
 * = qtyMicro x harga (1 mUSDC paper ~ 1 USD).
 */
export function positionValue(pos: PaperPosition, price: number): number {
  if (pos.kind === "token") return pos.qtyMicro * price;
  const unitPrice = pos.side === "YES" ? price : 1 - price;
  return pos.qtyMicro * unitPrice;
}

/** P&L posisi (mikro mUSDC): nilai sekarang - biaya. */
export function positionPnl(pos: PaperPosition, priceYes: number): number {
  return positionValue(pos, priceYes) - pos.costMicro;
}

/**
 * Eksekusi paper BUY dari sebuah quote buy (usdcToYes/usdcToNo).
 * Quote.outputMicro = token diterima; quote.amountInMicro = mUSDC dibayar.
 * Mengembalikan portfolio baru (atau { error } bila kas kurang).
 */
export function executePaperBuy(
  p: PaperPortfolio,
  marketId: string,
  marketName: string,
  side: "YES" | "NO",
  quote: Quote
): PaperPortfolio | { error: string } {
  if (!quote.quotable) return { error: quote.reason ?? "quote tidak tersedia" };
  if (quote.amountInMicro > p.cashMicro) {
    return { error: `Kas paper kurang (butuh ${(quote.amountInMicro / 1e6).toFixed(2)}, ada ${(p.cashMicro / 1e6).toFixed(2)}).` };
  }
  const next: PaperPortfolio = {
    cashMicro: p.cashMicro - quote.amountInMicro,
    positions: p.positions.map((x) => ({ ...x })),
    trades: p.trades.slice(),
  };
  const existing = findPosition(next, marketId, side);
  if (existing) {
    existing.qtyMicro += quote.outputMicro;
    existing.costMicro += quote.amountInMicro;
  } else {
    next.positions.push({
      marketId,
      marketName,
      side,
      qtyMicro: quote.outputMicro,
      costMicro: quote.amountInMicro,
    });
  }
  next.trades.unshift({
    id: `${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    at: Date.now(),
    marketId,
    marketName,
    side,
    action: "buy",
    qtyMicro: quote.outputMicro,
    usdcMicro: quote.amountInMicro,
    price: quote.effectivePrice,
  });
  return next;
}

/**
 * Eksekusi paper SELL dari sebuah quote sell (yesToUsdc/noToUsdc).
 * amountIn quote = token yang dijual; output = mUSDC diterima.
 */
export function executePaperSell(
  p: PaperPortfolio,
  marketId: string,
  side: "YES" | "NO",
  qtyMicro: number,
  quote: Quote
): PaperPortfolio | { error: string } {
  if (!quote.quotable) return { error: quote.reason ?? "quote tidak tersedia" };
  const pos = findPosition(p, marketId, side);
  if (!pos || pos.qtyMicro < qtyMicro) {
    return { error: `Posisi ${side} kurang (minta ${(qtyMicro / 1e6).toFixed(2)}, ada ${pos ? (pos.qtyMicro / 1e6).toFixed(2) : "0"}).` };
  }
  const next: PaperPortfolio = {
    cashMicro: p.cashMicro + quote.outputMicro,
    positions: p.positions.map((x) => ({ ...x })),
    trades: p.trades.slice(),
  };
  const target = findPosition(next, marketId, side);
  if (!target) return { error: "posisi hilang" };
  const costRemoved = avgCost(target) * qtyMicro;
  target.qtyMicro -= qtyMicro;
  target.costMicro -= costRemoved;
  if (target.qtyMicro <= 0) {
    next.positions = next.positions.filter((x) => x !== target);
  }
  next.trades.unshift({
    id: `${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    at: Date.now(),
    marketId,
    marketName: pos.marketName,
    side,
    action: "sell",
    qtyMicro,
    usdcMicro: quote.outputMicro,
    price: quote.effectivePrice,
  });
  return next;
}

// ---------------------------------------------------------------------------
// Paper-trade token long-tail (radar CoinGecko).
// LONG saja (tanpa short, tanpa leverage): beli token dengan paper mUSDC
// pada harga USD CoinGecko, jual kembali pada harga USD saat ini. Semua
// simulasi lokal — tanpa on-chain, tanpa dana asli. Posisi masuk
// valuePortfolio / rankPortfolios yang sama: harga token (USD/token)
// dimasukkan ke peta `prices` dengan kunci `radar:<mint>`.
// ---------------------------------------------------------------------------

export interface TokenTradeInput {
  tokenAddress: string;
  tokenName: string;
  tokenSymbol: string;
  /** Harga USD per token saat eksekusi (dari CoinGecko/GeckoTerminal). */
  priceUsd: number;
}

/**
 * Beli paper token: `usdcMicro` mUSDC mikro -> token sebanyak
 * usdcMicro / 1e6 / priceUsd. Mengembalikan portfolio baru atau { error }.
 */
export function executePaperTokenBuy(
  p: PaperPortfolio,
  input: TokenTradeInput,
  usdcMicro: number
): PaperPortfolio | { error: string } {
  if (!isFinite(input.priceUsd) || input.priceUsd <= 0) {
    return { error: "harga token tidak tersedia" };
  }
  if (!isFinite(usdcMicro) || usdcMicro <= 0) {
    return { error: "jumlah harus > 0" };
  }
  if (usdcMicro > p.cashMicro) {
    return {
      error: `Kas paper kurang (butuh ${(usdcMicro / 1e6).toFixed(2)}, ada ${(p.cashMicro / 1e6).toFixed(2)}).`,
    };
  }
  const qtyMicro = Math.floor(((usdcMicro / 1e6) / input.priceUsd) * 1e6);
  if (qtyMicro <= 0) {
    return { error: "jumlah terlalu kecil untuk harga token ini" };
  }
  const marketId = radarMarketId(input.tokenAddress);
  const marketName = `${input.tokenSymbol || input.tokenName} (radar)`;
  const next: PaperPortfolio = {
    cashMicro: p.cashMicro - usdcMicro,
    positions: p.positions.map((x) => ({ ...x })),
    trades: p.trades.slice(),
  };
  const existing = findPosition(next, marketId, "LONG");
  if (existing && existing.kind === "token") {
    existing.qtyMicro += qtyMicro;
    existing.costMicro += usdcMicro;
  } else {
    next.positions.push({
      marketId,
      marketName,
      side: "LONG",
      qtyMicro,
      costMicro: usdcMicro,
      kind: "token",
      tokenAddress: input.tokenAddress,
    });
  }
  next.trades.unshift({
    id: `${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    at: Date.now(),
    marketId,
    marketName,
    side: "LONG",
    action: "buy",
    qtyMicro,
    usdcMicro,
    price: input.priceUsd,
    kind: "token",
  });
  return next;
}

/**
 * Jual paper token: `qtyMicro` token (satuan 1e6) -> mUSDC mikro sebanyak
 * qtyMicro x priceUsd. Mengembalikan portfolio baru atau { error }.
 */
export function executePaperTokenSell(
  p: PaperPortfolio,
  tokenAddress: string,
  qtyMicro: number,
  priceUsd: number
): PaperPortfolio | { error: string } {
  if (!isFinite(priceUsd) || priceUsd <= 0) {
    return { error: "harga token tidak tersedia" };
  }
  if (!isFinite(qtyMicro) || qtyMicro <= 0) {
    return { error: "jumlah harus > 0" };
  }
  const marketId = radarMarketId(tokenAddress);
  const pos = findPosition(p, marketId, "LONG");
  if (!pos || pos.kind !== "token" || pos.qtyMicro < qtyMicro) {
    return {
      error: `Posisi token kurang (minta ${(qtyMicro / 1e6).toFixed(2)}, ada ${pos ? (pos.qtyMicro / 1e6).toFixed(2) : "0"}).`,
    };
  }
  const proceedsMicro = Math.floor(qtyMicro * priceUsd);
  const next: PaperPortfolio = {
    cashMicro: p.cashMicro + proceedsMicro,
    positions: p.positions.map((x) => ({ ...x })),
    trades: p.trades.slice(),
  };
  const target = findPosition(next, marketId, "LONG");
  if (!target) return { error: "posisi hilang" };
  const costRemoved = avgCost(target) * qtyMicro;
  target.qtyMicro -= qtyMicro;
  target.costMicro -= costRemoved;
  if (target.qtyMicro <= 0) {
    next.positions = next.positions.filter((x) => x !== target);
  }
  next.trades.unshift({
    id: `${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    at: Date.now(),
    marketId,
    marketName: pos.marketName,
    side: "LONG",
    action: "sell",
    qtyMicro,
    usdcMicro: proceedsMicro,
    price: priceUsd,
    kind: "token",
  });
  return next;
}
