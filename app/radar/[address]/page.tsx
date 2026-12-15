// Token detail — price chart (GeckoTerminal OHLCV), market stats, paper trade.
// Data: GeckoTerminal (free, no key) + CoinGecko API v3 market data when the
// token has a CoinGecko coin id. No real funds anywhere on this page.
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import {
  getTokenInfo,
  getTokenPools,
  getPoolOhlcv,
  getCoinMarket,
  type OhlcvBar,
} from "@/lib/coingecko";
import RadarPaperPanel from "@/components/RadarPaperPanel";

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

/** Minimal SVG line chart of daily closes (no chart dependency). */
function PriceChart({ bars }: { bars: OhlcvBar[] }) {
  if (bars.length < 2) {
    return <p style={styles.sub}>Not enough price history for a chart yet.</p>;
  }
  const W = 860;
  const H = 220;
  const PAD = 8;
  const closes = bars.map((b) => b.close);
  const lo = Math.min(...closes);
  const hi = Math.max(...closes);
  const span = hi - lo || 1;
  const pts = bars
    .map((b, i) => {
      const x = PAD + (i * (W - 2 * PAD)) / (bars.length - 1);
      const y = PAD + (1 - (b.close - lo) / span) * (H - 2 * PAD);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const up = closes[closes.length - 1] >= closes[0];
  const first = new Date(bars[0].ts * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const last = new Date(bars[bars.length - 1].ts * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={`Price chart, ${bars.length} days`}
        style={{ display: "block", background: "#0d0d0d", borderRadius: 8 }}
      >
        <polyline
          points={pts}
          fill="none"
          stroke={up ? "#4ade80" : "#f87171"}
          strokeWidth="2"
        />
      </svg>
      <p style={styles.muted}>
        {bars.length} daily closes · {first} → {last} · low {fmtPrice(lo)} · high {fmtPrice(hi)}
      </p>
    </div>
  );
}

async function TokenDetail({ params }: { params: Promise<{ address: string }> }) {
  // Dynamic at request time (inside <Suspense> so the shell still prerenders).
  await connection();
  const { address } = await params;
  let token = null as Awaited<ReturnType<typeof getTokenInfo>>;
  let pools = [] as Awaited<ReturnType<typeof getTokenPools>>;
  let error: string | null = null;
  try {
    [token, pools] = await Promise.all([getTokenInfo(address), getTokenPools(address)]);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  if (error) {
    return (
      <p style={styles.error}>
        Failed to load CoinGecko data: {error} — please refresh in a minute.
      </p>
    );
  }
  if (!token) {
    return <p style={styles.sub}>Token not found on GeckoTerminal.</p>;
  }

  const topPool = pools[0] ?? null;
  let bars: OhlcvBar[] = [];
  let ohlcvError = false;
  if (topPool) {
    try {
      bars = await getPoolOhlcv(topPool.address, 30);
    } catch {
      ohlcvError = true;
    }
  }
  const cg = token.coingeckoCoinId ? await getCoinMarket(token.coingeckoCoinId) : null;

  return (
    <>
      <h1 style={styles.title}>
        {token.symbol ? `${token.name} (${token.symbol})` : token.name}
      </h1>
      <p style={styles.sub}>
        Mint <code>{token.address}</code>
        {token.imageUrl ? (
          <>
            {" · "}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={token.imageUrl} alt="" width={20} height={20} style={{ verticalAlign: "middle" }} />
          </>
        ) : null}
      </p>

      <div style={styles.grid}>
        <div>
          <div style={styles.label}>Price (USD)</div>
          <div style={styles.big}>{fmtPrice(token.priceUsd)}</div>
        </div>
        <div>
          <div style={styles.label}>24h volume</div>
          <div style={styles.big}>{fmtUsd(token.volumeH24Usd)}</div>
        </div>
        <div>
          <div style={styles.label}>FDV</div>
          <div style={styles.big}>{fmtUsd(token.fdvUsd)}</div>
        </div>
        <div>
          <div style={styles.label}>Liquidity (reserves)</div>
          <div style={styles.big}>{fmtUsd(token.reserveUsd)}</div>
        </div>
      </div>

      {cg && (
        <div style={styles.cgBox}>
          <div style={styles.briefLabel}>CoinGecko market data ({cg.name})</div>
          <p style={styles.briefLine}>
            Market cap {fmtUsd(cg.marketCapUsd)} · 24h volume {fmtUsd(cg.volumeH24Usd)} ·
            24h {cg.changeH24Pct === null ? "—" : `${cg.changeH24Pct >= 0 ? "+" : ""}${cg.changeH24Pct.toFixed(1)}%`} ·
            ATH {fmtUsd(cg.athUsd)}
            {cg.athChangePct !== null ? ` (${cg.athChangePct.toFixed(1)}% from ATH)` : ""}
            {cg.homepage ? (
              <>
                {" · "}
                <a href={cg.homepage} style={styles.link} target="_blank" rel="noreferrer">
                  Website
                </a>
              </>
            ) : null}
          </p>
        </div>
      )}

      <h2 style={styles.h2}>Price — last {bars.length} days (top pool{topPool ? `, ${topPool.dex}` : ""})</h2>
      {ohlcvError ? (
        <p style={styles.warn}>Price history failed to load — stats above are still current.</p>
      ) : (
        <PriceChart bars={bars} />
      )}

      {topPool && (
        <>
          <h2 style={styles.h2}>Top pool</h2>
          <p style={styles.sub}>
            {topPool.name} · {topPool.dex} · price {fmtPrice(topPool.priceUsd)} ·
            24h {topPool.changeH24Pct === null ? "—" : `${topPool.changeH24Pct >= 0 ? "+" : ""}${topPool.changeH24Pct.toFixed(1)}%`} ·
            volume 24h {fmtUsd(topPool.volumeH24Usd)} · liquidity {fmtUsd(topPool.reserveUsd)} ·
            FDV {fmtUsd(topPool.fdvUsd)}
          </p>
        </>
      )}

      <RadarPaperPanel
        tokenAddress={token.address}
        tokenName={token.name}
        tokenSymbol={token.symbol}
        priceUsd={token.priceUsd}
      />

      <p style={styles.attr}>
        Data by <a href="https://www.coingecko.com/" style={styles.link}>CoinGecko</a> (GeckoTerminal
        API + CoinGecko API v3, free tier) · Chart: daily closes from GeckoTerminal OHLCV.
      </p>
    </>
  );
}

export default function RadarTokenPage({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  return (
    <main style={styles.main}>
      <p>
        <Link href="/radar" style={styles.link}>
          ← Long-Tail Radar
        </Link>{" "}
        ·{" "}
        <Link href="/" style={styles.link}>
          Prediction markets
        </Link>
      </p>
      <Suspense fallback={<p style={styles.sub}>Loading token data from CoinGecko…</p>}>
        <TokenDetail params={params} />
      </Suspense>
      <footer style={styles.footer}>
        Paper trades on this page are a local simulation (1,000 paper mUSDC
        starting cash). No wallet, no on-chain transaction, no real funds.
      </footer>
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
  muted: { color: "#6b7280", fontSize: 12, marginTop: 6 },
  error: { color: "#f87171", background: "#1f0a0a", padding: 12, borderRadius: 8 },
  warn: { color: "#fbbf24", background: "#1f1603", padding: 12, borderRadius: 8, marginTop: 12 },
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 16 },
  label: { color: "#9ca3af", fontSize: 12 },
  big: { fontSize: 26, fontWeight: 800, color: "#4ade80" },
  cgBox: {
    border: "1px solid #333",
    borderRadius: 12,
    padding: 16,
    marginTop: 24,
    background: "#0d0d0d",
  },
  briefLabel: { color: "#9ca3af", fontSize: 12, marginBottom: 4 },
  briefLine: { color: "#d1d5db", fontSize: 14, margin: "4px 0" },
  attr: { color: "#6b7280", fontSize: 12, marginTop: 16 },
  footer: { marginTop: 32, color: "#6b7280", fontSize: 12 },
};
