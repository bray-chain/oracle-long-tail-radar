// Oracle — pm-AMM read layer (server-safe).
// Read-only client + price math. No signing, no keypair, no funds.
// Price: P = Phi((reserveNo - reserveYes) / lEff), lEff = lZero * sqrt(remainingSecs).
// Reserves / lZero are i80f48 fixed-point (use i80f48ToNumber from the SDK math).
import { Connection, PublicKey } from "@solana/web3.js";
import { PmAmmClient, priceFromReserves, i80f48ToNumber } from "@pm-amm/sdk";
import type { MarketAccount } from "@pm-amm/sdk";

export const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PM_AMM_PROGRAM_ID ??
    "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
export const USDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_MUSDC_MINT ??
    "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);
export const RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

export function getReadClient(): PmAmmClient {
  const connection = new Connection(RPC_URL, "confirmed");
  return PmAmmClient.readOnly(connection, PROGRAM_ID, USDC_MINT);
}

export function decodeName(name: number[] | Uint8Array): string {
  return Buffer.from(name).toString("utf8").replace(/\0+$/g, "");
}

/** YES price in [0,1] from a decoded market account. */
export function marketPrice(a: MarketAccount, nowSecs?: number): number {
  const now = nowSecs ?? Math.floor(Date.now() / 1000);
  const remaining = Math.max(Number(a.endTs) - now, 0);
  const x = i80f48ToNumber(a.reserveYes);
  const y = i80f48ToNumber(a.reserveNo);
  const lZero = i80f48ToNumber(a.lZero);
  const lEff = lZero * Math.sqrt(remaining);
  if (!isFinite(lEff) || lEff <= 0) return Number(a.initialPriceBps) / 10000;
  const p = priceFromReserves(x, y, lEff);
  return Math.min(0.9999, Math.max(0.0001, p));
}

export interface MarketView {
  marketId: string;
  pda: string;
  name: string;
  startTs: number;
  endTs: number;
  priceYes: number;
  initialPriceBps: number;
  resolved: boolean;
  winningSide: number;
  reserveYes: string;
  reserveNo: string;
}

export function toView(publicKey: PublicKey, a: MarketAccount): MarketView {
  return {
    marketId: a.marketId.toString(),
    pda: publicKey.toBase58(),
    name: decodeName(a.name),
    startTs: Number(a.startTs),
    endTs: Number(a.endTs),
    priceYes: marketPrice(a),
    initialPriceBps: a.initialPriceBps,
    resolved: a.resolved,
    winningSide: a.winningSide,
    reserveYes: a.reserveYes.toString(),
    reserveNo: a.reserveNo.toString(),
  };
}

// Tiny in-memory cache: devnet getProgramAccounts for ~2k markets takes seconds;
// pm-AMM guidance says poll >= 15s. Cache the list for 15s.
let listCache: { at: number; markets: MarketView[] } | null = null;

export async function fetchLiveMarkets(limit = 100): Promise<MarketView[]> {
  const now = Date.now();
  if (listCache && now - listCache.at < 15_000) return listCache.markets.slice(0, limit);
  const client = getReadClient();
  const all = await client.fetchAllMarkets(443);
  const nowSecs = Math.floor(now / 1000);
  const live = all
    .filter((m) => !m.account.resolved && Number(m.account.endTs) > nowSecs)
    .map((m) => toView(m.publicKey, m.account))
    .sort((a, b) => a.endTs - b.endTs);
  listCache = { at: now, markets: live };
  return live.slice(0, limit);
}

export async function fetchMarketById(marketId: string): Promise<MarketView | null> {
  const client = getReadClient();
  const pda = client.marketPda(BigInt(marketId));
  const a = await client.fetchMarket(pda);
  if (!a) return null;
  return toView(pda, a);
}
