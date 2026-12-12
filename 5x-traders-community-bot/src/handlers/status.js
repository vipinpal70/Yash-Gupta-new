import { InlineKeyboard } from 'grammy';
import { parseJson } from '../db.js';
import * as msg from '../messages.js';
import { BROKERS, firstName, getAccess, getBrokerAccounts, isPersonBanned, isVipActive, latestCheck } from '../people.js';
import { getConfig } from '../settings.js';
import { addWebsiteButton, createScreen } from './common.js';

/** Brokers people can pick in the bot, in display order (CoinSwitch only points to the website). */
export function enabledBrokers(cfg) {
  return ['elefin', 'xm', 'coinswitch'].filter((b) => cfg.brokers[b].enabled).map((id) => ({ id, label: BROKERS[id], signupUrl: cfg.brokers[id].signupUrl }));
}

/** First screen for someone with no broker account yet. */
export async function showWelcome(ctx, screen = createScreen(ctx)) {
  const cfg = await getConfig();
  const brokers = enabledBrokers(cfg);
  const keyboard = new InlineKeyboard();
  if (brokers.length === 1 && brokers[0].id !== 'coinswitch') keyboard.text(`✅ Verify my ${brokers[0].label} account`, `verify:${brokers[0].id}`);
  else if (brokers.length) keyboard.text('✅ Verify my account', 'verify');
  for (const b of brokers) if (b.signupUrl && b.id !== 'coinswitch') keyboard.row().url(`📝 Open an ${b.label} account`, b.signupUrl);
  addWebsiteButton(keyboard, cfg);
  await screen.show(brokers.length ? msg.welcome(firstName(ctx.person, ctx.from), brokers) : msg.verificationClosed, { keyboard });
}

/** Overall VIP verdict for the status screen. */
async function vipVerdict(person, cfg, { refreshErrors = false } = {}) {
  if (await isPersonBanned(person, cfg.channel.channelId)) return { verdict: 'banned', access: null };
  const access = await getAccess(person.id, 'vip');
  if (isVipActive(access)) return { verdict: 'eligible', access };
  if (refreshErrors) return { verdict: 'error', access };
  if (!access) return { verdict: 'unchecked', access };
  if (access.status === 'revoked') return { verdict: 'revoked', access };
  return { verdict: 'not_eligible', access };
}

/** Accounts as stored after the last check (any source: the website checks them too). No broker API calls. */
async function storedAccounts(person, cfg) {
  const out = [];
  for (const a of await getBrokerAccounts(person.id)) {
    const item = { broker: a.broker, ref: a.account_ref, state: 'unchecked', results: [] };
    if (!cfg.brokers[a.broker]?.enabled) item.state = 'disabled';
    else {
      const c = await latestCheck(person.id, a.broker, a.account_ref, 'vip');
      if (c) {
        item.results = parseJson(c.details, {})?.results ?? [];
        item.state = { passed: 'passed', failed: 'failed', not_found: 'not_found' }[c.result] ?? 'error';
      }
    }
    out.push(item);
  }
  return out;
}

/** Accounts as just checked by refreshAccess. */
export function refreshedAccounts(verdicts) {
  return verdicts.map((v) => {
    const r = v.byProduct.vip;
    const state = v.disabled ? 'disabled' : v.error ? 'error' : !r ? 'unchecked' : !r.affiliated ? 'not_found' : r.passed ? 'passed' : 'failed';
    return { broker: v.account.broker, ref: v.account.account_ref, state, results: r?.results ?? [] };
  });
}

function statusKeyboard(verdict, cfg) {
  const k = new InlineKeyboard();
  if (verdict !== 'banned') {
    if (verdict === 'eligible') k.text('🚀 Join the community', 'join').row();
    k.text('🔄 Check again', 'recheck').text('➕ Add an account', 'verify');
  }
  return addWebsiteButton(k, cfg);
}

/**
 * The status screen: every connected account with each rule and the person's own numbers, and the overall
 * verdict. `accounts` comes from a fresh check (refreshedAccounts) or, by default, from the last stored check.
 */
export async function showStatus(ctx, screen = createScreen(ctx), { accounts, header, refreshErrors = false, footer } = {}) {
  const cfg = await getConfig();
  const person = ctx.person;
  const { verdict } = await vipVerdict(person, cfg, { refreshErrors });
  if (verdict === 'banned') return screen.show(msg.banned, { keyboard: addWebsiteButton(new InlineKeyboard(), cfg) });
  const list = accounts ?? (await storedAccounts(person, cfg));
  const text = msg.status({ name: firstName(person, ctx.from), accounts: list, verdict, header });
  await screen.show(footer ? `${text}\n\n${footer}` : text, { keyboard: statusKeyboard(verdict, cfg) });
  return verdict;
}

/** Home: status when the person has broker accounts (e.g. connected on the website), welcome otherwise. */
export async function showHome(ctx, screen = createScreen(ctx)) {
  const accounts = await getBrokerAccounts(ctx.person.id);
  if (!accounts.length) return showWelcome(ctx, screen);
  return showStatus(ctx, screen);
}

/** Text status for the join-links message header (status of the account just checked). */
export function statusText(ctx, accounts, verdict, header) {
  return msg.status({ name: firstName(ctx.person, ctx.from), accounts, verdict, header });
}
