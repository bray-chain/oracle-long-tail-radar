export function formatCountdown(endTs: number): string {
  const s = Math.max(0, endTs - Math.floor(Date.now() / 1000));
  if (s <= 0) return "Berakhir";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}h ${h}j lagi`;
  if (h > 0) return `${h}j ${m}m lagi`;
  return `${m}m lagi`;
}

export function formatEndDate(endTs: number): string {
  return new Date(endTs * 1000).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatPct(p: number): string {
  return `${(p * 100).toFixed(1)}%`;
}
