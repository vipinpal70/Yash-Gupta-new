import "server-only";
import { checkXm, elefinResults, type RuleResult } from "../brokers/eligibility";
import { kycPassed } from "../brokers/coinswitch";
import { lookupClient, type ElefinClient } from "../brokers/elefin";
import { logActivity, recordIncident } from "../log";
import { BROKERS, getBrokerAccounts, getRules, logCheck, saveBrokerAccount, setAccess, type Access, type Broker, type BrokerAccount, type Product } from "../people";
import { getSettings, flag } from "../settings";
import type { Source } from "../incidentTypes";

/*
 * ONE eligibility engine for a person, across ALL their connected broker accounts and ALL products.
 *
 *   refreshAccess(personId)  re-checks every connected broker account against the rules of every product
 *                            ('vip' = 5X Traders community, 'videos' = exclusive videos) and stores the result
 *                            in product_access. A product is granted when ANY connected account passes its rules.
 *
 * - Elefin: one live lookup per account, evaluated against each product's rules.
 * - XM: one live check per account and product (the lots window differs per product).
 * - CoinSwitch: can't be re-checked without the member logging in to CoinSwitch, so the stored result of
 *   their last login is used (affiliated, basic KYC status in broker_accounts.status).
 * - A broker turned off in /spaceship (broker.<b>.enabled = 0) grants nothing.
 * - When a broker API fails, that account keeps its previous result (no silent downgrades) and an incident
 *   is recorded.
 * Every check is written to verification_checks; changes of access to activity_log.
 */

export const PRODUCT_LABEL: Record<Product, string> = { vip: "5X Traders community", videos: "Exclusive videos" };
export const PRODUCTS: Product[] = ["vip", "videos"];

export type ProductResult = {
  product: Product;
  eligible: boolean;
  /** The account that grants access (or the closest one when none does). */
  accountId: string | null;
  broker: Broker | null;
  results: RuleResult[];
  reason: string | null;
  status: Access["status"];
};
export type RefreshResult = { products: Record<Product, ProductResult>; errors: { broker: Broker; account: string; message: string }[] };

type AccountVerdict = { account: BrokerAccount; byProduct: Partial<Record<Product, { passed: boolean; results: RuleResult[]; lots: number | null; affiliated: boolean }>>; error?: string };

const firstFail = (r: RuleResult[]) => {
  const f = r.find((x) => !x.passed);
  return f ? `${f.label} (yours: ${f.actual})` : null;
};

/** CoinSwitch: affiliated was proven at login; only the KYC rule can apply. */
async function coinswitchResults(product: Product, a: BrokerAccount): Promise<RuleResult[]> {
  const rules = await getRules(product, "coinswitch");
  const out: RuleResult[] = [];
  if (rules.require_kyc?.active) out.push({ key: "require_kyc", label: rules.require_kyc.label, passed: kycPassed(a.status), actual: a.status || "unknown" });
  return out;
}

