import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { fetchLiveMarkets } from "@/lib/pmamm";
import { buildBrief, buildLongTailBrief } from "@/lib/agent";
import { getTrendingPools } from "@/lib/coingecko";
import { loadBaselineSnapshot } from "@/lib/agent-snapshot";
import { formatCountdown, formatEndDate, formatPct } from "@/lib/format";

async function RadarAgentSection() {
  // Long-Tail signals from CoinGecko/GeckoTerminal (new 6 Dec 2026).
  // Separate Suspense boundary: a CoinGecko failure must not block the
  // devnet markets below, and vice versa.
  await connection();
  let brief: Awaited<ReturnType<typeof buildLongTailBrief>> | null = null;
  let error: string | null = null;
  try {
    const pools = await getTrendingPools();
    brief = buildLongTailBrief(pools);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  return (
    <section style={styles.briefBox}>
      <h2 style={styles.briefTitle}>Long-Tail Radar — agent signals (CoinGecko)</h2>
      {error ? (
        <p style={styles.briefLine}>
          CoinGecko data unavailable right now ({error}) —{" "}
          <Link href="/radar" style={styles.link}>
            open the radar →
          </Link>
        </p>
      ) : brief ? (
        <>
          {brief.lines.map((l) => (
            <p key={l} style={styles.briefLine}>
              {l}
            </p>
          ))}
          <div style={styles.briefGrid}>
            <div>
              <div style={styles.briefLabel}>
                Volume surge (≥3× median volume + ≥p90 move)
              </div>
              {brief.volumeSurge.length === 0 ? (
                <p style={styles.briefLine}>None right now.</p>
              ) : (
                brief.volumeSurge.map((m) => (
                  <div key={m.address} style={styles.briefRow}>
                    <Link href={`/radar/${m.baseAddress}`} style={styles.link}>
                      {m.baseSymbol || m.name}
                    </Link>{" "}
                    <span style={{ color: "#4ade80" }}>
                      +{(m.changeH24Pct ?? 0).toFixed(1)}%
                    </span>{" "}
                    <span style={styles.briefMuted}>
                      · ${(m.volumeH24Usd / 1000).toFixed(0)}k vol 24h
                    </span>
                  </div>
                ))
              )}
            </div>
            <div>
              <div style={styles.briefLabel}>New pools (&lt;24h) with strong early volume</div>
              {brief.freshStrong.length === 0 ? (
                <p style={styles.briefLine}>None right now.</p>
              ) : (
                brief.freshStrong.map((m) => (
                  <div key={m.address} style={styles.briefRow}>
                    <Link href={`/radar/${m.baseAddress}`} style={styles.link}>
                      {m.baseSymbol || m.name}
                    </Link>{" "}
                    <span style={styles.briefMuted}>
                      ${(m.volumeH24Usd / 1000).toFixed(0)}k vol 24h
                    </span>
                  </div>
                ))
              )}
            </div>
            <div>
              <div style={styles.briefLabel}>Top gainers 24h</div>
              {brief.topGainers.map((m) => (
                <div key={m.address} style={styles.briefRow}>
                  <Link href={`/radar/${m.baseAddress}`} style={styles.link}>
                    {m.baseSymbol || m.name}
                  </Link>{" "}
                  <span style={{ color: "#4ade80" }}>
                    +{(m.changeH24Pct ?? 0).toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
          <p style={styles.briefNote}>
            Thresholds are computed from the fetched pool set (median volume,
            p90 move) — see lib/agent.ts. Data by{" "}
            <a href="https://www.coingecko.com/" style={styles.link}>
              CoinGecko
            </a>
            .{" "}
            <Link href="/radar" style={styles.link}>
              Open Long-Tail Radar →
            </Link>
          </p>
        </>
      ) : null}
    </section>
  );
}

async function MarketList() {
  // Dynamic at request time (inside <Suspense> so the shell still prerenders).
  await connection();
  let markets: Awaited<ReturnType<typeof fetchLiveMarkets>> = [];
  let error: string | null = null;
  try {
    // Ambil SEMUA market live (~118 saat ini): ringkasan agen harus dihitung
    // dari set lengkap, bukan 100 pertama (yang terurut by expiry — bias ke
    // pasar yang hampir berakhir, median |delta| jadi 4,5 bukan 2,7).
    markets = await fetchLiveMarkets(200);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  if (error) {
    return (
      <p style={styles.error}>
        Gagal memuat market devnet: {error} — coba refresh beberapa detik lagi (RPC devnet
        publik kadang rate-limited).
      </p>
    );
  }

  if (markets.length === 0) return <p style={styles.sub}>Tidak ada pasar live saat ini.</p>;

  const previous = loadBaselineSnapshot();
  const brief = buildBrief(markets, { previous });

  const signalSection = (
    label: string,
    rows: React.ReactNode,
    note?: string
  ) => (
    <div>
      <div style={styles.briefLabel}>{label}</div>
      {rows}
      {note ? <p style={styles.briefNote}>{note}</p> : null}
    </div>
  );

  return (
    <>
      <section style={styles.briefBox}>
        <h2 style={styles.briefTitle}>Ringkasan Agen (read-only)</h2>
        {brief.lines.map((l) => (
          <p key={l} style={styles.briefLine}>
            {l}
          </p>
        ))}
        <div style={styles.briefGrid}>
          {signalSection(
            "Pergerakan abnormal (≥20 poin vs harga awal)",
            brief.abnormal.length === 0 ? (
              <p style={styles.briefLine}>Tidak ada.</p>
            ) : (
              brief.abnormal.map((m) => (
                <div key={m.marketId} style={styles.briefRow}>
                  <Link href={`/market/${m.marketId}`} style={styles.link}>
                    {m.name}
                  </Link>{" "}
                  <span style={{ color: m.delta >= 0 ? "#4ade80" : "#f87171" }}>
                    {m.delta >= 0 ? "+" : ""}
                    {(m.delta * 100).toFixed(1)} poin
                  </span>
                </div>
              ))
            ),
            `${brief.stats.abnormalCount} pasar lolos ambang.`
          )}
          {signalSection(
            "Hampir pasti (harga ≥90% / ≤10%)",
            brief.extreme.length === 0 ? (
              <p style={styles.briefLine}>Tidak ada.</p>
            ) : (
              brief.extreme.map((m) => (
                <div key={m.marketId} style={styles.briefRow}>
                  <Link href={`/market/${m.marketId}`} style={styles.link}>
                    {m.name}
                  </Link>{" "}
                  <span style={styles.briefMuted}>{formatPct(m.priceYes)} YES</span>
                </div>
              ))
            ),
            `${brief.stats.extremeCount} pasar.`
          )}
          {signalSection(
            "Baru bergerak (<24 jam, ≥5 poin)",
            brief.freshMovers.length === 0 ? (
              <p style={styles.briefLine}>Tidak ada.</p>
            ) : (
              brief.freshMovers.map((m) => (
                <div key={m.marketId} style={styles.briefRow}>
                  <Link href={`/market/${m.marketId}`} style={styles.link}>
                    {m.name}
                  </Link>{" "}
                  <span style={{ color: m.delta >= 0 ? "#4ade80" : "#f87171" }}>
                    {m.delta >= 0 ? "+" : ""}
                    {(m.delta * 100).toFixed(1)} poin
                  </span>
                </div>
              ))
            )
          )}
          {signalSection(
            "Mendekati akhir + bergerak (≤24 jam, ≥15 poin)",
            brief.expiryConvergence.length === 0 ? (
              <p style={styles.briefLine}>Tidak ada.</p>
            ) : (
              brief.expiryConvergence.map((m) => (
                <div key={m.marketId} style={styles.briefRow}>
                  <Link href={`/market/${m.marketId}`} style={styles.link}>
                    {m.name}
                  </Link>{" "}
                  <span style={styles.briefMuted}>
                    {formatPct(m.priceYes)} YES · {formatCountdown(m.endTs)}
                  </span>
                </div>
              ))
            ),
            "Harga mengerucut ke 0/1 menjelang akhir (efek waktu)."
          )}
          {signalSection(
            "Bergerak besar sejak snapshot",
            brief.recentWindowMins === null ? (
              <p style={styles.briefLine}>Belum ada snapshot pembanding.</p>
            ) : brief.recentMovers.length === 0 ? (
              <p style={styles.briefLine}>Tidak ada yang bergerak ≥1 poin.</p>
            ) : (
              brief.recentMovers.map((m) => (
                <div key={m.marketId} style={styles.briefRow}>
                  <Link href={`/market/${m.marketId}`} style={styles.link}>
                    {m.name}
                  </Link>{" "}
                  <span style={{ color: m.deltaPoints >= 0 ? "#4ade80" : "#f87171" }}>
                    {m.deltaPoints >= 0 ? "+" : ""}
                    {m.deltaPoints.toFixed(1)} poin
                  </span>{" "}
                  <span style={styles.briefMuted}>
                    ({m.ratePerHour >= 0 ? "+" : ""}
                    {m.ratePerHour.toFixed(1)} poin/jam)
                  </span>
                </div>
              ))
            ),
            brief.recentWindowMins === null
              ? "Jalankan scripts/agent-verify.cjs untuk membuat baseline."
              : `Dibandingkan snapshot ${brief.recentWindowMins.toFixed(0)} mnt lalu.`
          )}
          <div>
            <div style={styles.briefLabel}>Top movers</div>
            {brief.topMovers.map((m) => (
              <div key={m.marketId} style={styles.briefRow}>
                <Link href={`/market/${m.marketId}`} style={styles.link}>
                  {m.name}
                </Link>{" "}
                <span style={{ color: m.delta >= 0 ? "#4ade80" : "#f87171" }}>
                  {m.delta >= 0 ? "+" : ""}
                  {(m.delta * 100).toFixed(1)} poin
                </span>
              </div>
            ))}
          </div>
          <div>
            <div style={styles.briefLabel}>Berakhir &lt; 24 jam</div>
            {brief.expiringSoon.length === 0 ? (
              <p style={styles.briefLine}>Tidak ada.</p>
            ) : (
              brief.expiringSoon.map((m) => (
                <div key={m.marketId} style={styles.briefRow}>
                  <Link href={`/market/${m.marketId}`} style={styles.link}>
                    {m.name}
                  </Link>{" "}
                  <span style={styles.briefMuted}>{formatCountdown(m.endTs)}</span>
                </div>
              ))
            )}
          </div>
          <div>
            <div style={styles.briefLabel}>Market terbaru</div>
            {brief.newest.map((m) => (
              <div key={m.marketId} style={styles.briefRow}>
                <Link href={`/market/${m.marketId}`} style={styles.link}>
                  {m.name}
                </Link>{" "}
                <span style={styles.briefMuted}>{formatPct(m.priceYes)} YES</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <table style={styles.table}>
      <thead>
        <tr>
          <th style={styles.th}>Pasar</th>
          <th style={styles.th}>YES</th>
          <th style={styles.th}>Berakhir</th>
        </tr>
      </thead>
      <tbody>
        {markets.map((m) => (
          <tr key={m.marketId} style={styles.tr}>
            <td style={styles.td}>
              <Link href={`/market/${m.marketId}`} style={styles.link}>
                {m.name}
              </Link>
            </td>
            <td style={{ ...styles.td, ...styles.yes }}>{formatPct(m.priceYes)}</td>
            <td style={styles.td}>
              {formatEndDate(m.endTs)} ({formatCountdown(m.endTs)})
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </>
  );
}

export default function Home() {
  return (
    <main style={styles.main}>
      <header style={styles.header}>
        <h1 style={styles.title}>ORACLE</h1>
        <p style={styles.sub}>
          Terminal prediction market Solana — pm-AMM PREDICT, devnet. Harga live dari chain.
        </p>
        <p style={styles.sub}>
          <Link href="/paper" style={styles.link}>
            Portofolio Paper →
          </Link>{" "}
          ·{" "}
          <Link href="/paper/leaderboard" style={styles.link}>
            Leaderboard Paper →
          </Link>{" "}
          ·{" "}
          <Link href="/radar" style={styles.link}>
            Long-Tail Radar →
          </Link>
        </p>
      </header>

      <Suspense fallback={<p style={styles.sub}>Memuat sinyal long-tail CoinGecko…</p>}>
        <RadarAgentSection />
      </Suspense>

      <Suspense fallback={<p style={styles.sub}>Memuat pasar devnet…</p>}>
        <MarketList />
      </Suspense>

      <footer style={styles.footer}>
        Devnet only — dana test (mUSDC). Program pm-AMM{" "}
        <code>GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y</code>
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
  header: { marginBottom: 24 },
  title: { fontSize: 32, letterSpacing: 4, margin: 0 },
  sub: { color: "#9ca3af", margin: "8px 0 0" },
  error: { color: "#f87171", background: "#1f0a0a", padding: 12, borderRadius: 8 },
  table: { width: "100%", borderCollapse: "collapse" },
  th: { textAlign: "left", color: "#9ca3af", borderBottom: "1px solid #333", padding: "8px" },
  tr: { borderBottom: "1px solid #222" },
  td: { padding: "10px 8px", verticalAlign: "top" },
  link: { color: "#7dd3fc", textDecoration: "none" },
  yes: { color: "#4ade80", fontWeight: 700, whiteSpace: "nowrap" },
  footer: { marginTop: 32, color: "#6b7280", fontSize: 12 },
  briefBox: {
    border: "1px solid #333",
    borderRadius: 12,
    padding: 16,
    marginBottom: 24,
    background: "#0d0d0d",
  },
  briefTitle: { margin: "0 0 8px", fontSize: 16 },
  briefLine: { color: "#d1d5db", fontSize: 14, margin: "4px 0" },
  briefNote: { color: "#6b7280", fontSize: 12, margin: "2px 0 0" },
  briefGrid: { display: "grid", gridTemplateColumns: "1fr", gap: 12, marginTop: 12 },
  briefLabel: { color: "#9ca3af", fontSize: 12, marginBottom: 4 },
  briefRow: { fontSize: 13, padding: "3px 0", borderTop: "1px solid #1a1a1a" },
  briefMuted: { color: "#6b7280" },
};
