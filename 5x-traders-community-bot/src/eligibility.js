import { lookupClient } from './brokers/elefin.js';
import { lookupXmTrader, xmActivity, xmBalances, XM_MAX_DAYS } from './brokers/xm.js';
import { logActivity, recordIncident } from './log.js';
import { BROKERS, PRODUCTS, PRODUCT_LABEL, getBrokerAccounts, getRules, logCheck, saveBrokerAccount, setAccess } from './people.js';
import { flag, getSettings } from './settings.js';

/*
 * The eligibility engine: a JavaScript port of website/lib/brokers/eligibility.ts and
 * website/lib/member/eligibility.ts, so the bot and the website give the SAME answer for the same person.
 *
 *   refreshAccess(personId)  re-checks EVERY connected broker account against the rules of EVERY product
 *                            ('vip' = 5X Traders community, 'videos' = exclusive videos) and stores the result
 *                            in product_access. A product is granted when ANY connected account passes its rules.
 *
 * - Elefin: one live lookup per account, evaluated against each product's rules.
 * - XM: one live check per account and product (the lots window differs per product).
 * - CoinSwitch: can't be re-checked without the member logging in to CoinSwitch (website), so the stored
 *   result of their last login is used (basic KYC status in broker_accounts.status).
 * - A broker turned off in /spaceship (broker.<b>.enabled = 0) grants nothing.
 * - A broker API failure never downgrades access (that account keeps its previous result) and records an incident.
 * Rule results: { key, label, passed, actual } with the person's own numbers.
 */

