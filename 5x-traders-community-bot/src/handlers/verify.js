import { InlineKeyboard } from 'grammy';
import { lookupClient } from '../brokers/elefin.js';
import { sqlDate } from '../db.js';
import { checkXm, elefinAccountData, firstFailure, refreshAccess } from '../eligibility.js';
import { logUser, recordIncident } from '../log.js';
import * as msg from '../messages.js';
import {
  BROKERS, accountRef, countRecentChecks, getAccess, getBrokerAccount, getBrokerAccounts, isEmail, isLoginId, isPersonBanned, isVipActive,
  logCheck, markAccountVerified, saveBrokerAccount, updateSession,
} from '../people.js';
import { getConfig, getSettings } from '../settings.js';
import { addWebsiteButton, backKeyboard, createScreen } from './common.js';
import { deliverJoinLinks } from './join.js';
import { enabledBrokers, refreshedAccounts, showStatus, statusText } from './status.js';

/*
 * Verification, with the same semantics as the website (lib/member/eligibility.ts):
 *   1. the account must be under the partner link (live broker lookup);
 *   2. it's saved to the person (one account → one person; someone else's account → "already linked");
 *   3. EVERY connected account of the person is re-checked for BOTH products ('vip' and 'videos'),
 *      and product_access, verification_checks, incidents and activity_log are written.
 */

/** "Verify": the only enabled broker straight away, or a choice. */
export async function startVerification(ctx, screen = createScreen(ctx)) {
  const cfg = await getConfig();
  const brokers = enabledBrokers(cfg);
  if (!brokers.length) return screen.show(msg.verificationClosed, { keyboard: addWebsiteButton(new InlineKeyboard(), cfg) });
  if (brokers.length === 1) return askForAccount(ctx, brokers[0].id, screen);
  const keyboard = new InlineKeyboard();
  for (const b of brokers) keyboard.text(b.label, `verify:${b.id}`);
  keyboard.row().text('⬅️ Back', 'home');
  await screen.show(msg.chooseBroker, { keyboard });
}

export async function askForAccount(ctx, broker, screen = createScreen(ctx)) {
  const cfg = await getConfig();
  if (!cfg.brokers[broker]?.enabled) return screen.show(msg.brokerClosed(BROKERS[broker] ?? broker), { keyboard: backKeyboard() });
  if (broker === 'coinswitch') {
    const keyboard = new InlineKeyboard();
    if (cfg.siteUrl) keyboard.url('🌐 Log in on the website', `${cfg.siteUrl}/account`).row();
    if (cfg.brokers.coinswitch.signupUrl) keyboard.url('📝 Open a CoinSwitch account', cfg.brokers.coinswitch.signupUrl).row();
    keyboard.text('⬅️ Back', 'home');
    return screen.show(msg.coinswitchOnWebsite(!!cfg.siteUrl), { keyboard });
  }
  await updateSession(ctx.from.id, { state: broker === 'xm' ? 'awaiting_xm' : 'awaiting_email', selected_broker: broker });
  await screen.show(broker === 'xm' ? msg.askXm : msg.askEmail, { keyboard: backKeyboard() });
}

async function rateLimited(ctx, cfg) {
  return (await countRecentChecks(ctx.from.id)) >= cfg.maxChecksPerHour;
}

const signupKeyboard = (cfg, broker, retryLabel, retryData) => {
  const k = new InlineKeyboard();
  const link = cfg.brokers[broker]?.signupUrl;
  if (link) k.url(`📝 Open ${broker === 'xm' ? 'an XM' : 'an Elefin'} account`, link).row();
  k.text(retryLabel, retryData);
  return addWebsiteButton(k, cfg);
};

/** Account not under the partner link: check log, incidents, sign-up link. */
async function notAffiliated(ctx, screen, cfg, broker, ref) {
  const person = ctx.person;
  await logCheck({ product: 'vip', personId: person.id, telegramId: ctx.from.id, broker, account: ref, result: 'not_found', reason: 'Not under the partner link' });
  await recordIncident({
    type: 'not_affiliated',
    reason: `${BROKERS[broker]} account ${ref} is not under the partner link`.slice(0, 255),
    personId: person.id,
    telegramId: ctx.from.id,
    details: { broker, account: ref },
  });
  const link = cfg.brokers[broker]?.signupUrl;
  // A setup problem, not the user's: one system-wide incident (repeats are counted).
  if (!link) await recordIncident({ type: 'referral_link_missing', reason: `${BROKERS[broker]} sign-up link is empty, so non-affiliated people get no sign-up link` });
  await logUser(person, 'vip.check_failed', `${BROKERS[broker]} ${ref}: not under the partner link`, { target: `${broker}:${ref}`, details: { result: 'not_found' } });
  return screen.show(msg.notAffiliated(broker, ref, !!link), {
    keyboard: signupKeyboard(cfg, broker, broker === 'xm' ? '🔄 Try another account' : '🔄 Try another email', `verify:${broker}`),
  });
}

