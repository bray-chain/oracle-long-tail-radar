# Oracle — AI prediction-market & perps terminal on Solana

One core product for two hackathons:

- **Solana Perps & Prediction Markets Hackathon** (1–5 Dec 2026, $101,000 pool; 1st $50,000) — main track + PREDICT pm-AMM bounty ($1,000).
- **ETHGlobal Agentic Markets** (3–10 Dec 2026, $25,000 pool: Hedera + Uniswap + ENS) — same product extended with Hedera x402, Uniswap API and ENS identity.

## What it is

A terminal for Solana prediction markets (YES/NO) built on **pm-AMM PREDICT** (`@pm-amm/sdk`, program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), plus an AI agent that reads markets, explains price moves, and runs paper-trading strategies with a leaderboard. Devnet first; no real funds.

> "Don't rebuild the AMM. It's done. Start from the SDK and ship a product." — Spark / pm-AMM team

## Stack

- Next.js + React + TypeScript (App Router), deployed on Vercel Hobby
- Solana: `@pm-amm/sdk` 0.2.0, `@solana/web3.js`, `@anchor-lang/core`, `@solana/spl-token`
- RPC: OrbitFlare (hackathon Developer upgrade) + Helius free as fallback; public devnet as last resort
- ETHGlobal extension (3–6 Dec): `@x402/hedera` + Blocky402 facilitator (Hedera testnet), Uniswap Trading API, ENS on Sepolia

## Run it (devnet)

```bash
npm install
cp .env.example .env.local   # fill RPC + devnet keypair paths; never commit .env.local
npm run dev
```

Devnet faucet for test funds: `POST https://pm-amm-devnet.vercel.app/api/faucet` with your wallet pubkey → 1,000 mUSDC + 0.2 SOL (1 claim/wallet/hour).

## Long Tail — what was built since 1 Dec (CoinGecko API Hackathon on Solana)

Oracle entered the **Long Tail** hackathon (CoinGecko API × Superteam,
1–15 Dec 2026) in the **Trading & Financial Markets** track with a new,
clearly separate feature built **6 Dec 2026**: **Long-Tail Radar**.
Everything below is new code in new files/routes; the 1–5 Dec terminal,
agent, paper-trading and leaderboard are unchanged in behaviour.

- **Long-Tail Radar (`/radar`)** — trending Solana pools, top gainers/losers
  24h, and newest pools, with minimum-liquidity / minimum-volume filters.
  Each row shows token name/symbol, price, 24h change, volume, liquidity,
  FDV and pool age, and links to the token detail page.
- **Token detail (`/radar/[address]`)** — price chart from daily OHLCV
  (SVG, no chart dependency), market stats, top pool, and CoinGecko market
  data when the token has a CoinGecko coin id.
- **Paper-trade long-tail tokens** — the existing paper-trading system
  (1,000 paper mUSDC starting cash, localStorage) now supports LONG
  positions in radar tokens at the CoinGecko price. P&L is valued live on
  `/paper` and flows into the `/paper/leaderboard` ranking — same
  portfolios, same rules, no on-chain transaction, no real funds.
- **Agent: Long-Tail signals** — a new section in the homepage agent brief
  (`lib/agent.ts` `buildLongTailBrief`): volume-surge pools and new pools
  with strong early volume. Thresholds are **computed from the fetched
  pool set at runtime** (median 24h volume, p90 of |24h move|), not guessed;
  live probe 6 Dec ~15:45 WIB: 20 trending pools, median 24h volume
  $1.1M, p90 |24h move| 624%, surge floor $3.3M volume + 624% move
  (0 pools qualified that minute — the agent says so honestly), 2 fresh
  strong pools, top gainer FEPE +734.9%.
- **Data layer (`lib/coingecko.ts`)** — server-side only, aggressive 60 s
  caching (in-memory + Next fetch revalidate) so the free tiers are never
  hammered: a radar render makes 2–3 upstream calls at most, then serves
  cache. Unit tests: `scripts/radar-unit-test.mjs` (parsing, filters,
  thresholds, token paper-trades, cache TTL); live probe:
  `scripts/radar-probe.mjs`.

### How CoinGecko API is used

