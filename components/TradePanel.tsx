// TradePanel — buy/sell YES/NO on a pm-AMM market from the browser.
// Burner wallet pattern (kit resmi pm-AMM): keypair dibuat di browser,
// disimpan di localStorage, didanai faucet devnet. Devnet only, dana test.
// NOTE 1 Des 2026: faucet pm-AMM saat ini memberi 1000 mUSDC tapi SOL-nya
// diskip (solSkipped=reserve — reserve SOL faucet kosong), jadi trade butuh
// SOL dari faucet lain sampai reserve itu terisi lagi. Panel menampilkan
// kondisi ini apa adanya.
"use client";

import { useCallback, useEffect, useState } from "react";
import { Buffer } from "buffer";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import * as anchor from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { FAUCET_URL, PROGRAM_ID, RPC_URL, USDC_MINT } from "@/lib/pmamm";
import { marketCurve, quoteSwap } from "@/lib/quote";
import type { MarketCurve, Quote, SwapDirection } from "@/lib/quote";

if (typeof window !== "undefined" && !(window as unknown as { Buffer?: unknown }).Buffer) {
  (window as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}

const LS_KEY = "oracle-burner-v1";

function loadOrCreateBurner(): Keypair {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
  } catch {
    // corrupt entry -> regenerate below
  }
  const kp = Keypair.generate();
  localStorage.setItem(LS_KEY, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

async function tokenBalance(
  connection: Connection,
  owner: PublicKey,
  mint: PublicKey
): Promise<bigint> {
  const res = await connection.getParsedTokenAccountsByOwner(owner, { mint });
  let total = BigInt(0);
  for (const { account } of res.value) {
    total += BigInt(account.data.parsed.info.tokenAmount.amount as string);
  }
  return total;
}

export default function TradePanel({ marketPda }: { marketPda: string }) {
  const [kp, setKp] = useState<Keypair | null>(null);
  const [sol, setSol] = useState<number | null>(null);
  const [musdc, setMusdc] = useState<number | null>(null);
  const [yes, setYes] = useState<number | null>(null);
  const [no, setNo] = useState<number | null>(null);
  const [amount, setAmount] = useState("5");
  const [curve, setCurve] = useState<MarketCurve | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [lastSig, setLastSig] = useState<string | null>(null);

  const refresh = useCallback(async (keypair: Keypair) => {
    const connection = new Connection(RPC_URL, "confirmed");
    const client = PmAmmClient.readOnly(connection, PROGRAM_ID, USDC_MINT);
    const pda = new PublicKey(marketPda);
    const [s, u, y, n, m] = await Promise.all([
      connection.getBalance(keypair.publicKey),
      tokenBalance(connection, keypair.publicKey, USDC_MINT),
      tokenBalance(connection, keypair.publicKey, client.yesMint(pda)),
      tokenBalance(connection, keypair.publicKey, client.noMint(pda)),
      client.fetchMarket(pda),
    ]);
    setSol(s / 1e9);
    setMusdc(Number(u) / 1e6);
    setYes(Number(y) / 1e6);
    setNo(Number(n) / 1e6);
    setCurve(m ? marketCurve(m) : null);
  }, [marketPda]);

  // Quote live untuk keempat arah dari jumlah yang dimasukkan (matematika
  // murni dari akun market — tanpa RPC per ketikan).
  const amountMicro = Math.floor(Number(amount) * 1e6);
  const quotes: Record<SwapDirection, Quote | null> = {
    usdcToYes: null,
    usdcToNo: null,
    yesToUsdc: null,
    noToUsdc: null,
  };
  if (curve && isFinite(amountMicro) && amountMicro > 0) {
    (Object.keys(quotes) as SwapDirection[]).forEach((d) => {
      quotes[d] = quoteSwap(curve, d, amountMicro);
    });
  }

  useEffect(() => {
    const keypair = loadOrCreateBurner();
    setKp(keypair);
    refresh(keypair).catch((e) =>
      setMsg(`Gagal baca saldo: ${e instanceof Error ? e.message : String(e)}`)
    );
  }, [refresh]);

  async function faucet() {
    if (!kp) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(FAUCET_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: kp.publicKey.toBase58() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg(`Faucet ditolak (${res.status}): ${body.error ?? "coba lagi nanti"}`);
      } else if (body.sol === 0) {
        setMsg(
          `Faucet: +${body.amount ?? 1000} mUSDC, tapi SOL diskip (reserve faucet kosong). ` +
            `Trade butuh SOL untuk fee — ambil dari faucet.solana.com dulu.`
        );
      } else {
        setMsg(`Faucet OK: +${body.amount} mUSDC + ${body.sol} SOL.`);
      }
      await refresh(kp);
    } catch (e) {
      setMsg(`Faucet gagal: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function trade(direction: SwapDirection) {
    if (!kp) return;
    const amt = Number(amount);
    if (!isFinite(amt) || amt <= 0) {
      setMsg("Jumlah harus angka > 0.");
      return;
    }
    // Quote akurat (fee 2% + slippage 1%) — minOutput dari quote, bukan 0.
    const q = quotes[direction];
    if (!q || !q.quotable) {
      setMsg(`Tidak bisa quote ${direction}: ${q?.reason ?? "market belum termuat"}.`);
      return;
    }
    setBusy(true);
    setMsg(null);
    setLastSig(null);
    try {
      const connection = new Connection(RPC_URL, "confirmed");
      const provider = new anchor.AnchorProvider(
        connection,
        new anchor.Wallet(kp),
        { commitment: "confirmed" }
      );
      const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
      const pda = new PublicKey(marketPda);
      const micro = Math.floor(amt * 1e6);
      const sig = await client.send.swap(pda, direction, micro, q.minOutputMicro);
      setLastSig(sig);
      setMsg(
        `Trade terkirim: ${direction} ${amt} (perkiraan terima ${(q.outputMicro / 1e6).toFixed(2)}, min ${(q.minOutputMicro / 1e6).toFixed(2)}).`
      );
      await refresh(kp);
    } catch (e) {
      setMsg(`Trade gagal: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const canTrade = sol !== null && sol >= 0.01 && musdc !== null;

  return (
    <section style={styles.box}>
      <h2 style={styles.h2}>Trade (devnet)</h2>
      <p style={styles.small}>
        Wallet burner (dibuat di browser ini):{" "}
        <code>{kp ? kp.publicKey.toBase58() : "…"}</code>
        <br />
        Saldo: SOL {sol === null ? "…" : sol.toFixed(4)} · mUSDC{" "}
        {musdc === null ? "…" : musdc.toFixed(2)} · YES {yes === null ? "…" : yes.toFixed(2)} ·
        NO {no === null ? "…" : no.toFixed(2)}
      </p>

      <div style={styles.row}>
        <button onClick={faucet} disabled={busy} style={styles.btn}>
          Ambil faucet (1000 mUSDC)
        </button>
        <button onClick={() => kp && refresh(kp)} disabled={busy} style={styles.btn}>
          Refresh saldo
        </button>
      </div>

      {sol !== null && sol < 0.01 && (
        <p style={styles.warn}>
          SOL kurang dari 0,01 — trade tidak bisa jalan (butuh SOL untuk fee). Faucet pm-AMM
          saat ini tidak memberi SOL (reserve kosong); ambil SOL di faucet.solana.com untuk
          alamat wallet di atas, lalu refresh.
        </p>
      )}

      <div style={styles.row}>
        <input
          type="number"
          min="0"
          step="1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          style={styles.input}
          aria-label="Jumlah"
        />
        <span style={styles.small}>mUSDC / token</span>
      </div>

      <div style={styles.quoteBox}>
        <div style={styles.small}>
          Quote live (fee 2% + slippage 1%)
          {curve ? ` — harga YES ${(curve.price * 100).toFixed(1)}%` : " — memuat market…"}
        </div>
        {(
          [
            ["usdcToYes", "Beli YES", "YES"],
            ["usdcToNo", "Beli NO", "NO"],
            ["yesToUsdc", "Jual YES", "mUSDC"],
            ["noToUsdc", "Jual NO", "mUSDC"],
          ] as const
        ).map(([dir, label, unit]) => {
          const q = quotes[dir];
          return (
            <div key={dir} style={styles.quoteRow}>
              <span>{label}</span>
              <span style={styles.quoteVal}>
                {!q
                  ? "…"
                  : !q.quotable
                    ? `tidak bisa di-quote (${q.reason})`
                    : `terima ~${(q.outputMicro / 1e6).toFixed(2)} ${unit} · harga ${q.effectivePrice.toFixed(4)} · impact ${(q.priceImpact * 100).toFixed(1)}% · min ${(q.minOutputMicro / 1e6).toFixed(2)}`}
              </span>
            </div>
          );
        })}
      </div>

      <div style={styles.row}>
        <button onClick={() => trade("usdcToYes")} disabled={busy || !canTrade} style={styles.buy}>
          Beli YES
        </button>
        <button onClick={() => trade("usdcToNo")} disabled={busy || !canTrade} style={styles.buy}>
          Beli NO
        </button>
        <button
          onClick={() => trade("yesToUsdc")}
          disabled={busy || !canTrade}
          style={styles.sell}
        >
          Jual YES
        </button>
        <button
          onClick={() => trade("noToUsdc")}
          disabled={busy || !canTrade}
          style={styles.sell}
        >
          Jual NO
        </button>
      </div>

      {msg && <p style={styles.msg}>{msg}</p>}
      {lastSig && (
        <p style={styles.small}>
          Tx:{" "}
          <a
            href={`https://solscan.io/tx/${lastSig}?cluster=devnet`}
            target="_blank"
            rel="noreferrer"
            style={styles.link}
          >
            {lastSig.slice(0, 20)}…
          </a>
        </p>
      )}
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  box: { border: "1px solid #333", borderRadius: 12, padding: 16, marginTop: 24 },
  h2: { margin: "0 0 8px", fontSize: 18 },
  small: { color: "#9ca3af", fontSize: 13, wordBreak: "break-all" },
  row: { display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap", alignItems: "center" },
  btn: {
    background: "#1f2937",
    color: "#e5e5e5",
    border: "1px solid #444",
    borderRadius: 8,
    padding: "8px 12px",
    cursor: "pointer",
  },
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
  warn: { color: "#fbbf24", background: "#1f1603", padding: 12, borderRadius: 8 },
  quoteBox: {
    border: "1px solid #222",
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
    background: "#0d0d0d",
  },
  quoteRow: {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    fontSize: 13,
    padding: "4px 0",
    borderTop: "1px solid #1a1a1a",
  },
  quoteVal: { color: "#9ca3af", textAlign: "right" },
  msg: { color: "#e5e5e5", background: "#111827", padding: 12, borderRadius: 8, wordBreak: "break-word" },
  link: { color: "#7dd3fc" },
};
