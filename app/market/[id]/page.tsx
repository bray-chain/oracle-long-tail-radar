import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { fetchMarketById } from "@/lib/pmamm";
import { formatCountdown, formatEndDate, formatPct } from "@/lib/format";
import TradePanel from "@/components/TradePanel";
import PaperPanel from "@/components/PaperPanel";

async function MarketDetail({ params }: { params: Promise<{ id: string }> }) {
  // Dynamic at request time (inside <Suspense> so the shell still prerenders).
  await connection();
  const { id } = await params;
  let market: Awaited<ReturnType<typeof fetchMarketById>> = null;
  let error: string | null = null;
  try {
    market = await fetchMarketById(id);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  if (error) return <p style={styles.error}>Gagal memuat market: {error}</p>;
  if (!market) return <p style={styles.sub}>Market tidak ditemukan di devnet.</p>;

  return (
    <>
      <h1 style={styles.title}>{market.name}</h1>
      <div style={styles.grid}>
        <div>
          <div style={styles.label}>Harga YES</div>
          <div style={styles.big}>{formatPct(market.priceYes)}</div>
        </div>
        <div>
          <div style={styles.label}>Harga NO</div>
          <div style={styles.big}>{formatPct(1 - market.priceYes)}</div>
        </div>
        <div>
          <div style={styles.label}>Berakhir</div>
          <div style={styles.value}>
            {formatEndDate(market.endTs)} ({formatCountdown(market.endTs)})
          </div>
        </div>
        <div>
          <div style={styles.label}>Status</div>
          <div style={styles.value}>
            {market.resolved
              ? `Resolved — menang: ${market.winningSide === 1 ? "YES" : "NO"}`
              : "Live"}
          </div>
        </div>
      </div>

      <p style={styles.meta}>
        Market ID <code>{market.marketId}</code>
        <br />
        PDA <code>{market.pda}</code>
      </p>

      {!market.resolved && (
        <>
          <TradePanel marketPda={market.pda} />
          <PaperPanel
            marketPda={market.pda}
            marketId={market.marketId}
            marketName={market.name}
            priceYes={market.priceYes}
          />
        </>
      )}
      {market.resolved && (
        <p style={styles.sub}>
          Market sudah resolved — trade devnet &amp; paper ditutup untuk market ini.
        </p>
      )}
    </>
  );
}

export default function MarketPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main style={styles.main}>
      <p>
        <Link href="/" style={styles.link}>
          ← Semua pasar
        </Link>
      </p>
      <Suspense fallback={<p style={styles.sub}>Memuat market…</p>}>
        <MarketDetail params={params} />
      </Suspense>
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
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 },
  label: { color: "#9ca3af", fontSize: 12 },
  big: { fontSize: 32, fontWeight: 800, color: "#4ade80" },
  value: { fontSize: 16, marginTop: 4 },
  meta: { color: "#6b7280", fontSize: 12, wordBreak: "break-all" },
  sub: { color: "#9ca3af" },
  error: { color: "#f87171", background: "#1f0a0a", padding: 12, borderRadius: 8 },
};
