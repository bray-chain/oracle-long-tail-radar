// Paper-trade a long-tail radar token (client component).
// LONG only, no leverage: buy with paper mUSDC at the CoinGecko price,
// sell back at the current CoinGecko price. Local simulation only.
"use client";

import { useEffect, useState } from "react";
import {
  loadPortfolio,
  savePortfolio,
  executePaperTokenBuy,
  executePaperTokenSell,
  findPosition,
  radarMarketId,
  avgCost,
  positionValue,
  positionPnl,
} from "@/lib/paper";
import type { PaperPortfolio } from "@/lib/paper";

export default function RadarPaperPanel({
  tokenAddress,
  tokenName,
  tokenSymbol,
  priceUsd,
}: {
  tokenAddress: string;
  tokenName: string;
  tokenSymbol: string;
  priceUsd: number | null;
}) {
  const [portfolio, setPortfolio] = useState<PaperPortfolio | null>(null);
  const [amount, setAmount] = useState("10");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Same pattern as PaperPanel: localStorage is client-only, so load it in
  // an effect to avoid a server/client hydration mismatch. Deferred past
  // the effect body so the load does not run synchronously during render.
  useEffect(() => {
    queueMicrotask(() => setPortfolio(loadPortfolio()));
  }, []);

  const marketId = radarMarketId(tokenAddress);
  const pos = portfolio ? findPosition(portfolio, marketId, "LONG") : undefined;

  function buy() {
    if (!portfolio || priceUsd === null) return;
    const amt = Number(amount);
    if (!isFinite(amt) || amt <= 0) {
      setMsg("Amount must be a number > 0 (paper mUSDC).");
      return;
    }
    setBusy(true);
    const next = executePaperTokenBuy(
      portfolio,
      { tokenAddress, tokenName, tokenSymbol, priceUsd },
      Math.floor(amt * 1e6)
    );
    if ("error" in next) {
      setMsg(`Paper buy failed: ${next.error}`);
    } else {
      savePortfolio(next);
      setPortfolio(next);
      const qty = Math.floor(amt / priceUsd) * 1;
      setMsg(
        `Paper bought ${tokenSymbol || tokenName}: paid ${amt.toFixed(2)} paper mUSDC ` +
          `for ~${qty.toLocaleString()} tokens @ $${priceUsd}.`
      );
    }
    setBusy(false);
  }

  function sellAll() {
    if (!portfolio || priceUsd === null || !pos) return;
    setBusy(true);
    const next = executePaperTokenSell(portfolio, tokenAddress, pos.qtyMicro, priceUsd);
    if ("error" in next) {
      setMsg(`Paper sell failed: ${next.error}`);
    } else {
      savePortfolio(next);
      setPortfolio(next);
      setMsg(
        `Paper sold all ${tokenSymbol || tokenName} @ $${priceUsd} — ` +
          `received ${(pos.qtyMicro * priceUsd / 1e6).toFixed(2)} paper mUSDC.`
      );
    }
    setBusy(false);
  }

  return (
    <section style={styles.box}>
      <h2 style={styles.h2}>Paper Trade (simulation — no real funds)</h2>
      <p style={styles.small}>
        Paper cash:{" "}
        {portfolio ? `${(portfolio.cashMicro / 1e6).toFixed(2)} mUSDC` : "…"} · starts at
        1,000 mUSDC · execution price = CoinGecko price shown above ·{" "}
        <a href="/paper" style={styles.link}>
          View portfolio →
        </a>{" "}
        ·{" "}
        <a href="/paper/leaderboard" style={styles.link}>
          Leaderboard →
        </a>
      </p>

      {pos && priceUsd !== null && (
        <div style={styles.posBox}>
          <div style={styles.posRow}>
            <span>
              LONG {(pos.qtyMicro / 1e6).toLocaleString()} {tokenSymbol} @ avg $
              {avgCost(pos).toFixed(6)}
            </span>
            <span style={styles.quoteVal}>
              value {(positionValue(pos, priceUsd) / 1e6).toFixed(2)} · P&amp;L{" "}
              <span style={{ color: positionPnl(pos, priceUsd) >= 0 ? "#4ade80" : "#f87171" }}>
                {(positionPnl(pos, priceUsd) / 1e6).toFixed(2)}
              </span>
            </span>
          </div>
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
          aria-label="Amount in paper mUSDC"
        />
        <span style={styles.small}>paper mUSDC to spend (buy)</span>
      </div>
      <div style={styles.row}>
        <button onClick={buy} disabled={busy || !portfolio || priceUsd === null} style={styles.buy}>
          Paper Buy {tokenSymbol || "token"}
        </button>
        <button
          onClick={sellAll}
          disabled={busy || !portfolio || !pos || priceUsd === null}
          style={styles.sell}
        >
          Paper Sell All
        </button>
      </div>
      {priceUsd === null && (
        <p style={styles.warn}>No CoinGecko price for this token — paper trading disabled.</p>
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
  msg: { color: "#e5e5e5", background: "#111827", padding: 12, borderRadius: 8, wordBreak: "break-word" },
  warn: { color: "#fbbf24", background: "#1f1603", padding: 12, borderRadius: 8, marginTop: 12 },
};