/** Account already linked to another person. */
async function accountTaken(ctx, screen, cfg, broker, ref, ownerId) {
  const person = ctx.person;
  await logCheck({ product: 'vip', personId: person.id, telegramId: ctx.from.id, broker, account: ref, result: 'taken', reason: 'Linked to another person' });
  await recordIncident({
    type: 'account_taken',
    reason: `Tried ${BROKERS[broker]} account ${ref}, already linked to another person`.slice(0, 255),
    personId: person.id,
    telegramId: ctx.from.id,
    details: { broker, account: ref, linked_to_person_id: ownerId },
  });
  await logUser(person, 'vip.check_failed', `${BROKERS[broker]} ${ref}: already linked to another person`, { target: `${broker}:${ref}`, details: { result: 'taken' } });
  return screen.show(msg.accountTaken(broker), {
    keyboard: addWebsiteButton(new InlineKeyboard().text(broker === 'xm' ? '🔄 Try another account' : '🔄 Try another email', `verify:${broker}`), cfg),
  });
}

/**
 * After refreshAccess: VIP access active → status + join links; otherwise the status with what's missing.
 * `focus` is the account just submitted (for incidents and the activity target).
 */
async function finish(ctx, screen, cfg, refresh, { focus = null, wasActive = false } = {}) {
  const person = ctx.person;
  const accounts = refreshedAccounts(refresh.verdicts);
  const access = await getAccess(person.id, 'vip');
  const banned = await isPersonBanned(person, cfg.channel.channelId);
  const active = isVipActive(access) && !banned;
  const focusVerdict = focus ? refresh.verdicts.find((v) => String(v.account.id) === String(focus.id)) : null;
  const vipResult = refresh.products.vip;
  const target = focus ? `${focus.broker}:${focus.account_ref}` : vipResult.broker ? `${vipResult.broker}:${refresh.verdicts.find((v) => String(v.account.id) === String(vipResult.accountId))?.account.account_ref ?? ''}` : null;

  await updateSession(ctx.from.id, { state: null });

  if (active) {
    if (!wasActive || focus) {
      await logUser(person, 'vip.verified', `Verified for the 5X Traders community${target ? ` (${target})` : ''}`, {
        target,
        details: { lots: focusVerdict?.byProduct.vip?.lots ?? null, broker: vipResult.broker },
      });
    }
    return deliverJoinLinks(ctx, screen, statusText(ctx, accounts, null, focus ? msg.verifiedHeader(focus.broker) : undefined));
  }

  if (banned) return showStatus(ctx, screen, { accounts });

  // Not eligible: record why, once per check (the failing account just submitted, or the closest one).
  const failing = focusVerdict?.byProduct.vip ?? (vipResult.accountId ? refresh.verdicts.find((v) => String(v.account.id) === String(vipResult.accountId))?.byProduct.vip : null);
  const failingAccount = focusVerdict?.account ?? refresh.verdicts.find((v) => String(v.account.id) === String(vipResult.accountId))?.account;
  if (failing && failingAccount && !refresh.errors.length) {
    const missed = failing.results.filter((r) => !r.passed);
    if (failing.affiliated && missed.length) {
      await recordIncident({
        type: 'requirements_failed',
        reason: `${BROKERS[failingAccount.broker]}: didn’t meet: ${missed.map((r) => r.label).join(', ')}`.slice(0, 255),
        personId: person.id,
        telegramId: ctx.from.id,
        details: { broker: failingAccount.broker, account: failingAccount.account_ref, failed: missed.map((r) => ({ requirement: r.label, actual: r.actual })) },
      });
    } else if (!failing.affiliated) {
      await recordIncident({
        type: 'not_affiliated',
        reason: `${BROKERS[failingAccount.broker]} account ${failingAccount.account_ref} is not under the partner link`.slice(0, 255),
        personId: person.id,
        telegramId: ctx.from.id,
        details: { broker: failingAccount.broker, account: failingAccount.account_ref },
      });
    }
    await logUser(person, 'vip.check_failed', `Not eligible: ${firstFailure(failing.results) ?? 'requirements not met'}`.slice(0, 500), {
      target: `${failingAccount.broker}:${failingAccount.account_ref}`,
      details: { result: failing.affiliated ? 'failed' : 'not_found', first_failure: firstFailure(failing.results) },
    });
  }

  const header = focus && focusVerdict?.byProduct.vip?.affiliated ? msg.verifiedHeader(focus.broker) : undefined;
  return showStatus(ctx, screen, { accounts, header, refreshErrors: refresh.errors.length > 0 });
}

