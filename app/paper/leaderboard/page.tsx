// Leaderboard paper-trading — peringkat portofolio SIMULASI lokal.
// Semua portofolio tersimpan di localStorage browser ini saja: bukan trader
// sungguhan, bukan uang asli. Ekuitas dihitung dari harga devnet live saat
// ini; posisi yang harganya gagal dimuat dinilai pakai biaya (ditandai basi).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { fetchMarketById } from "@/lib/pmamm";
import {
  loadStore,
  saveStore,
  activeEntry,
  createPortfolio,
  renamePortfolio,
  deletePortfolio,
  setActivePortfolio,
  rankPortfolios,
} from "@/lib/paper";
import type { PaperStore, RankedPortfolio } from "@/lib/paper";

export default function LeaderboardPage() {
  const [store, setStore] = useState<PaperStore | null>(null);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [loadingPrices, setLoadingPrices] = useState(false);
  const [priceError, setPriceError] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const refreshPrices = useCallback(async (s: PaperStore) => {
    const ids = [...new Set(s.entries.flatMap((e) => e.portfolio.positions.map((x) => x.marketId)))];
    if (ids.length === 0) return;
    setLoadingPrices(true);
    setPriceError(false);
    try {
      const out: Record<string, number> = {};
      let failed = false;
      for (const id of ids) {
        try {
          if (id.startsWith("radar:")) {
            // Posisi token radar: harga USD per token dari CoinGecko.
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
    } finally {
      setLoadingPrices(false);
    }
  }, []);

  useEffect(() => {
    const s = loadStore();
    setStore(s);
    refreshPrices(s);
  }, [refreshPrices]);

  function apply(next: PaperStore, note?: string) {
    saveStore(next);
    setStore(next);
    if (note) setMsg(note);
  }

  const ranked: RankedPortfolio[] = store ? rankPortfolios(store, prices) : [];
  const staleTotal = ranked.reduce((s, r) => s + r.valuation.staleCount, 0);
  const activeId = store ? activeEntry(store).id : "";
  const allFlat = store
    ? store.entries.every(
        (e) => e.portfolio.trades.length === 0 && e.portfolio.positions.length === 0
      )
    : false;

  return (
    <main style={styles.main}>
      <p>
        <Link href="/paper" style={styles.link}>
          ← Portofolio Paper
        </Link>{" "}
        ·{" "}
        <Link href="/" style={styles.link}>
          Semua pasar
        </Link>
      </p>
      <h1 style={styles.title}>Leaderboard Paper</h1>
      <p style={styles.sub}>
        Peringkat portofolio <strong>simulasi lokal</strong> — semua portofolio ada di
        browser ini saja, uang paper (bukan mUSDC asli), <strong>bukan trader
        sungguhan</strong>. Setiap portofolio mulai dari 1.000 paper mUSDC; ekuitas
        dihitung dari harga devnet live saat ini (posisi token radar dari
        Long-Tail Radar dihargai dari CoinGecko).
      </p>

      {store === null ? (
        <p style={styles.sub}>Memuat leaderboard…</p>
      ) : (
        <>
          <div style={styles.row}>
            <input
              type="text"
              maxLength={40}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama portofolio baru (mis. Agresif)"
              style={styles.input}
              aria-label="Nama portofolio baru"
            />
            <button
              onClick={() => {
                apply(createPortfolio(store, newName), "Portofolio baru dibuat dan diaktifkan.");
                setNewName("");
              }}
              style={styles.btn}
            >
              Buat portofolio baru
            </button>
            <button
              onClick={() => refreshPrices(store)}
              disabled={loadingPrices}
              style={styles.btn}
            >
              {loadingPrices ? "Memuat harga…" : "Refresh harga"}
            </button>
          </div>

          {(priceError || staleTotal > 0) && (
            <p style={styles.warn}>
              Beberapa harga devnet gagal dimuat ({staleTotal} posisi) — ekuitas posisi itu
              memakai biaya terakhir, jadi P&amp;L bisa basi. Coba Refresh harga.
            </p>
          )}
          {allFlat && (
            <p style={styles.sub}>
              Belum ada trade — semua portofolio seri di 1.000. Buka halaman market lalu pakai
              Paper Beli di portofolio aktif.
            </p>
          )}

          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>#</th>
                <th style={styles.th}>Portofolio</th>
                <th style={styles.th}>Ekuitas</th>
                <th style={styles.th}>P&amp;L</th>
                <th style={styles.th}>P&amp;L %</th>
                <th style={styles.th}>Posisi</th>
                <th style={styles.th}>Trade</th>
                <th style={styles.th}>Dibuat</th>
                <th style={styles.th}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((r) => {
                const isActive = r.entry.id === activeId;
                const v = r.valuation;
                return (
                  <tr
                    key={r.entry.id}
                    style={isActive ? { ...styles.tr, background: "#12261a" } : styles.tr}
                  >
                    <td style={styles.td}>{r.rank}</td>
                    <td style={styles.td}>
                      {editingId === r.entry.id ? (
                        <>
                          <input
                            type="text"
                            maxLength={40}
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            style={styles.input}
                            aria-label="Nama baru"
                          />{" "}
                          <button
                            onClick={() => {
                              apply(renamePortfolio(store, r.entry.id, editName));
                              setEditingId(null);
                            }}
                            style={styles.btn}
                          >
                            Simpan
                          </button>{" "}
                          <button onClick={() => setEditingId(null)} style={styles.btn}>
                            Batal
                          </button>
                        </>
                      ) : (
                        <>
                          {r.entry.name}{" "}
                          {isActive && <span style={styles.badge}>★ aktif</span>}
                        </>
                      )}
                    </td>
                    <td style={styles.td}>{(v.equityMicro / 1e6).toFixed(2)}</td>
                    <td style={{ ...styles.td, color: v.pnlMicro >= 0 ? "#4ade80" : "#f87171" }}>
                      {(v.pnlMicro / 1e6).toFixed(2)}
                    </td>
                    <td style={{ ...styles.td, color: v.pnlMicro >= 0 ? "#4ade80" : "#f87171" }}>
                      {(v.pnlPct * 100).toFixed(1)}%
                    </td>
                    <td style={styles.td}>{r.positionCount}</td>
                    <td style={styles.td}>{r.tradeCount}</td>
                    <td style={styles.td}>
                      {new Date(r.entry.createdAt).toLocaleString("id-ID", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td style={styles.td}>
                      {!isActive && (
                        <button
                          onClick={() =>
                            apply(setActivePortfolio(store, r.entry.id), "Portofolio aktif diganti.")
                          }
                          style={styles.btn}
                        >
                          Aktifkan
                        </button>
                      )}{" "}
                      {editingId !== r.entry.id && (
                        <button
                          onClick={() => {
                            setEditingId(r.entry.id);
                            setEditName(r.entry.name);
                          }}
                          style={styles.btn}
                        >
                          Ganti nama
                        </button>
                      )}{" "}
                      <button
                        onClick={() => {
                          if (store.entries.length <= 1) {
                            setMsg("Portofolio terakhir tidak bisa dihapus.");
                            return;
                          }
                          if (
                            window.confirm(
                              `Hapus portofolio "${r.entry.name}" beserta semua posisi dan riwayatnya?`
                            )
                          ) {
                            apply(deletePortfolio(store, r.entry.id), "Portofolio dihapus.");
                          }
                        }}
                        style={styles.btn}
                      >
                        Hapus
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <p style={styles.sub}>
            Portofolio aktif dipakai untuk semua trade paper di halaman market. Trade paper
            mengeksekusi pada quote devnet live dan tidak menyentuh chain.
          </p>
          {msg && <p style={styles.msg}>{msg}</p>}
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
  sub: { color: "#9ca3af", margin: "8px 0 0" },
  row: { display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap", alignItems: "center" },
  btn: {
    background: "#1f2937",
    color: "#e5e5e5",
    border: "1px solid #444",
    borderRadius: 8,
    padding: "8px 12px",
    cursor: "pointer",
  },
  input: {
    background: "#111",
    color: "#e5e5e5",
    border: "1px solid #444",
    borderRadius: 8,
    padding: "8px 12px",
    width: 240,
  },
  table: { width: "100%", borderCollapse: "collapse", marginTop: 16 },
  th: { textAlign: "left", color: "#9ca3af", borderBottom: "1px solid #333", padding: "8px" },
  tr: { borderBottom: "1px solid #222" },
  td: { padding: "10px 8px", verticalAlign: "top" },
  badge: { color: "#4ade80", fontSize: 12 },
  warn: { color: "#fbbf24", background: "#1f1603", padding: 12, borderRadius: 8, marginTop: 12 },
  msg: { color: "#e5e5e5", background: "#111827", padding: 12, borderRadius: 8, wordBreak: "break-word", marginTop: 12 },
};
