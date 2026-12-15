// GET /api/radar/price?address=<solana mint>
// Current USD price for one radar token (GeckoTerminal, server-cached 60s).
// Used by /paper + /paper/leaderboard to value LONG token positions.
// No key, no funds, read-only.
import { NextResponse } from "next/server";
import { getTokenInfo } from "@/lib/coingecko";

export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
    return NextResponse.json({ error: "invalid address" }, { status: 400 });
  }
  try {
    const token = await getTokenInfo(address);
    if (!token || token.priceUsd === null) {
      return NextResponse.json({ error: "price unavailable" }, { status: 404 });
    }
    return NextResponse.json({
      address: token.address,
      symbol: token.symbol,
      name: token.name,
      priceUsd: token.priceUsd,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "upstream error" },
      { status: 502 }
    );
  }
}
