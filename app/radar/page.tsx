// Long-Tail Radar — trending Solana pools, top gainers/losers, new pools.
// Data: GeckoTerminal (free, no key) + CoinGecko API v3 for SOL price.
// Paper-trade any token; P&L is tracked on /paper. No real funds.
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import {
  getTrendingPools,
  getNewPools,
  getSolPriceUsd,
  filterPools,
  topMovers,
  poolAgeLabel,
  type RadarPool,
} from "@/lib/coingecko";

export const metadata = {
  title: "Long-Tail Radar — Oracle",
  description: "Trending Solana long-tail pools from CoinGecko/GeckoTerminal. Paper-trade the movers.",
};

type Tab = "trending" | "gainers" | "losers" | "new";

function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !isFinite(n)) return "—";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(4)}`;
}

function fmtPrice(n: number | null): string {
  if (n === null || !isFinite(n)) return "—";
  if (n >= 1) return `$${n.toFixed(4)}`;
  if (n >= 0.01) return `$${n.toFixed(6)}`;
  return `$${n.toExponential(2)}`;
}

function fmtPct(n: number | null): string {
  if (n === null || !isFinite(n)) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
}

function fmtAge(p: RadarPool): string {
  return poolAgeLabel(p);
}

function tabLink(tab: Tab, label: string, active: Tab, minLiq: number, minVol: number) {
  const href = `/radar?tab=${tab}&minLiq=${minLiq}&minVol=${minVol}`;
  return (
    <Link
      key={tab}
      href={href}
      style={tab === active ? styles.tabActive : styles.tab}
    >
      {label}
    </Link>
  );
}

async function RadarTable({
  tab,
  minLiq,
  minVol,
}: {
  tab: Tab;
  minLiq: number;
  minVol: number;
}) {
  let pools: RadarPool[] = [];
  let error: string | null = null;
  let solPrice: number | null = null;
  try {
    [pools, solPrice] = await Promise.all([
      tab === "new" ? getNewPools() : getTrendingPools(),
      getSolPriceUsd(),
    ]);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  if (error) {
    return (
      <p style={styles.error}>
        Failed to load CoinGecko data: {error} — please refresh in a minute
        (GeckoTerminal is free and keyless, so it can be briefly rate-limited).
      </p>
    );
  }

  const filtered = filterPools(pools, {
    minLiquidityUsd: minLiq,
    minVolumeH24Usd: minVol,
  });
  const rows =
    tab === "gainers"
      ? topMovers(filtered, "gainers", 20)
      : tab === "losers"
        ? topMovers(filtered, "losers", 20)
        : filtered;

  return (
    <>
      <p style={styles.sub}>
        {rows.length} pools
        {tab === "new" ? " (newest first by 24h volume)" : " (by 24h volume)"}
        {solPrice !== null && <> · SOL ${solPrice.toFixed(2)} (CoinGecko)</>}
        {" · "}Data refreshes every ~60s (cached to respect free rate limits).
      </p>
      {rows.length === 0 ? (
        <p style={styles.sub}>No pools match the current filters — lower the minimums.</p>
      ) : (
        <table style={styles.table}>
          <thead>
            <tr>
              <th style={styles.th}>Token / pool</th>
              <th style={styles.th}>Price</th>
              <th style={styles.th}>24h</th>
              <th style={styles.th}>Volume 24h</th>
              <th style={styles.th}>Liquidity</th>
              <th style={styles.th}>FDV</th>
              <th style={styles.th}>Age</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.address} style={styles.tr}>
                <td style={styles.td}>
                  <Link href={`/radar/${p.baseAddress}`} style={styles.link}>
                    {p.baseSymbol || p.name}
                  </Link>
                  <div style={styles.muted}>
                    {p.name} · {p.dex}
                  </div>
                </td>
                <td style={styles.td}>{fmtPrice(p.priceUsd)}</td>
                <td
                  style={{
                    ...styles.td,
                    color:
                      p.changeH24Pct === null
                        ? "#e5e5e5"
                        : p.changeH24Pct >= 0
                          ? "#4ade80"
                          : "#f87171",
                  }}
                >
                  {fmtPct(p.changeH24Pct)}
                </td>
                <td style={styles.td}>{fmtUsd(p.volumeH24Usd)}</td>
                <td style={styles.td}>{fmtUsd(p.reserveUsd)}</td>
                <td style={styles.td}>{fmtUsd(p.fdvUsd)}</td>
                <td style={styles.td}>{fmtAge(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p style={styles.attr}>
        Data by <a href="https://www.coingecko.com/" style={styles.link}>CoinGecko</a> (GeckoTerminal
        API, free tier) · Prices are indicative; paper trades execute on the displayed price.
      </p>
    </>
  );
}

export default function RadarPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; minLiq?: string; minVol?: string }>;
}) {
  return (
    <main style={styles.main}>
      <p>
        <Link href="/" style={styles.link}>
          ← Prediction markets
        </Link>{" "}
        ·{" "}
        <Link href="/paper" style={styles.link}>
          Paper portfolio →
        </Link>
      </p>
      <h1 style={styles.title}>Long-Tail Radar</h1>
      <p style={styles.sub}>
        Trending and newest long-tail pools on Solana, powered by the CoinGecko
        API (GeckoTerminal). Spot the movers early, paper-trade them with the
        same 1,000 paper mUSDC — no real funds, no wallet needed.
      </p>

      <Suspense fallback={<p style={styles.sub}>Loading CoinGecko data…</p>}>
        <RadarContent searchParams={searchParams} />
      </Suspense>

      <footer style={styles.footer}>
        Long-Tail Radar is a new feature built 6 Dec 2026 for the Long Tail
        hackathon (CoinGecko API × Superteam, Trading &amp; Financial Markets
        track). Solana data on this page comes from CoinGecko; the prediction
        markets on the homepage run on Solana devnet (pm-AMM PREDICT).
      </footer>
    </main>
  );
}

async function RadarContent({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; minLiq?: string; minVol?: string }>;
}) {
  // Dynamic at request time (inside <Suspense> so the shell still prerenders).
  await connection();
  const sp = await searchParams;
  const tab: Tab =
    sp.tab === "gainers" || sp.tab === "losers" || sp.tab === "new"
      ? sp.tab
      : "trending";
  const minLiq = Math.max(0, Number(sp.minLiq ?? 0) || 0);
  const minVol = Math.max(0, Number(sp.minVol ?? 0) || 0);

  return (
    <>
      <div style={styles.tabs}>
        {tabLink("trending", "Trending", tab, minLiq, minVol)}
        {tabLink("gainers", "Top gainers 24h", tab, minLiq, minVol)}
        {tabLink("losers", "Top losers 24h", tab, minLiq, minVol)}
        {tabLink("new", "New pools", tab, minLiq, minVol)}
      </div>

      <form method="get" action="/radar" style={styles.filterRow}>
        <input type="hidden" name="tab" value={tab} />
        <label style={styles.label}>
          Min liquidity (USD){" "}
          <input
            type="number"
            name="minLiq"
            min="0"
            step="1000"
            defaultValue={minLiq || ""}
            placeholder="0"
            style={styles.input}
          />
        </label>
        <label style={styles.label}>
          Min volume 24h (USD){" "}
          <input
            type="number"
            name="minVol"
            min="0"
            step="1000"
            defaultValue={minVol || ""}
            placeholder="0"
            style={styles.input}
          />
        </label>
        <button type="submit" style={styles.btn}>
          Apply filters
        </button>
      </form>

      <RadarTable tab={tab} minLiq={minLiq} minVol={minVol} />
    </>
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
  error: { color: "#f87171", background: "#1f0a0a", padding: 12, borderRadius: 8 },
  tabs: { display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" },
  tab: {
    color: "#e5e5e5",
    background: "#1f2937",
    border: "1px solid #444",
    borderRadius: 8,
    padding: "8px 12px",
    textDecoration: "none",
  },
  tabActive: {
    color: "#fff",
    background: "#14532d",
    border: "1px solid #22c55e",
    borderRadius: 8,
    padding: "8px 12px",
    textDecoration: "none",
  },
  filterRow: { display: "flex", gap: 12, marginTop: 16, flexWrap: "wrap", alignItems: "end" },
  label: { color: "#9ca3af", fontSize: 13, display: "flex", flexDirection: "column", gap: 4 },
  input: {
    background: "#111",
    color: "#e5e5e5",
    border: "1px solid #444",
    borderRadius: 8,
    padding: "8px 12px",
    width: 160,
  },
  btn: {
    background: "#1f2937",
    color: "#e5e5e5",
    border: "1px solid #444",
    borderRadius: 8,
    padding: "8px 12px",
    cursor: "pointer",
  },
  table: { width: "100%", borderCollapse: "collapse", marginTop: 16 },
  th: { textAlign: "left", color: "#9ca3af", borderBottom: "1px solid #333", padding: "8px" },
  tr: { borderBottom: "1px solid #222" },
  td: { padding: "10px 8px", verticalAlign: "top" },
  muted: { color: "#6b7280", fontSize: 12 },
  attr: { color: "#6b7280", fontSize: 12, marginTop: 16 },
  footer: { marginTop: 32, color: "#6b7280", fontSize: 12 },
};
