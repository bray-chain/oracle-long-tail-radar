// Oracle day-1 gate: pm-AMM write cycle on Solana devnet.
// Usage: node scripts/pmamm-smoke.cjs <read|faucet|balances|gate>
//   read      — read-only: fetchAllMarkets(443), list live markets (no SOL needed)
//   faucet    — claim pm-AMM devnet faucet (1000 mUSDC + 0.2 SOL if reserve allows)
//   balances  — SOL + mUSDC + YES/NO balances of the devnet test wallet
//   gate      — FULL write cycle: faucet -> createMarket -> buy YES -> sell YES
//               (needs SOL for fees; exits BLOCKED with a clear message if SOL < 0.05)
// Devnet only. Test wallet keypair lives OUTSIDE the repo at
// ../hidden_files/devnet-wallet.json (chmod 600). Never commit or print it.
"use strict";

const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const anchor = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PM_AMM_PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
const USDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_MUSDC_MINT || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
const WALLET_PATH =
  process.env.DEVNET_KEYPAIR_PATH ||
  path.resolve(__dirname, "../../hidden_files/devnet-wallet.json");
const RESULT_PATH = path.resolve(__dirname, "../../hidden_files/gate-day1-result.json");

const connection = new Connection(RPC_URL, "confirmed");

function loadKeypair() {
  const secret = JSON.parse(fs.readFileSync(WALLET_PATH, "utf8"));
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

function decodeName(nameArr) {
  // MarketAccount.name is number[] (bytes); trim trailing zeros.
  return Buffer.from(nameArr).toString("utf8").replace(/\0+$/g, "");
}

async function tokenBalance(owner, mint) {
  const res = await connection.getParsedTokenAccountsByOwner(owner, { mint });
  let total = 0n;
  for (const { account } of res.value) {
    total += BigInt(account.data.parsed.info.tokenAmount.amount);
  }
  return total; // raw 6dp units
}

async function showBalances(kp, label) {
  const sol = await connection.getBalance(kp.publicKey);
  const musdc = await tokenBalance(kp.publicKey, USDC_MINT);
  console.log(
    `[${label}] SOL=${(Number(sol) / 1e9).toFixed(4)} mUSDC=${(Number(musdc) / 1e6).toFixed(2)}`
  );
  return { solLamports: sol, musdcRaw: musdc.toString() };
}

async function claimFaucet(pubkey) {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wallet: pubkey.toBase58() }),
  });
  const body = await res.json().catch(() => ({}));
  console.log("[faucet] HTTP", res.status, JSON.stringify(body));
  return body;
}

async function makeClient(kp) {
  const wallet = new anchor.Wallet(kp);
  const provider = new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
}

async function cmdRead() {
  const client = PmAmmClient.readOnly(connection, PROGRAM_ID, USDC_MINT);
  const markets = await client.fetchAllMarkets(443);
  const now = Math.floor(Date.now() / 1000);
  const live = markets.filter((m) => !m.account.resolved && Number(m.account.endTs) > now);
  console.log(`[read] total markets=${markets.length} live(unresolved, not expired)=${live.length}`);
  for (const m of live.slice(0, 10)) {
    const a = m.account;
    console.log(
      `  #${a.marketId} ${decodeName(a.name)} | endTs=${a.endTs} | reserveYes=${a.reserveYes.toString()} reserveNo=${a.reserveNo.toString()} | initBps=${a.initialPriceBps}`
    );
  }
  return { total: markets.length, live: live.length };
}

