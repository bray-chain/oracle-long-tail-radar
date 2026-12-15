// Oracle — memuat snapshot baseline untuk sinyal "pergerakan terbaru".
// Snapshot ditulis oleh scripts/agent-verify.cjs ke
// oracle/data/baseline-snapshot.json (data devnet publik: id, nama, harga).
// Server-only (dipakai di server component). Mengembalikan null bila file
// tidak ada / rusak / lebih tua dari 48 jam — UI lalu menampilkan pesan
// "belum ada snapshot pembanding" (bukan angka karangan).
import fs from "fs";
import path from "path";
import type { PreviousSnapshot } from "./agent";

const MAX_AGE_SECS = 48 * 3600;

export function loadBaselineSnapshot(): PreviousSnapshot | null {
  try {
    const p = path.join(process.cwd(), "data", "baseline-snapshot.json");
    const raw = fs.readFileSync(p, "utf8");
    const data = JSON.parse(raw) as PreviousSnapshot;
    if (!data || typeof data.fetchedAt !== "number" || !Array.isArray(data.markets)) {
      return null;
    }
    const age = Math.floor(Date.now() / 1000) - data.fetchedAt;
    if (age > MAX_AGE_SECS || age < 0) return null;
    return data;
  } catch {
    return null;
  }
}
