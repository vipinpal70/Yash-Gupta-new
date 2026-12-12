import "server-only";
import type { RuleResult } from "../brokers/eligibility";
import { parseJson, rows } from "../db";
import { BROKERS, getBrokerAccounts, type Access, type Broker, type Person, type Product } from "../people";
import type { Settings } from "../settings";
import { signupUrl } from "./config";
import { PRODUCT_LABEL, PRODUCTS } from "./eligibility";

/*
 * Read-only picture of a member for "My account" and /exclusive, from the database only (no broker calls):
 * product_access (the verdict of the last refreshAccess) + the latest verification_checks per account and
 * product (which rules passed, with the member's own numbers).
 */

export type Hint = { kind: "connect" | "signup" | "trade" | "kyc" | "support" | "refresh" | "rule"; text: string; url?: string | null; broker?: Broker | null };

export type AccountProduct = { passed: boolean | null; result: string | null; reason: string | null; results: RuleResult[]; checkedAt: string | null };

export type AccountView = {
  id: string;
  broker: Broker;
  brokerName: string;
  ref: string;
  name: string | null;
  lots: number | null;
  status: string | null;
  lastCheckedAt: string | null;
  verifiedAt: string | null;
  products: Record<Product, AccountProduct>;
};

export type ProductView = {
  product: Product;
  label: string;
  eligible: boolean;
  status: Access["status"] | "none";
  grantedBy: { broker: Broker; ref: string } | null;
  reason: string | null;
  results: RuleResult[];
  hint: Hint | null;
};

const firstFail = (r: RuleResult[]) => r.find((x) => !x.passed) ?? null;

export async function memberOverview(person: Person, s: Settings) {
  const accounts = await getBrokerAccounts(person.id);
  const access = await rows<Access>("SELECT * FROM product_access WHERE person_id = ?", [person.id]);
  const checks = await rows<{ product: Product; broker: Broker; account_ref: string; result: string; reason: string | null; details: string | null; created_at: string }>(
    `SELECT v.product, v.broker, v.account_ref, v.result, v.reason, v.details, v.created_at
     FROM verification_checks v
     JOIN (SELECT MAX(id) AS id FROM verification_checks WHERE person_id = ? AND result IN ('passed', 'failed', 'not_found') GROUP BY product, broker, account_ref) x ON x.id = v.id`,
    [person.id],
  );
  const checkOf = (b: Broker, ref: string, p: Product) => checks.find((c) => c.broker === b && c.account_ref === ref && c.product === p) ?? null;

  const accountViews: AccountView[] = accounts.map((a) => {
    const products = {} as Record<Product, AccountProduct>;
    for (const p of PRODUCTS) {
      const c = checkOf(a.broker, a.account_ref, p);
      const results = c ? parseJson<{ results?: RuleResult[] }>(c.details, {}).results ?? [] : [];
      products[p] = { passed: c ? c.result === "passed" : null, result: c?.result ?? null, reason: c?.reason ?? null, results: Array.isArray(results) ? results : [], checkedAt: c?.created_at ?? null };
    }
    return {
      id: String(a.id),
      broker: a.broker,
      brokerName: BROKERS[a.broker],
      ref: a.account_ref,
      name: a.name,
      lots: a.lots == null ? null : Number(a.lots),
      status: a.status,
      lastCheckedAt: a.last_checked_at,
      verifiedAt: a.verified_at,
      products,
    };
  });

  const productViews = {} as Record<Product, ProductView>;
  for (const p of PRODUCTS) {
    const acc = access.find((x) => x.product === p) ?? null;
    const eligible = !person.is_blocked && !!acc && !!Number(acc.eligible) && acc.status === "active";
    const granting = acc?.broker_account_id ? accountViews.find((a) => a.id === String(acc.broker_account_id)) ?? null : null;
    const closest = granting ?? accountViews.find((a) => a.products[p].passed) ?? accountViews[0] ?? null;
    const cp = closest?.products[p] ?? null;
    const fail = cp ? firstFail(cp.results) : null;

    let hint: Hint | null = null;
    if (person.is_blocked || acc?.status === "banned") hint = { kind: "support", text: "Your access has been disabled. Please contact support." };
    else if (!eligible) {
      if (!accountViews.length) hint = { kind: "connect", text: "Connect a broker account you opened with Yash Gupta’s partner link." };
      else if (!cp || cp.passed === null) hint = { kind: "refresh", text: "We haven’t checked your accounts for this yet. Refresh your eligibility." };
      else if (cp.result === "not_found" || fail?.key === "affiliated" || fail?.key === "require_affiliated")
        hint = {
          kind: "signup",
          text: `Your ${closest!.brokerName} account isn’t under Yash Gupta’s partner link. Open one with the partner link, then connect it here.`,
          url: signupUrl(s, closest!.broker) || null,
          broker: closest!.broker,
        };
      else if (fail && ["min_lots", "min_trades", "last_trade_within_days"].includes(fail.key))
        hint = { kind: "trade", text: `Keep trading on ${closest!.brokerName}: ${fail.label.charAt(0).toLowerCase()}${fail.label.slice(1)} (yours: ${fail.actual}). Then refresh your eligibility.`, broker: closest!.broker };
      else if (fail?.key === "require_kyc") hint = { kind: "kyc", text: "Complete your basic KYC on CoinSwitch, then connect CoinSwitch again so we can re-check it.", broker: "coinswitch" };
      else if (fail) hint = { kind: "rule", text: `${fail.label} (yours: ${fail.actual}).`, broker: closest!.broker };
      else hint = { kind: "refresh", text: "Refresh your eligibility to check your accounts again." };
    }

    productViews[p] = {
      product: p,
      label: PRODUCT_LABEL[p],
      eligible,
      status: acc?.status ?? "none",
      grantedBy: eligible && granting ? { broker: granting.broker, ref: granting.ref } : null,
      reason: eligible ? null : fail ? `${fail.label} (yours: ${fail.actual})` : cp?.reason ?? null,
      results: cp?.results ?? [],
      hint,
    };
  }

  return { accounts: accountViews, products: productViews };
}
export type MemberOverview = Awaited<ReturnType<typeof memberOverview>>;
