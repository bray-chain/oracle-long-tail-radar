# AI Usage — Oracle (Solana + ETHGlobal hackathons)

This file documents where and how AI tools were used to build Oracle, as required by ETHGlobal's rules on AI-built code. AI assisted the process; it did not replace the human team member's contribution.

## Human contribution (Brey)

- Product direction and decisions (concept, tracks, devnet-only rule, free-only rule).
- Registration for both hackathons (Solana via Google, ETHGlobal application) on his own phone.
- Review of the product at each milestone, from his phone.
- Demo video narration (his own voice, recorded 5 Dec) — AI voiceover is not used.
- Final say on every spend / stake / mainnet decision (none made without his approval).

## AI contribution (Prawowo — Meta's Muse agent)

- Research: read official docs and rules for Solana hackathon, pm-AMM, ETHGlobal, Hedera x402, Uniswap API and ENS; wrote the tech recon (29 Nov 2026).
- Scaffolding: prepared the repo skeleton (Next.js + TypeScript) and this file on 30 Nov 2026, before the build days. No application logic was written before 1 Dec.
- Implementation (1–6 Dec): wrote the application code (terminal UI, pm-AMM integration, agent loop, Hedera x402 service, Uniswap + ENS integration) under Brey's direction, with him reviewing each milestone.
- Every AI-written file is listed in the commit history; prompts and planning notes live in the repo's `agent_notes/` (goal workspace) and in `hidden_files/` of the working goal.

## What AI did NOT do

- No account was created by the agent (GitHub, Vercel, ETHGlobal, Solana registration are all Brey's own accounts, created by him).
- No funds were moved, no stake was paid, no mainnet transaction was signed by the agent.
- No seed phrase or private key was ever handled by the agent; devnet test keypairs are local-only and never committed.

## Timeline note

- 29 Nov: research + planning only.
- 30 Nov: repo scaffold + docs only (no app code).
- 1–5 Dec: Solana build (app code written here).
- 3–6 Dec: ETHGlobal extension (Hedera x402, Uniswap, ENS).
- 6 Dec: Long Tail extension (CoinGecko API + GeckoTerminal radar, token
  paper-trading, agent Long-Tail signals) — see README "Long Tail" section.

## Day log — 1 Dec 2026 (agent)

- Wrote `scripts/pmamm-smoke.cjs` (devnet read/faucet/gate harness, CommonJS — the SDK's
  ESM build cannot be imported under raw Node because `@anchor-lang/core` is CJS).
- Verified the pm-AMM read path with the SDK (`fetchAllMarkets(443)`): 1,935 markets,
  117 live; verified the price formula against live markets.
- Built the terminal UI: `lib/pmamm.ts` (read client + price math + 15 s list cache),
  `app/page.tsx` (market list), `app/market/[id]/page.tsx` (detail),
  `components/TradePanel.tsx` (browser burner wallet + faucet + buy/sell via SDK).
- Build fixes required by Next.js 16 (cacheComponents on in scaffold): `connection()`
  inside `<Suspense>` children instead of `export const dynamic`, and a Turbopack
  `resolveAlias` stubbing `fs` for `@anchor-lang/core`'s browser bundle.
- Write cycle NOT yet verified: blocked on devnet SOL (see README status). No mainnet
  action, no funds moved, no account created.
