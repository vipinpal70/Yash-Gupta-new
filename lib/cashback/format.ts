// Cashback display helpers shared by the website, Spaceship and the certificate (no server imports).

export const METHODS = {
  usdt_trc20: { label: "USDT · TRC20", network: "Tron", placeholder: "T…", pattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
  usdt_bep20: { label: "USDT · BEP20", network: "BNB Smart Chain", placeholder: "0x…", pattern: /^0x[0-9a-fA-F]{40}$/ },
} as const;
export type Method = keyof typeof METHODS;
export const isMethod = (v: unknown): v is Method => typeof v === "string" && v in METHODS;

export const PAYOUT_STATUS: Record<string, string> = { pending: "Pending", success: "Paid", reject: "Rejected", cancelled: "Cancelled" };

export const TX_LABEL: Record<string, string> = {
  add: "Trading cashback",
  refer: "Referral bonus",
  audit: "Correction",
  withdraw: "Payout requested",
  refund: "Payout returned",
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** "$1,234.56" (negative: "−$1.20"). */
export function usd(v: unknown, digits = 2) {
  const x = n(v);
  return (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** "₹1,02,345" with fewer decimals as the number grows (as on the DWP certificate). */
export function inr(v: unknown) {
  const x = n(v);
  const len = Math.abs(Math.trunc(x)).toString().length;
  const d = len === 1 ? 2 : len === 2 ? 1 : 0;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: d, maximumFractionDigits: d }).format(x);
}

export const pct = (v: unknown) => `${n(v).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
export const lots = (v: unknown) => n(v).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** "TQx4…9fVb" */
export const maskAddress = (a: string) => (a.length > 12 ? `${a.slice(0, 5)}…${a.slice(-4)}` : a);