export async function refreshAccess(
  personId: string | number,
  /** `admin`: username, when an admin caused the refresh (the log names them instead of the member). */
  opts: { source: Source; ip?: string | null; telegramId?: string | null; admin?: string; prefetched?: { accountId: string; elefin?: ElefinClient } },
): Promise<RefreshResult> {
  const pid = String(personId);
  const s = await getSettings("broker.");
  const enabled = (b: Broker) => flag(s[`broker.${b}.enabled`]);
  const accounts = await getBrokerAccounts(pid);
  const errors: RefreshResult["errors"] = [];
  const verdicts: AccountVerdict[] = [];

  for (const a of accounts) {
    const v: AccountVerdict = { account: a, byProduct: {} };
    verdicts.push(v);
    if (!enabled(a.broker)) continue;
    try {
      if (a.broker === "elefin") {
        const client = opts.prefetched?.accountId === a.id && opts.prefetched.elefin ? opts.prefetched.elefin : await (async () => {
          const r = await lookupClient(a.account_ref, s);
          return r.found ? r.client : null;
        })();
        if (!client) {
          for (const product of PRODUCTS) v.byProduct[product] = { passed: false, results: [{ key: "affiliated", label: "Account is under Yash Gupta’s partner link", passed: false, actual: "not found" }], lots: null, affiliated: false };
          await saveBrokerAccount(pid, "elefin", a.account_ref, { affiliated: false, status: a.status });
        } else {
          for (const product of PRODUCTS) {
            const results = await elefinResults(product, client);
            v.byProduct[product] = { passed: results.every((x) => x.passed), results, lots: Number(client.trading?.lots ?? 0), affiliated: !!client.affiliated };
          }
          await saveBrokerAccount(pid, "elefin", a.account_ref, {
            externalClientId: client.client_id,
            email: client.email,
            name: client.name,
            country: client.country,
            affiliated: !!client.affiliated,
            status: client.status,
            lots: Number(client.trading?.lots ?? 0),
            netDeposit: Number(client.funding?.net_deposit ?? 0),
            balance: Number(client.accounts?.balance ?? 0),
            trades: Number(client.trading?.trades ?? 0),
            lastTradeAt: client.trading?.last_trade_at ? client.trading.last_trade_at.slice(0, 19).replace("T", " ") : null,
            raw: client,
          });
        }
      } else if (a.broker === "xm") {
        let lastLots: number | null = null;
        for (const product of PRODUCTS) {
          const c = await checkXm(product, a.account_ref, s);
          if (!c.found) v.byProduct[product] = { passed: false, results: [{ key: "affiliated", label: "Account is under Yash Gupta’s partner link", passed: false, actual: "not found" }], lots: null, affiliated: false };
          else {
            v.byProduct[product] = { passed: c.passed, results: c.results, lots: c.lots, affiliated: true };
            lastLots = c.lots;
          }
        }
        await saveBrokerAccount(pid, "xm", a.account_ref, { affiliated: !!v.byProduct.vip?.affiliated || !!v.byProduct.videos?.affiliated, lots: lastLots, status: a.status });
      } else {
        for (const product of PRODUCTS) {
          const results = await coinswitchResults(product, a);
          v.byProduct[product] = { passed: results.every((x) => x.passed), results, lots: null, affiliated: true };
        }
      }
      for (const product of PRODUCTS) {
        const r = v.byProduct[product];
        if (!r) continue;
        await logCheck({
          product,
          source: opts.source,
          personId: pid,
          telegramId: opts.telegramId ?? null,
          broker: a.broker,
          account: a.account_ref,
          result: !r.affiliated ? "not_found" : r.passed ? "passed" : "failed",
          lots: r.lots,
          reason: r.passed ? null : firstFail(r.results),
          details: { results: r.results },
          ip: opts.ip ?? null,
        });
      }
    } catch (e) {
      const message = (e as Error)?.message ?? String(e);
      v.error = message;
      errors.push({ broker: a.broker, account: a.account_ref, message });
      await recordIncident({
        source: opts.source,
        type: a.broker === "elefin" ? "elefin_api_error" : a.broker === "xm" ? "xm_api_error" : "coinswitch_api_error",
        personId: pid,
        reason: message.slice(0, 255),
        details: { account: a.account_ref },
      });
    }
  }

  const products = {} as Record<Product, ProductResult>;
  for (const product of PRODUCTS) {
    const checked = verdicts.filter((v) => v.byProduct[product]);
    const winner = checked.find((v) => v.byProduct[product]!.passed);
    const closest = winner ?? checked[0];
    const anyError = verdicts.some((v) => v.error);
    const r = closest?.byProduct[product];
    // A failed API call never downgrades access: skip the update when nothing passed and something errored.
    let status: Access["status"] = "ineligible";
    if (closest && (winner || !anyError)) {
      const access = await setAccess(pid, product, closest.account.id, closest.account.broker, !!winner);
      status = access.status;
    }
    products[product] = {
      product,
      eligible: !!winner && status !== "banned",
      accountId: closest?.account.id ?? null,
      broker: closest?.account.broker ?? null,
      results: r?.results ?? [],
      reason: winner ? null : r ? firstFail(r.results) : accounts.length ? null : "Connect a broker account",
      status,
    };
  }

  await logActivity({
    source: opts.source,
    action: "member.access_refreshed",
    actorType: opts.admin ? "admin" : "user",
    actorId: opts.admin ?? opts.telegramId ?? null,
    personId: pid,
    summary: PRODUCTS.map((p) => `${PRODUCT_LABEL[p]}: ${products[p].eligible ? "eligible" : "not eligible"}`).join(" · "),
    details: { accounts: accounts.map((a) => `${BROKERS[a.broker]} ${a.account_ref}`), errors },
    ip: opts.ip ?? null,
  });
  return { products, errors };
}