- **GeckoTerminal API** (`https://api.geckoterminal.com/api/v2`, no key,
  free) — the radar's workhorse: `GET /networks/solana/trending_pools`,
  `/new_pools`, `/tokens/{address}`, `/tokens/{address}/pools`, and
  `/pools/{address}/ohlcv/day`. Every number on `/radar` and
  `/radar/[address]` comes from these endpoints.
- **CoinGecko API v3** (`https://api.coingecko.com/api/v3`, key optional) —
  SOL USD price (`/simple/price`) shown on the radar, and per-coin market
  data (`/coins/{id}`: market cap, volume, 24h change, ATH) on token detail
  pages when the token has a `coingecko_coin_id`. Without a key it runs
  keyless (~5 calls/min) behind the same 60 s cache; with
  `COINGECKO_API_KEY` set it sends `x-cg-demo-api-key` (or
  `x-cg-pro-api-key` + pro base URL when `COINGECKO_API_KEY_TYPE=pro`).
  No key is ever hard-coded or committed — see `.env.example`.
- **Attribution**: every view that shows CoinGecko data carries
  "Data by CoinGecko" with a link to coingecko.com (radar table footer,
  token detail footer, homepage agent section).

### How Solana is used

- The radar lists **Solana** pools and tokens only (GeckoTerminal
  `networks/solana`); token detail pages use Solana mint addresses, and
  paper trades are denominated in the same paper mUSDC as the Solana
  devnet prediction markets.
