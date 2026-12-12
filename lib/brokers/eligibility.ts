import "server-only";
import { getRules, type Product } from "../people";
import { getSettings, type Settings } from "../settings";
import { lookupClient, type ElefinClient } from "./elefin";
import { lookupXmTrader, xmActivity, xmBalances, XM_MAX_DAYS, type XmActivity, type XmTrader } from "./xm";

/*
 * One eligibility engine for every product. Rules come from `eligibility_rules` (product + broker),
 * edited in /spaceship. The answer lists each rule with the person's own numbers, so the VIP bot
 * and the videos page can both show "what passed and what didn't".
 *
 *   found:false  → not under Yash Gupta's partner link (show the sign-up link)
 *   passed:false → under the link, but some rule failed
 */

export type RuleResult = { key: string; label: string; passed: boolean; actual: string };

export type ElefinCheck = { broker: "elefin"; found: false; raw: unknown } | { broker: "elefin"; found: true; client: ElefinClient; results: RuleResult[]; passed: boolean; lots: number; raw: unknown };
export type XmCheck = { broker: "xm"; found: false } | { broker: "xm"; found: true; trader: XmTrader; activity: XmActivity; balanceOk: boolean | null; results: RuleResult[]; passed: boolean; lots: number };

const n2 = (n: unknown) => Number(n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const daysSince = (iso: string | null | undefined) => (iso ? Math.floor((Date.now() - Date.parse(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z")) / 86_400_000) : null);

/** Applies an Elefin client's numbers to the rules of `product`. */
export async function elefinResults(product: Product, c: ElefinClient): Promise<RuleResult[]> {
  const rules = await getRules(product, "elefin");
  const out: RuleResult[] = [];
  const on = (k: string) => rules[k]?.active;
  const v = (k: string) => Number(rules[k]?.value ?? 0);
  if (on("require_affiliated")) out.push({ key: "require_affiliated", label: rules.require_affiliated.label, passed: !!c.affiliated, actual: c.affiliated ? "yes" : "no" });
  if (on("require_active")) out.push({ key: "require_active", label: rules.require_active.label, passed: c.status === "active", actual: c.status || "unknown" });
  if (on("min_deposit")) out.push({ key: "min_deposit", label: rules.min_deposit.label, passed: Number(c.funding?.deposits ?? 0) >= v("min_deposit"), actual: `$${n2(c.funding?.deposits)}` });
  if (on("min_net_deposit") && v("min_net_deposit") > 0)
    out.push({ key: "min_net_deposit", label: rules.min_net_deposit.label, passed: Number(c.funding?.net_deposit ?? 0) >= v("min_net_deposit"), actual: `$${n2(c.funding?.net_deposit)}` });
  if (on("min_balance")) out.push({ key: "min_balance", label: rules.min_balance.label, passed: Number(c.accounts?.balance ?? 0) >= v("min_balance"), actual: `$${n2(c.accounts?.balance)}` });
  if (on("min_lots")) out.push({ key: "min_lots", label: rules.min_lots.label, passed: Number(c.trading?.lots ?? 0) >= v("min_lots"), actual: `${n2(c.trading?.lots)} lots` });
  if (on("min_trades")) out.push({ key: "min_trades", label: rules.min_trades.label, passed: Number(c.trading?.trades ?? 0) >= v("min_trades"), actual: `${n2(c.trading?.trades)} trades` });
  if (on("last_trade_within_days")) {
    const d = daysSince(c.trading?.last_trade_at);
    out.push({ key: "last_trade_within_days", label: rules.last_trade_within_days.label, passed: d !== null && d <= v("last_trade_within_days"), actual: d === null ? "no trades" : `${d} days ago` });
  }
  return out;
}

export async function checkElefin(product: Product, email: string, settings?: Settings): Promise<ElefinCheck> {
  const s = settings ?? (await getSettings("broker.elefin."));
  const r = await lookupClient(email, s);
  if (!r.found) return { broker: "elefin", found: false, raw: r.raw };
  const results = await elefinResults(product, r.client);
  return { broker: "elefin", found: true, client: r.client, results, passed: results.every((x) => x.passed), lots: Number(r.client.trading?.lots ?? 0), raw: r.raw };
}

export async function checkXm(product: Product, loginId: string, settings?: Settings): Promise<XmCheck> {
  const s = settings ?? (await getSettings("broker.xm."));
  const trader = await lookupXmTrader(loginId, s);
  // "validated" is XM's affiliation flag: a non-validated account isn't under our partner link.
  if (!trader || !trader.validated) return { broker: "xm", found: false };
  const rules = await getRules(product, "xm");
  const results: RuleResult[] = [];
  if (rules.reject_archived?.active) results.push({ key: "reject_archived", label: rules.reject_archived.label, passed: !trader.archived, actual: trader.archived ? "archived" : "active" });
  let balanceOk: boolean | null = null;
  if (rules.require_balance?.active) {
    balanceOk = (await xmBalances([loginId], s))[loginId] ?? false;
    results.push({ key: "require_balance", label: rules.require_balance.label, passed: balanceOk, actual: balanceOk ? "above" : "below" });
  }
  let activity: XmActivity = { lastTradeAt: null, lots: 0, trades: 0 };
  const minLots = Number(rules.min_lots?.value ?? 0);
  if (rules.min_lots?.active && minLots > 0) {
    const days = Math.min(Math.max(1, Number(rules.lots_window_days?.value ?? 90)), XM_MAX_DAYS);
    activity = (await xmActivity([loginId], days, s))[loginId] ?? activity;
    results.push({ key: "min_lots", label: `At least ${n2(minLots)} lots traded in the last ${days} days`, passed: activity.lots >= minLots, actual: `${n2(activity.lots)} lots` });
  }
  return { broker: "xm", found: true, trader, activity, balanceOk, results, passed: results.every((x) => x.passed), lots: activity.lots };
}

/** First failed rule as one sentence, for short messages. */
export const firstFailure = (results: RuleResult[]) => {
  const f = results.find((r) => !r.passed);
  return f ? `${f.label} (yours: ${f.actual})` : null;
};