/** A Telegram user sends an Elefin email or an XM MT5 ID: check it, save it to them, re-check everything. */
export async function verifyAccount(ctx, broker, raw, screen = createScreen(ctx)) {
  const cfg = await getConfig();
  const person = ctx.person;
  const ref = broker === 'xm' ? String(raw).replace(/\s+/g, '') : accountRef('elefin', raw);

  if (broker === 'elefin' && !isEmail(ref)) return screen.show(msg.invalidEmail, { keyboard: backKeyboard() });
  if (broker === 'xm' && !isLoginId(ref)) return screen.show(msg.invalidXm, { keyboard: backKeyboard() });
  if (!cfg.brokers[broker]?.enabled) return screen.show(msg.brokerClosed(BROKERS[broker]), { keyboard: backKeyboard() });
  if (await isPersonBanned(person, cfg.channel.channelId)) return screen.show(msg.banned);
  if (await rateLimited(ctx, cfg)) return screen.show(msg.rateLimited);

  const existing = await getBrokerAccount(broker, ref);
  if (existing && String(existing.person_id) !== String(person.id)) return accountTaken(ctx, screen, cfg, broker, ref, existing.person_id);

  await updateSession(ctx.from.id, { selected_broker: broker, last_checked_account: ref, state: null });
  await screen.show(msg.checking(BROKERS[broker]));
  const wasActive = isVipActive(await getAccess(person.id, 'vip'));

  const s = await getSettings({ fresh: true });
  let prefetched;
  let account = existing;
  try {
    if (broker === 'elefin') {
      const r = await lookupClient(ref, s);
      if (!r.found) {
        if (!existing) return notAffiliated(ctx, screen, cfg, broker, ref);
        prefetched = { accountId: existing.id, elefin: null };
      } else {
        const saved = await saveBrokerAccount(person.id, 'elefin', ref, elefinAccountData(r.client, r.raw));
        if (saved.result === 'taken') return accountTaken(ctx, screen, cfg, broker, ref, saved.ownerId);
        account = saved.account;
        prefetched = { accountId: account.id, elefin: r.client };
      }
    } else {
      const c = await checkXm('vip', ref, s);
      if (!c.found) {
        if (!existing) return notAffiliated(ctx, screen, cfg, broker, ref);
        prefetched = { accountId: existing.id, xm: { vip: c } };
      } else {
        const saved = await saveBrokerAccount(person.id, 'xm', ref, {
          externalClientId: ref,
          affiliated: true,
          status: c.trader.archived ? 'archived' : 'active',
          lots: c.activity.lots,
          trades: c.activity.trades,
          lastTradeAt: sqlDate(c.activity.lastTradeAt),
          raw: { trader: c.trader, activity: c.activity, balanceOk: c.balanceOk },
        });
        if (saved.result === 'taken') return accountTaken(ctx, screen, cfg, broker, ref, saved.ownerId);
        account = saved.account;
        prefetched = { accountId: account.id, xm: { vip: c } };
      }
    }
  } catch (err) {
    console.error(`[${broker}]`, err.message);
    await recordIncident({ type: `${broker}_api_error`, reason: err.message.slice(0, 255), personId: person.id, telegramId: ctx.from.id, details: { account: ref }, error: err });
    await logCheck({ product: 'vip', personId: person.id, telegramId: ctx.from.id, broker, account: ref, result: 'error', reason: err.message });
    return screen.show(msg.brokerError(broker), { keyboard: new InlineKeyboard().text('🔄 Try again', 'retry_account').text('⬅️ Back', 'home') });
  }

  const refresh = await refreshAccess(person.id, { telegramId: ctx.from.id, prefetched });
  const mine = refresh.verdicts.find((v) => String(v.account.id) === String(account.id));
  if (mine && (mine.byProduct.vip?.passed || mine.byProduct.videos?.passed)) await markAccountVerified(account.id);
  return finish(ctx, screen, cfg, refresh, { focus: account, wasActive });
}

/** /verify and "Check again": re-check every connected account now. */
export async function recheckAll(ctx, screen = createScreen(ctx)) {
  const cfg = await getConfig();
  const person = ctx.person;
  const accounts = await getBrokerAccounts(person.id);
  if (!accounts.length) return startVerification(ctx, screen);
  if (await isPersonBanned(person, cfg.channel.channelId)) return screen.show(msg.banned, { keyboard: addWebsiteButton(new InlineKeyboard(), cfg) });
  if (await rateLimited(ctx, cfg)) return screen.show(msg.rateLimited, { keyboard: new InlineKeyboard().text('📋 My status', 'status') });
  await screen.show(msg.checkingAll);
  const wasActive = isVipActive(await getAccess(person.id, 'vip'));
  const refresh = await refreshAccess(person.id, { telegramId: ctx.from.id });
  for (const v of refresh.verdicts) {
    if (v.byProduct.vip?.passed || v.byProduct.videos?.passed) await markAccountVerified(v.account.id);
  }
  return finish(ctx, screen, cfg, refresh, { wasActive });
}

/** "Try again" after a broker API error: the last account they sent. */
export async function retryLastAccount(ctx, session, screen = createScreen(ctx)) {
  const broker = session?.selected_broker;
  const ref = session?.last_checked_account;
  if (!ref || !['elefin', 'xm'].includes(broker)) return startVerification(ctx, screen);
  return verifyAccount(ctx, broker, ref, screen);
}