- The rest of Oracle is unchanged: prediction markets run on the pm-AMM
  PREDICT program on **Solana devnet** (program
  `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, mUSDC mint
  `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`), read via
  `@pm-amm/sdk`; paper trading is a local simulation, never on-chain.
- Devnet only, free only, no real funds: the radar adds no wallet
  connection, no signing, and no mainnet interaction.

### Screenshots / demo (to add before submit)

- [ ] `/radar` — trending pools table (screenshot)
- [ ] `/radar/[address]` — token detail + price chart + paper-trade panel (screenshot)
- [ ] Homepage — Long-Tail agent signals section (screenshot)
- [ ] Demo video (max 3 min) — to be recorded before the 16 Dec 06:59 WIB deadline

## Project status

- 30 Nov 2026 — repo scaffold prepared (Next.js + TS, deps pinned, README + AI_USAGE.md). No application code yet; app code is written 1–5 Dec per the build plan.
- 1 Dec — Solana day 1 (see `../hidden_files/day1-report-2026-12-01.md`):
  - Read path verified via SDK: 1,935 devnet markets, 117 live; price formula verified (fresh 50% market prices at 0.5000).
  - Terminal UI built: market list + market detail + TradePanel (browser burner wallet, faucet + buy/sell YES/NO). `npm run build` passes; smoke-tested with `next start` serving real devnet data.
  - ⚠️ Write cycle BLOCKED on devnet SOL: pm-AMM faucet grants 1,000 mUSDC but skips SOL (`solSkipped=reserve` — faucet SOL reserve empty); RPC `requestAirdrop` closed on devnet; web faucets need captcha/Twitter. Gate script ready (`scripts/pmamm-smoke.cjs gate`) — rerun once the test wallet has SOL. Test wallet: `../hidden_files/devnet-wallet.json` (never commit).
- 1 Dec — Solana day 2 (see `../hidden_files/day2-report-2026-12-01.md`):
  - Quoting akurat: `lib/quote.ts` (`estimateSwapOutput` SDK + reserve aktif + fee 2% + slippage 1%). Temuan: reserve mentah memberi quote absurd; reserve = kurva + offset C (Cx==Cy persis). `scripts/quote-verify.cjs`: 5/5 check PASS di 10 market live (harga trade kecil = harga read-path <0,5%; round-trip ~96%; invers sell <0,1%). TradePanel kini menampilkan quote live 4 arah dan memakai minOutput quote (bukan 0).
  - Paper-trading: `lib/paper.ts` + `PaperPanel` + halaman `/paper` — kas awal 1.000 paper mUSDC, posisi + P&L live + riwayat, reset. Semua simulasi lokal (localStorage), tanpa on-chain.
  - Agen v0 read-only: `lib/agent.ts` — top movers, market terbaru, berakhir <24 jam; tampil di homepage sebagai "Ringkasan Agen". Tanpa trade, tanpa on-chain.
  - `npm run build` lolos; smoke `next start` (port 3102): homepage + `/paper` + detail market menampilkan data devnet asli (113 live saat dicek).
  - Gate write cycle MASIH TERBLOKIR (tanpa SOL) — bukan tugas hari-2; tunggu Brey klik captcha faucet pagi hari.
- 1 Dec — Solana day 3 (see `../hidden_files/day3-report-2026-12-01.md`):
  - Agen v1 read-only: `lib/agent.ts` — pergerakan abnormal (≥20 poin, ~p90), konsensus ekstrem (≥90%/≤10%), pasar baru bergerak (<24 jam, ≥5 poin), konvergensi menjelang akhir (<24 jam, ≥15 poin), bergerak besar sejak snapshot (≥1 poin & ≥2 poin/jam, baseline `data/baseline-snapshot.json`). Ambang diukur dari distribusi devnet live (119 market: median 2,7 poin, p90 18,8). Unit test 32/32 PASS; harness verifikasi 9/9 PASS (menangkap mover asli −26,1 poin). Tampil di homepage (7 seksi sinyal).
  - Perbaikan dari pengujian: jumlah "berakhir <24 jam" kini total sebenarnya (bukan batas tampil 5); delta dibulatkan ke 0,01 poin (artefak float); homepage ambil semua ~119 live (bukan 100 pertama yang bias).
  - `npm run build` lolos; smoke `next start`: homepage menampilkan data devnet asli (119 live, median 2,7 poin).
  - Gate write cycle MASIH TERBLOKIR (tanpa SOL) — bukan tugas hari-3; tunggu Brey klik captcha faucet pagi hari.
- 1 Dec — Solana day 4 CORE, dikerjakan lebih awal (see `../hidden_files/day4-core-report-2026-12-01.md`):
  - Leaderboard paper-trading: multi-portofolio lokal (localStorage) — buat/ganti-nama/hapus/aktifkan, peringkat ekuitas + P&L + P&L% di `/paper/leaderboard`; semua portofolio mulai 1.000 paper mUSDC; diberi label jelas "simulasi lokal, bukan trader sungguhan". Unit test 49/49 PASS (penilaian + peringkat + migrasi kunci lama). Migrasi: kunci tunggal lama `oracle-paper-v1` diimpor otomatis jadi "Portofolio utama" (1 bug migrasi ditemukan & diperbaiki pengujian).
  - Polish: loading state di /paper + leaderboard; peringatan harga basi di /paper, leaderboard, PaperPanel; catatan market resolved; formatCountdown "Berakhir" untuk market lewat; link Leaderboard di homepage + /paper + PaperPanel.
  - `npm run build` lolos; smoke `next start`: homepage menampilkan data devnet asli + link baru; shell /paper dan /paper/leaderboard menampilkan label jujur + loading state.
  - Gate write cycle MASIH TERBLOKIR (tanpa SOL) — bukan tugas hari-4; tunggu Brey.
- 3 Dec — Uniswap API + ENS; Hedera x402 leg begins (leaderboard + polish sudah selesai 1 Des).
- 4 Dec — Uniswap + ENS (lanjutan bila perlu).
- 5 Dec — demo video (human narration), submit Solana (deadline 6 Dec 04:00 WIB).
- 6 Dec — submit ETHGlobal (deadline 6 Dec 17:00 UTC).
- 6 Dec — **Long Tail (CoinGecko API × Superteam, Trading & Financial
  Markets track)**: Long-Tail Radar built — `/radar` + `/radar/[address]` +
  token paper-trading + agent Long-Tail signals + `lib/coingecko.ts`
  (see "Long Tail — what was built since 1 Dec" above). `npm run build`
  passes; smoke-tested with `next start` serving real GeckoTerminal data.
  NOT submitted yet (deadline 16 Dec 06:59 WIB); no repo made public, no
  demo video/screenshots yet — see the checklist in that section.

## Docs

- `AI_USAGE.md` — where and how AI tools were used (required by ETHGlobal).
- `FEEDBACK.md` — Uniswap API experience (required for the Uniswap track; added 4–5 Dec).
- Tech recon: `../taskmarket-free-bounty-hunt/hidden_files/hackathon-tech-recon-2026-11-29.md`

## Rules

- Free only: no real funds, no paid credits, no stakes without the human's explicit go-ahead.
- Devnet only unless the human approves otherwise.
- Never commit `.env*` or keys. Never share seed phrases / private keys.