const n2 = (n) => Number(n ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const daysSince = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z')) / 86_400_000) : null);
const NOT_FOUND_RESULT = { key: 'affiliated', label: 'Account is under Yash Gupta’s partner link', passed: false, actual: 'not found' };

/** First failed rule as one sentence. */
export const firstFailure = (results) => {
  const f = results.find((r) => !r.passed);
  return f ? `${f.label} (yours: ${f.actual})` : null;
};

/** Applies an Elefin client's numbers to the rules of `product`. */
export async function elefinResults(product, c) {
  const rules = await getRules(product, 'elefin');
  const out = [];
  const on = (k) => rules[k]?.active;
  const v = (k) => Number(rules[k]?.value ?? 0);
  if (on('require_affiliated')) out.push({ key: 'require_affiliated', label: rules.require_affiliated.label, passed: !!c.affiliated, actual: c.affiliated ? 'yes' : 'no' });
  if (on('require_active')) out.push({ key: 'require_active', label: rules.require_active.label, passed: c.status === 'active', actual: c.status || 'unknown' });
  if (on('min_deposit')) out.push({ key: 'min_deposit', label: rules.min_deposit.label, passed: Number(c.funding?.deposits ?? 0) >= v('min_deposit'), actual: `$${n2(c.funding?.deposits)}` });
  if (on('min_net_deposit') && v('min_net_deposit') > 0)
    out.push({ key: 'min_net_deposit', label: rules.min_net_deposit.label, passed: Number(c.funding?.net_deposit ?? 0) >= v('min_net_deposit'), actual: `$${n2(c.funding?.net_deposit)}` });
  if (on('min_balance')) out.push({ key: 'min_balance', label: rules.min_balance.label, passed: Number(c.accounts?.balance ?? 0) >= v('min_balance'), actual: `$${n2(c.accounts?.balance)}` });
  if (on('min_lots')) out.push({ key: 'min_lots', label: rules.min_lots.label, passed: Number(c.trading?.lots ?? 0) >= v('min_lots'), actual: `${n2(c.trading?.lots)} lots` });
  if (on('min_trades')) out.push({ key: 'min_trades', label: rules.min_trades.label, passed: Number(c.trading?.trades ?? 0) >= v('min_trades'), actual: `${n2(c.trading?.trades)} trades` });
  if (on('last_trade_within_days')) {
    const d = daysSince(c.trading?.last_trade_at);
    out.push({ key: 'last_trade_within_days', label: rules.last_trade_within_days.label, passed: d !== null && d <= v('last_trade_within_days'), actual: d === null ? 'no trades' : `${d} days ago` });
  }
  return out;
}

/** XM account against the rules of `product` → { found:false } | { found:true, trader, activity, balanceOk, results, passed, lots }. */
export async function checkXm(product, loginId, s) {
  const trader = await lookupXmTrader(loginId, s);
  // "validated" is XM's affiliation flag: a non-validated account isn't under our partner link.
  if (!trader || !trader.validated) return { broker: 'xm', found: false };
  const rules = await getRules(product, 'xm');
  const results = [];
  if (rules.reject_archived?.active) results.push({ key: 'reject_archived', label: rules.reject_archived.label, passed: !trader.archived, actual: trader.archived ? 'archived' : 'active' });
  let balanceOk = null;
  if (rules.require_balance?.active) {
    balanceOk = (await xmBalances([loginId], s))[loginId] ?? false;
    results.push({ key: 'require_balance', label: rules.require_balance.label, passed: balanceOk, actual: balanceOk ? 'above' : 'below' });
  }
  let activity = { lastTradeAt: null, lots: 0, trades: 0 };
  const minLots = Number(rules.min_lots?.value ?? 0);
  if (rules.min_lots?.active && minLots > 0) {
    const days = Math.min(Math.max(1, Number(rules.lots_window_days?.value ?? 90)), XM_MAX_DAYS);
    activity = (await xmActivity([loginId], days, s))[loginId] ?? activity;
    results.push({ key: 'min_lots', label: `At least ${n2(minLots)} lots traded in the last ${days} days`, passed: activity.lots >= minLots, actual: `${n2(activity.lots)} lots` });
  }
  return { broker: 'xm', found: true, trader, activity, balanceOk, results, passed: results.every((x) => x.passed), lots: activity.lots };
}

/** CoinSwitch: affiliation was proven at login on the website; only the KYC rule can apply. */
async function coinswitchResults(product, a) {
  const rules = await getRules(product, 'coinswitch');
  const out = [];
  if (rules.require_kyc?.active) out.push({ key: 'require_kyc', label: rules.require_kyc.label, passed: (a.status ?? '').toUpperCase() === 'PASS', actual: a.status || 'unknown' });
  return out;
}

/** Elefin client → broker_accounts fields (same mapping as the website). */
export const elefinAccountData = (client, raw = client) => ({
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
  lastTradeAt: client.trading?.last_trade_at ? client.trading.last_trade_at.slice(0, 19).replace('T', ' ') : null,
  raw,
});

/**
 * Re-checks every connected account of a person for both products and writes product_access,
 * verification_checks, incidents and activity_log.
 *
 * opts.prefetched = { accountId, elefin?: client|null, xm?: { vip?: XmCheck, videos?: XmCheck } } reuses a lookup
 * the caller just made (elefin: null = "not found").
 *
 * Returns { products: { vip, videos }, errors, verdicts } where each verdict is
 * { account, byProduct: { vip?: { passed, results, lots, affiliated } … }, error?, disabled? }.
 */
export async function refreshAccess(personId, opts = {}) {
  const pid = String(personId);
  const s = await getSettings({ fresh: true });
  const enabled = (b) => flag(s[`broker.${b}.enabled`]);
  const accounts = await getBrokerAccounts(pid);
  const errors = [];
  const verdicts = [];
  const pre = opts.prefetched;

  for (const a of accounts) {
    const v = { account: a, byProduct: {} };
    verdicts.push(v);
    if (!enabled(a.broker)) {
      v.disabled = true;
      continue;
    }
    const mine = pre && String(pre.accountId) === String(a.id);
    try {
      if (a.broker === 'elefin') {
        let client;
        if (mine && 'elefin' in pre) client = pre.elefin;
        else {
          const r = await lookupClient(a.account_ref, s);
          client = r.found ? r.client : null;
        }
        if (!client) {
          for (const product of PRODUCTS) v.byProduct[product] = { passed: false, results: [NOT_FOUND_RESULT], lots: null, affiliated: false };
          await saveBrokerAccount(pid, 'elefin', a.account_ref, { affiliated: false });
        } else {
          for (const product of PRODUCTS) {
            const results = await elefinResults(product, client);
            v.byProduct[product] = { passed: results.every((x) => x.passed), results, lots: Number(client.trading?.lots ?? 0), affiliated: !!client.affiliated };
          }
          await saveBrokerAccount(pid, 'elefin', a.account_ref, elefinAccountData(client));
        }
      } else if (a.broker === 'xm') {
        let lastLots = null;
        let found = null;
        for (const product of PRODUCTS) {
          const c = mine && pre.xm?.[product] ? pre.xm[product] : await checkXm(product, a.account_ref, s);
          if (!c.found) v.byProduct[product] = { passed: false, results: [NOT_FOUND_RESULT], lots: null, affiliated: false };
          else {
            v.byProduct[product] = { passed: c.passed, results: c.results, lots: c.lots, affiliated: true };
            lastLots = c.lots;
            found = c;
          }
        }
        await saveBrokerAccount(pid, 'xm', a.account_ref, {
          affiliated: !!v.byProduct.vip?.affiliated || !!v.byProduct.videos?.affiliated,
          lots: lastLots,
          status: found ? (found.trader.archived ? 'archived' : 'active') : null,
        });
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
          personId: pid,
          telegramId: opts.telegramId ?? null,
          broker: a.broker,
          account: a.account_ref,
          result: !r.affiliated ? 'not_found' : r.passed ? 'passed' : 'failed',
          lots: r.lots,
          reason: r.passed ? null : firstFailure(r.results),
          details: { results: r.results },
        });
      }
    } catch (e) {
      const message = e?.message ?? String(e);
      v.error = message;
      errors.push({ broker: a.broker, account: a.account_ref, message });
      await recordIncident({
        type: a.broker === 'elefin' ? 'elefin_api_error' : a.broker === 'xm' ? 'xm_api_error' : 'coinswitch_api_error',
        personId: pid,
        telegramId: opts.telegramId ?? null,
        reason: message.slice(0, 255),
        details: { account: a.account_ref },
        error: e,
      });
    }
  }

  const products = {};
  for (const product of PRODUCTS) {
    const checked = verdicts.filter((v) => v.byProduct[product]);
    const winner = checked.find((v) => v.byProduct[product].passed);
    const closest = winner ?? checked[0];
    const anyError = verdicts.some((v) => v.error);
    const r = closest?.byProduct[product];
    // A failed API call never downgrades access: skip the update when nothing passed and something errored.
    let status = 'ineligible';
    let updated = false;
    if (closest && (winner || !anyError)) {
      const access = await setAccess(pid, product, closest.account.id, closest.account.broker, !!winner);
      status = access.status;
      updated = true;
    }
    products[product] = {
      product,
      eligible: !!winner && status !== 'banned',
      accountId: closest?.account.id ?? null,
      broker: closest?.account.broker ?? null,
      results: r?.results ?? [],
      reason: winner ? null : r ? firstFailure(r.results) : accounts.length ? null : 'Connect a broker account',
      status,
      updated,
    };
  }

  await logActivity({
    action: 'member.access_refreshed',
    actorType: 'user',
    actorId: opts.telegramId ?? null,
    personId: pid,
    telegramId: opts.telegramId ?? null,
    summary: PRODUCTS.map((p) => `${PRODUCT_LABEL[p]}: ${products[p].eligible ? 'eligible' : 'not eligible'}`).join(' · '),
    details: { accounts: accounts.map((a) => `${BROKERS[a.broker]} ${a.account_ref}`), errors },
  });
  return { products, errors, verdicts };
}
