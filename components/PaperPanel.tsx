// PaperPanel — paper-trading (simulasi lokal) untuk satu market.
// Semua eksekusi memakai quote devnet live; TIDAK ada transaksi on-chain.
// Saldo + posisi tersimpan di localStorage browser ini saja.
"use client";

import { useCallback, useEffect, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { PROGRAM_ID, RPC_URL, USDC_MINT } from "@/lib/pmamm";
import { marketCurve, quoteSwap } from "@/lib/quote";
import type { MarketCurve, Quote, SwapDirection } from "@/lib/quote";
import {
  loadPortfolio,
  savePortfolio,
  executePaperBuy,
  executePaperSell,
  findPosition,
  avgCost,
  positionValue,
  positionPnl,
} from "@/lib/paper";
import type { PaperPortfolio } from "@/lib/paper";

const PAPER_DIRS: { dir: SwapDirection; label: string; side: "YES" | "NO"; kind: "buy" | "sell" }[] = [
  { dir: "usdcToYes", label: "Paper Beli YES", side: "YES", kind: "buy" },
  { dir: "usdcToNo", label: "Paper Beli NO", side: "NO", kind: "buy" },
  { dir: "yesToUsdc", label: "Paper Jual YES", side: "YES", kind: "sell" },
  { dir: "noToUsdc", label: "Paper Jual NO", side: "NO", kind: "sell" },
];

export default function PaperPanel({
  marketPda,
  marketId,
  marketName,
  priceYes,
}: {
  marketPda: string;
  marketId: string;
  marketName: string;
  priceYes: number;
}) {
  const [portfolio, setPortfolio] = useState<PaperPortfolio | null>(null);
  const [curve, setCurve] = useState<MarketCurve | null>(null);
  const [curveError, setCurveError] = useState(false);
  const [amount, setAmount] = useState("10");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const refreshCurve = useCallback(async () => {
    setCurveError(false);
    try {
      const connection = new Connection(RPC_URL, "confirmed");
      const client = PmAmmClient.readOnly(connection, PROGRAM_ID, USDC_MINT);
      const a = await client.fetchMarket(new PublicKey(marketPda));
      if (a) setCurve(marketCurve(a));
      else setCurveError(true);
    } catch {
      // biarkan quote kosong; panel tetap menampilkan posisi
      setCurveError(true);
    }
  }, [marketPda]);

  useEffect(() => {
    setPortfolio(loadPortfolio());
    refreshCurve();
  }, [refreshCurve]);

  function run(dir: SwapDirection, side: "YES" | "NO", kind: "buy" | "sell") {
    if (!portfolio || !curve) return;
    const amt = Number(amount);
    if (!isFinite(amt) || amt <= 0) {
      setMsg("Jumlah harus angka > 0.");
      return;
    }
    setBusy(true);
    const micro = Math.floor(amt * 1e6);
    const q: Quote = quoteSwap(curve, dir, micro);
    let next: PaperPortfolio | { error: string };
    if (kind === "buy") {
      next = executePaperBuy(portfolio, marketId, marketName, side, q);
    } else {
      next = executePaperSell(portfolio, marketId, side, micro, q);
    }
    if ("error" in next) {
      setMsg(`Paper ${kind === "buy" ? "beli" : "jual"} gagal: ${next.error}`);
    } else {
      savePortfolio(next);
      setPortfolio(next);
      setMsg(
        kind === "buy"
          ? `Paper beli ${side}: bayar ${(q.amountInMicro / 1e6).toFixed(2)} paper mUSDC, terima ${(q.outputMicro / 1e6).toFixed(2)} ${side} @ ${q.effectivePrice.toFixed(4)}.`
          : `Paper jual ${side}: terima ${(q.outputMicro / 1e6).toFixed(2)} paper mUSDC @ ${q.effectivePrice.toFixed(4)}.`
      );
      refreshCurve();
    }
    setBusy(false);
  }

  const posYes = portfolio ? findPosition(portfolio, marketId, "YES") : undefined;
  const posNo = portfolio ? findPosition(portfolio, marketId, "NO") : undefined;
  const myTrades = (portfolio?.trades ?? []).filter((t) => t.marketId === marketId).slice(0, 5);

  return (
    <section style={styles.box}>
      <h2 style={styles.h2}>Paper Trading (simulasi — tanpa dana asli)</h2>
      <p style={styles.small}>
        Kas paper:{" "}
        {portfolio ? `${(portfolio.cashMicro / 1e6).toFixed(2)} mUSDC` : "…"} · mulai dari
        1.000 mUSDC · harga eksekusi = quote devnet live ·{" "}
        <a href="/paper" style={styles.link}>
          Lihat portofolio →
        </a>{" "}
        ·{" "}
        <a href="/paper/leaderboard" style={styles.link}>
          Leaderboard →
        </a>
      </p>

      {curveError && !curve && (
        <p style={styles.warn}>
          Quote devnet belum termuat (RPC devnet lambat / gagal) — tombol paper nonaktif
          sampai harga termuat. Coba Refresh harga.
        </p>
      )}

      {(posYes || posNo) && (
        <div style={styles.posBox}>
          {([posYes, posNo] as const).map(
            (pos) =>
              pos && (
                <div key={pos.side} style={styles.posRow}>
                  <span>
                    {pos.side} {(pos.qtyMicro / 1e6).toFixed(2)} @ avg{" "}
                    {avgCost(pos).toFixed(4)}
                  </span>
                  <span style={styles.quoteVal}>
                    nilai {(positionValue(pos, priceYes) / 1e6).toFixed(2)} · P&amp;L{" "}
                    <span
                      style={{
                        color: positionPnl(pos, priceYes) >= 0 ? "#4ade80" : "#f87171",
                      }}
                    >
                      {(positionPnl(pos, priceYes) / 1e6).toFixed(2)}
                    </span>
                  </span>
                </div>
              )
          )}
        </div>
      )}

      <div style={styles.row}>
        <input
          type="number"
          min="0"
          step="1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          style={styles.input}
          aria-label="Jumlah paper"
        />
        <span style={styles.small}>mUSDC (beli) / token (jual)</span>
        <button onClick={refreshCurve} disabled={busy} style={styles.btn}>
          Refresh harga
        </button>
      </div>

      <div style={styles.row}>
        {PAPER_DIRS.map(({ dir, label, side, kind }) => (
          <button
            key={dir}
            onClick={() => run(dir, side, kind)}
            disabled={busy || !portfolio || !curve}
            style={kind === "buy" ? styles.buy : styles.sell}
          >
            {label}
          </button>
        ))}
      </div>

      {myTrades.length > 0 && (
        <div style={styles.trades}>
          {myTrades.map((t) => (
            <div key={t.id} style={styles.tradeRow}>
              {new Date(t.at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}{" "}
              · {t.action === "buy" ? "Beli" : "Jual"} {t.side}{" "}
              {(t.qtyMicro / 1e6).toFixed(2)} @ {t.price.toFixed(4)} →{" "}
              {(t.usdcMicro / 1e6).toFixed(2)} mUSDC
            </div>
          ))}
        </div>
      )}

      {msg && <p style={styles.msg}>{msg}</p>}
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  box: { border: "1px solid #333", borderRadius: 12, padding: 16, marginTop: 24 },
  h2: { margin: "0 0 8px", fontSize: 18 },
  small: { color: "#9ca3af", fontSize: 13, wordBreak: "break-all" },
  row: { display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap", alignItems: "center" },
  btn: {
    background: "#1f2937",
    color: "#e5e5e5",
    border: "1px solid #444",
    borderRadius: 8,
    padding: "8px 12px",
    cursor: "pointer",
  },
  buy: {
    background: "#14532d",
    color: "#fff",
    border: "1px solid #22c55e",
    borderRadius: 8,
    padding: "8px 12px",
    cursor: "pointer",
  },
  sell: {
    background: "#450a0a",
    color: "#fff",
    border: "1px solid #ef4444",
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
    width: 120,
  },
  link: { color: "#7dd3fc" },
  posBox: { border: "1px solid #222", borderRadius: 8, padding: 12, marginTop: 12, background: "#0d0d0d" },
  posRow: { display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13, padding: "4px 0" },
  quoteVal: { color: "#9ca3af", textAlign: "right" },
  trades: { marginTop: 12, fontSize: 12, color: "#9ca3af" },
  tradeRow: { padding: "2px 0", borderTop: "1px solid #1a1a1a" },
  msg: { color: "#e5e5e5", background: "#111827", padding: 12, borderRadius: 8, wordBreak: "break-word" },
  warn: { color: "#fbbf24", background: "#1f1603", padding: 12, borderRadius: 8, marginTop: 12 },
};
