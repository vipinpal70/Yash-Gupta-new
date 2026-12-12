export const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n : 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const usd = (n: number, d = 2) => (n < 0 ? "−$" : "$") + fmt(Math.abs(n), d);
export const compact = (n: number) => Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** YYYY-MM-DD in UTC. */
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export function niceDate(v: string | Date | null | undefined) {
  if (!v) return "–";
  const d = typeof v === "string" ? new Date(v.length === 10 ? `${v}T00:00:00Z` : v.replace(" ", "T") + (v.includes("Z") || v.includes("+") ? "" : "Z")) : v;
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function maskEmail(email: string) {
  const [u, d] = email.split("@");
  if (!d) return email;
  return `${u.slice(0, 1)}${"*".repeat(Math.max(2, Math.min(6, u.length - 1)))}@${d}`;
}

/** "27 Nov 2026, 14:05" in UTC. */
export function niceDateTime(v: string | Date | null | undefined) {
  if (!v) return "–";
  const d = typeof v === "string" ? new Date(v.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? "" : "Z")) : v;
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
}

/** "3 min ago", "2 h ago", "5 d ago". */
export function ago(v: string | Date | null | undefined) {
  if (!v) return "–";
  const d = typeof v === "string" ? new Date(v.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? "" : "Z")) : v;
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (!Number.isFinite(s)) return "–";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return niceDate(d);
}
