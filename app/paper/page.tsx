// Halaman portofolio paper-trading.
// Posisi tersimpan di localStorage browser — halaman ini client-side dan
// mengambil harga live tiap posisi dari devnet (read-only) untuk P&L.
// Tanpa on-chain, tanpa dana asli.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { fetchMarketById } from "@/lib/pmamm";
import {
  loadPortfolio,
  loadStore,
  activeEntry,
  savePortfolio,
  emptyPortfolio,
  positionValue,
  positionPnl,
  avgCost,
} from "@/lib/paper";
import type { PaperPortfolio } from "@/lib/paper";
import { formatPct } from "@/lib/format";

export default function PaperPage() {
  const [portfolio, setPortfolio] = useState<PaperPortfolio | null>(null);
  const [activeName, setActiveName] = useState<string>("");
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [loadingPrices, setLoadingPrices] = useState(false);
  const [priceError, setPriceError] = useState(false);

  useEffect(() => {
    setPortfolio(loadPortfolio());
    setActiveName(activeEntry(loadStore()).name);
  }, []);

  const refreshPrices = useCallback(async (p: PaperPortfolio) => {
    const ids = [...new Set(p.positions.map((x) => x.marketId))];
    if (ids.length === 0) return;
    setLoadingPrices(true);
    setPriceError(false);
    try {
      const out: Record<string, number> = {};
      let failed = false;
      // Satu koneksi; fetch per market (posisi paper biasanya sedikit).
      // Posisi token radar (marketId `radar:<mint>`) dihargai dari
      // CoinGecko via /api/radar/price (USD per token); posisi pasar
      // pm-AMM tetap dari devnet seperti sebelumnya.
      for (const id of ids) {
        try {
          if (id.startsWith("radar:")) {
            const res = await fetch(
              `/api/radar/price?address=${encodeURIComponent(id.slice("radar:".length))}`
            );
            if (!res.ok) {
              failed = true;
              continue;
            }
            const j = (await res.json()) as { priceUsd?: number };
            if (typeof j.priceUsd === "number") out[id] = j.priceUsd;
            else failed = true;
          } else {
            const m = await fetchMarketById(id);
            if (m) out[id] = m.priceYes;
            else failed = true;
          }
        } catch {
          failed = true;
        }
      }
      setPrices(out);
      setPriceError(failed);
    } catch {
      // harga lama tetap tampil; P&L ditandai basi
      setPriceError(true);
    } finally {
      setLoadingPrices(false);
    }
  }, []);

  useEffect(() => {
    if (portfolio) refreshPrices(portfolio);
  }, [portfolio, refreshPrices]);

  function reset() {
    if (!window.confirm(`Reset portofolio aktif "${activeName || "Portofolio utama"}" ke 1.000 mUSDC awal? Riwayat trade portofolio ini ikut terhapus. Portofolio lain tidak berubah.`)) return;
    const p = emptyPortfolio();
    savePortfolio(p);
    setPortfolio(p);
    setPrices({});
  }

  const positions = portfolio?.positions ?? [];
  const totalValue = positions.reduce(
    (s, pos) => s + (prices[pos.marketId] !== undefined ? positionValue(pos, prices[pos.marketId]) : pos.costMicro),
    0
  );
  const totalCost = positions.reduce((s, pos) => s + pos.costMicro, 0);
  const totalPnl = totalValue - totalCost;
  const equity = (portfolio?.cashMicro ?? 0) + totalValue;
  const staleCount = positions.filter((pos) => prices[pos.marketId] === undefined).length;

  if (!portfolio) {
    return (
      <main style={styles.main}>
        <p>
          <Link href="/" style={styles.link}>
            ← Semua pasar
          </Link>
        </p>
        <h1 style={styles.title}>Portofolio Paper</h1>
        <p style={styles.sub}>Memuat portofolio paper…</p>
      </main>
    );
  }

  return (
    <main style={styles.main}>
      <p>
        <Link href="/" style={styles.link}>
          ← Semua pasar
        </Link>{" "}
        ·{" "}
        <Link href="/paper/leaderboard" style={styles.link}>
          Leaderboard Paper →
        </Link>
      </p>
      <h1 style={styles.title}>Portofolio Paper</h1>
      <p style={styles.sub}>
        Portofolio aktif: <strong>{activeName || "Portofolio utama"}</strong> · Simulasi
        lokal — uang paper bukan mUSDC asli dan tidak bisa diuangkan. Harga eksekusi =
        quote devnet live; P&amp;L dihitung dari harga read-path saat ini.
      </p>
      {priceError && staleCount > 0 && (
        <p style={styles.warn}>
          {staleCount} harga posisi gagal dimuat (RPC devnet lambat) — nilai posisi itu
          memakai biaya terakhir, jadi P&amp;L bisa basi. Coba Refresh harga.
        </p>
      )}

      {portfolio && (
        <>
          <div style={styles.grid}>
            <div>
              <div style={styles.label}>Kas paper</div>
              <div style={styles.big}>{(portfolio.cashMicro / 1e6).toFixed(2)}</div>
            </div>
            <div>
              <div style={styles.label}>Nilai posisi</div>
              <div style={styles.big}>{(totalValue / 1e6).toFixed(2)}</div>
            </div>
            <div>
              <div style={styles.label}>Ekuitas</div>
              <div style={styles.big}>{(equity / 1e6).toFixed(2)}</div>
            </div>
            <div>
              <div style={styles.label}>P&amp;L posisi</div>
              <div
                style={{
                  ...styles.big,
                  color: totalPnl >= 0 ? "#4ade80" : "#f87171",
                }}
              >
                {(totalPnl / 1e6).toFixed(2)}
              </div>
            </div>
          </div>

          <div style={styles.row}>
            <button onClick={() => refreshPrices(portfolio)} disabled={loadingPrices} style={styles.btn}>
              {loadingPrices ? "Memuat harga…" : "Refresh harga"}
            </button>
            <button onClick={reset} style={styles.btn}>
              Reset portofolio aktif
            </button>
          </div>

          <h2 style={styles.h2}>Posisi terbuka ({positions.length})</h2>
          {positions.length === 0 ? (
            <p style={styles.sub}>Belum ada posisi. Buka halaman market lalu pakai Paper Beli.</p>
          ) : (
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Pasar / sisi</th>
                  <th style={styles.th}>Qty @ avg</th>
                  <th style={styles.th}>Harga kini</th>
                  <th style={styles.th}>Nilai / P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((pos) => {
                  const price = prices[pos.marketId];
                  const value = price !== undefined ? positionValue(pos, price) : pos.costMicro;
                  const pnl = price !== undefined ? positionPnl(pos, price) : 0;
                  const isToken = pos.kind === "token";
                  return (
                    <tr key={`${pos.marketId}:${pos.side}`} style={styles.tr}>
                      <td style={styles.td}>
                        <Link
                          href={
                            isToken && pos.tokenAddress
                              ? `/radar/${pos.tokenAddress}`
                              : `/market/${pos.marketId}`
                          }
                          style={styles.link}
                        >
                          {pos.marketName}
                        </Link>{" "}
                        ({pos.side}
                        {isToken ? " · radar" : ""})
                      </td>
                      <td style={styles.td}>
                        {(pos.qtyMicro / 1e6).toFixed(2)} @{" "}
                        {isToken ? `$${avgCost(pos).toFixed(6)}` : avgCost(pos).toFixed(4)}
                      </td>
                      <td style={styles.td}>
                        {price === undefined
                          ? "…"
                          : isToken
                            ? `$${price.toFixed(6)}`
                            : formatPct(pos.side === "YES" ? price : 1 - price)}
                      </td>
                      <td style={styles.td}>
                        {(value / 1e6).toFixed(2)} ·{" "}
                        <span style={{ color: pnl >= 0 ? "#4ade80" : "#f87171" }}>
                          {(pnl / 1e6).toFixed(2)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          <h2 style={styles.h2}>Riwayat trade ({portfolio.trades.length})</h2>
          {portfolio.trades.length === 0 ? (
            <p style={styles.sub}>Belum ada trade paper.</p>
          ) : (
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Waktu</th>
                  <th style={styles.th}>Trade</th>
                  <th style={styles.th}>mUSDC</th>
                </tr>
              </thead>
              <tbody>
                {portfolio.trades.slice(0, 50).map((t) => (
                  <tr key={t.id} style={styles.tr}>
                    <td style={styles.td}>{new Date(t.at).toLocaleString("id-ID")}</td>
                    <td style={styles.td}>
                      {t.action === "buy" ? "Beli" : "Jual"} {t.side}{" "}
                      {(t.qtyMicro / 1e6).toFixed(2)} @{" "}
                      {t.kind === "token" ? `$${t.price.toFixed(6)}` : t.price.toFixed(4)} — {t.marketName}
                    </td>
                    <td style={styles.td}>{(t.usdcMicro / 1e6).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  main: {
    maxWidth: 900,
    margin: "0 auto",
    padding: "24px 16px 64px",
    fontFamily: "system-ui, sans-serif",
    background: "#0a0a0a",
    color: "#e5e5e5",
    minHeight: "100vh",
  },
  link: { color: "#7dd3fc", textDecoration: "none" },
  title: { fontSize: 26, margin: "16px 0" },
  h2: { fontSize: 18, margin: "24px 0 8px" },
  sub: { color: "#9ca3af", margin: "8px 0 0" },
  warn: { color: "#fbbf24", background: "#1f1603", padding: 12, borderRadius: 8, marginTop: 12 },
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 16 },
  label: { color: "#9ca3af", fontSize: 12 },
  big: { fontSize: 28, fontWeight: 800, color: "#4ade80" },
  row: { display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" },
  btn: {
    background: "#1f2937",
    color: "#e5e5e5",
    border: "1px solid #444",
    borderRadius: 8,
    padding: "8px 12px",
    cursor: "pointer",
  },
  table: { width: "100%", borderCollapse: "collapse", marginTop: 8 },
  th: { textAlign: "left", color: "#9ca3af", borderBottom: "1px solid #333", padding: "8px" },
  tr: { borderBottom: "1px solid #222" },
  td: { padding: "10px 8px", verticalAlign: "top" },
};