async function cmdGate() {
  const kp = loadKeypair();
  console.log("[gate] wallet:", kp.publicKey.toBase58());
  const result = { wallet: kp.publicKey.toBase58(), steps: {} };

  // Step 1: balances + faucet if needed
  let bal = await showBalances(kp, "start");
  result.steps.startBalances = bal;
  if (Number(bal.solLamports) < 0.05 * 1e9 || Number(bal.musdcRaw) < 50_000_000) {
    console.log("[gate] funding low -> claiming pm-AMM faucet...");
    const f = await claimFaucet(kp.publicKey);
    result.steps.faucet = f;
    await new Promise((r) => setTimeout(r, 5000));
    bal = await showBalances(kp, "after-faucet");
    result.steps.afterFaucetBalances = bal;
  }
  if (Number(bal.solLamports) < 0.05 * 1e9) {
    console.log(
      "[gate] BLOCKED: SOL balance too low for fees and faucet did not grant SOL " +
        "(pm-AMM faucet solSkipped=reserve; RPC requestAirdrop closed on devnet; " +
        "web faucets need captcha/Twitter). Need a browser faucet run for this wallet."
    );
    result.status = "BLOCKED_NO_SOL";
    fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2));
    console.log("[gate] result saved:", RESULT_PATH);
    process.exit(2);
  }
  if (Number(bal.musdcRaw) < 50_000_000) {
    console.log("[gate] BLOCKED: mUSDC < 50 after faucet.");
    result.status = "BLOCKED_NO_MUSDC";
    fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2));
    process.exit(2);
  }

  const client = await makeClient(kp);

  // Step 2: create market
  const marketName = "Oracle day-1 test: SOL above $200 by Dec 5?";
  console.log("[gate] creating market:", marketName);
  const created = await client.send.createMarket({
    name: marketName,
    durationSecs: 7 * 86400,
    initialPriceBps: 5000,
    depositUsdc: 25,
  });
  console.log("[gate] createMarket OK marketId=", created.marketId, "pda=", created.marketPda, "sig=", created.signature);
  result.steps.createMarket = created;
  const marketPda = new PublicKey(created.marketPda);

  // Step 3: read market state
  const m0 = await client.fetchMarket(marketPda);
  console.log(
    `[gate] market state: reserveYes=${m0.reserveYes.toString()} reserveNo=${m0.reserveNo.toString()} endTs=${m0.endTs} resolved=${m0.resolved}`
  );
  result.steps.marketAfterCreate = {
    reserveYes: m0.reserveYes.toString(),
    reserveNo: m0.reserveNo.toString(),
    endTs: m0.endTs.toString(),
  };

  // Step 4: buy YES with 5 mUSDC (minOut 0 = smoke test only; app code will quote properly)
  const buySig = await client.send.swap(marketPda, "usdcToYes", 5_000_000, 0);
  console.log("[gate] buy YES 5 mUSDC OK sig=", buySig);
  result.steps.buyYes = { signature: buySig, amountMicro: 5_000_000 };
  const yesMint = client.yesMint(marketPda);
  const yesBal = await tokenBalance(kp.publicKey, yesMint);
  console.log(`[gate] YES balance after buy: ${(Number(yesBal) / 1e6).toFixed(6)}`);
  result.steps.yesBalanceAfterBuy = yesBal.toString();
  if (yesBal === 0n) throw new Error("buy produced 0 YES tokens");

  // Step 5: sell ALL YES back to USDC
  const sellSig = await client.send.swap(marketPda, "yesToUsdc", Number(yesBal), 0);
  console.log("[gate] sell YES -> USDC OK sig=", sellSig);
  result.steps.sellYes = { signature: sellSig, amountMicro: yesBal.toString() };
  const yesBal2 = await tokenBalance(kp.publicKey, yesMint);
  const balEnd = await showBalances(kp, "end");
  result.steps.endBalances = balEnd;
  result.steps.yesBalanceAfterSell = yesBal2.toString();
  console.log(`[gate] YES balance after sell: ${(Number(yesBal2) / 1e6).toFixed(6)}`);

  result.status = "PASSED";
  fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2));
  console.log("[gate] WRITE CYCLE PASSED. result saved:", RESULT_PATH);
}

async function main() {
  const mode = process.argv[2] || "read";
  if (mode === "read") {
    await cmdRead();
  } else if (mode === "faucet") {
    const kp = loadKeypair();
    console.log("[faucet] wallet:", kp.publicKey.toBase58());
    await claimFaucet(kp.publicKey);
    await new Promise((r) => setTimeout(r, 5000));
    await showBalances(kp, "after-faucet");
  } else if (mode === "balances") {
    const kp = loadKeypair();
    console.log("[balances] wallet:", kp.publicKey.toBase58());
    await showBalances(kp, "now");
  } else if (mode === "gate") {
    await cmdGate();
  } else {
    console.error("unknown mode:", mode, "(read|faucet|balances|gate)");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("[FATAL]", e && e.message ? e.message : e);
  if (e && e.logs) console.error("program logs:", e.logs);
  process.exit(1);
});
