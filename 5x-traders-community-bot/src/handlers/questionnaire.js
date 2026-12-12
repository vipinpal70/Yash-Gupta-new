import { InlineKeyboard } from 'grammy';
import { fromSqlDate } from '../db.js';
import { logUser, recordIncident } from '../log.js';
import * as msg from '../messages.js';
import { getBrokerAccounts, getPerson, getSession, needsProfile, saveFullName, savePhoneVerified, updateSession } from '../people.js';
import { getConfig } from '../settings.js';
import { CODE_LENGTH, RESEND_AFTER_SECONDS, checkCode, isUserError, maskPhone, normalizePhone, sendCode } from '../telegramGateway.js';
import { HTML } from './common.js';
import { showHome } from './status.js';

/*
 * Start questionnaire (vip.questionnaire_enabled): full name, then a phone number confirmed with a
 * Telegram Gateway code. Asked of people who have no broker account yet; people who already connected
 * a broker on the website go straight to their status.
 */

const removeKeyboard = { reply_markup: { remove_keyboard: true } };
const phoneKeyboard = {
  reply_markup: { keyboard: [[{ text: '📱 Share my phone number', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true },
};
const codeKeyboard = () => new InlineKeyboard().text('🔄 Send a new code', 'q_resend').text('✏️ Change number', 'q_change');

/** True when the questionnaire applies to this person right now. */
export async function questionnaireActive(person) {
  const cfg = await getConfig();
  if (!cfg.questionnaire || !needsProfile(person)) return false;
  return (await getBrokerAccounts(person.id)).length === 0;
}

/** Takes the update over when the questionnaire applies (returns true: the caller should stop). */
export async function questionnaireGate(ctx) {
  if (!(await questionnaireActive(ctx.person))) return false;
  await resumeQuestionnaire(ctx);
  return true;
}

export async function resumeQuestionnaire(ctx, session) {
  const person = ctx.person;
  session ??= await getSession(ctx.from.id);
  if (!person.full_name) {
    await updateSession(ctx.from.id, { state: 'q_name' });
    return ctx.reply(msg.askName, { ...HTML, ...removeKeyboard });
  }
  if (session?.state === 'q_code' && session.pending_phone) {
    return ctx.reply(msg.askCode(session.pending_phone, CODE_LENGTH), { ...HTML, reply_markup: codeKeyboard() });
  }
  await updateSession(ctx.from.id, { state: 'q_phone' });
  return ctx.reply(msg.askPhone(person.full_name), { ...HTML, ...phoneKeyboard });
}

export async function answerName(ctx, text) {
  const name = text.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 64 || name.startsWith('/')) return ctx.reply(msg.invalidName, HTML);
  await saveFullName(ctx.person.id, name);
  ctx.person.full_name = name;
  await updateSession(ctx.from.id, { state: 'q_phone' });
  await logUser(ctx.person, 'vip.profile_named', `Name: ${name}`);
  await ctx.reply(msg.askPhone(name), { ...HTML, ...phoneKeyboard });
}

export async function answerPhone(ctx, raw) {
  const phone = normalizePhone(raw);
  if (!phone) return ctx.reply(msg.invalidPhone, { ...HTML, ...phoneKeyboard });
  const session = await getSession(ctx.from.id);
  // Don't send a new code to the same number more than once a minute.
  const sentAt = fromSqlDate(session?.phone_code_sent_at);
  const sentAgo = Number.isFinite(sentAt) ? (Date.now() - sentAt) / 1000 : Infinity;
  if (session?.pending_phone === phone && sentAgo < RESEND_AFTER_SECONDS) {
    return ctx.reply(msg.codeCooldown(Math.ceil(RESEND_AFTER_SECONDS - sentAgo)), HTML);
  }

  const cfg = await getConfig();
  let requestId;
  try {
    requestId = await sendCode(cfg.gatewayToken, phone, ctx.from.id);
  } catch (err) {
    if (isUserError(err)) return ctx.reply(msg.phoneUnavailable, { ...HTML, ...phoneKeyboard });
    console.error('[gateway]', err.message);
    await recordIncident({ type: 'phone_verification_failed', reason: err.message, personId: ctx.person.id, telegramId: ctx.from.id, details: { phone: maskPhone(phone) }, error: err });
    return ctx.reply(msg.genericError, { ...HTML, ...phoneKeyboard });
  }
  await updateSession(ctx.from.id, { pending_phone: phone, phone_request_id: requestId, phone_code_sent_at: 'now', state: 'q_code' });
  // Hide the "share phone" keyboard, then show the code buttons.
  await ctx.reply('👍', removeKeyboard).then((m) => ctx.api.deleteMessage(ctx.chat.id, m.message_id).catch(() => {}));
  await ctx.reply(msg.askCode(phone, CODE_LENGTH), { ...HTML, reply_markup: codeKeyboard() });
}

export async function answerCode(ctx, text) {
  const code = text.replace(/\s+/g, '');
  if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) return ctx.reply(msg.invalidCodeFormat(CODE_LENGTH), HTML);
  const session = await getSession(ctx.from.id);
  if (!session?.phone_request_id) return resumeQuestionnaire(ctx, { ...session, state: null });

  const cfg = await getConfig();
  let status;
  try {
    status = await checkCode(cfg.gatewayToken, session.phone_request_id, code);
  } catch (err) {
    console.error('[gateway]', err.message);
    await recordIncident({
      type: 'phone_verification_failed',
      reason: err.message,
      personId: ctx.person.id,
      telegramId: ctx.from.id,
      details: { phone: maskPhone(session.pending_phone) },
      error: err,
    });
    return ctx.reply(msg.genericError, HTML);
  }
  if (status === 'code_invalid') return ctx.reply(msg.wrongCode, { ...HTML, reply_markup: codeKeyboard() });
  if (status !== 'code_valid') return ctx.reply(msg.codeExpired, { ...HTML, reply_markup: codeKeyboard() });

  await savePhoneVerified(ctx.person.id, session.pending_phone);
  await updateSession(ctx.from.id, { pending_phone: null, phone_request_id: null, phone_code_sent_at: null, state: null });
  await logUser(ctx.person, 'vip.phone_verified', `Phone confirmed: ${maskPhone(session.pending_phone)}`, { details: { phone: maskPhone(session.pending_phone) } });
  ctx.person = (await getPerson(ctx.person.id)) ?? ctx.person;
  await ctx.reply(msg.profileDone(ctx.person.full_name), HTML);
  await showHome(ctx);
}

/** "Send a new code" */
export async function resendCode(ctx) {
  const session = await getSession(ctx.from.id);
  if (!session?.pending_phone) return resumeQuestionnaire(ctx, session);
  await answerPhone(ctx, session.pending_phone);
}

/** "Change number" */
export async function changeNumber(ctx) {
  await updateSession(ctx.from.id, { pending_phone: null, phone_request_id: null, phone_code_sent_at: null, state: null });
  await resumeQuestionnaire(ctx, { state: null });
}
