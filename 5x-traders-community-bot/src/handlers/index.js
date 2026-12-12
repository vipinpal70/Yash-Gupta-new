import { logUser } from '../log.js';
import * as msg from '../messages.js';
import { getAccess, getBrokerAccounts, getSession, isEmail, isLoginId, touchSession, updateSession, upsertPersonByTelegram } from '../people.js';
import { getConfig, getSettings } from '../settings.js';
import { onChatMember, onJoinRequest, onMyChatMember } from './channel.js';
import { onLoginAnswer, onLoginStart } from './login.js';
import { HTML, createScreen, detach, withUserLock } from './common.js';
import { deliverJoinLinks } from './join.js';
import { answerCode, answerName, answerPhone, changeNumber, questionnaireActive, questionnaireGate, resendCode, resumeQuestionnaire } from './questionnaire.js';
import { showHome } from './status.js';
import { askForAccount, recheckAll, retryLastAccount, startVerification, verifyAccount } from './verify.js';

export const COMMANDS = [
  { command: 'start', description: 'Welcome and your status' },
  { command: 'status', description: 'Your accounts and what’s missing' },
  { command: 'join', description: 'Get your personal join links' },
  { command: 'verify', description: 'Check your broker accounts again now' },
  { command: 'help', description: 'Show help' },
];

export function registerHandlers(bot) {
  // ---- Telegram group: join requests, joins/leaves, the bot added to chats ----
  bot.on('chat_join_request', onJoinRequest);
  bot.on('chat_member', onChatMember);
  bot.on('my_chat_member', onMyChatMember);

  // Everything else only works in private chats.
  const pm = bot.chatType('private');

  // Every private message / button: the person (created on first contact), their session, and the global block.
  pm.use(async (ctx, next) => {
    if (!ctx.from || ctx.from.is_bot || !(ctx.message || ctx.callbackQuery)) return next();
    const person = await upsertPersonByTelegram(ctx.from, { started: true });
    if (await touchSession(ctx.from.id, person.id)) {
      await logUser(person, 'vip.started', 'Started the 5X Traders community bot', { details: { username: ctx.from.username ?? null } });
    }
    ctx.person = person;
    if (Number(person.is_blocked) === 1) {
      if (ctx.callbackQuery) await ctx.answerCallbackQuery().catch(() => {});
      return ctx.reply(msg.blocked, HTML);
    }
    await next();
  });

  // "Log in with Telegram" on the website: Yes / No on the login question. Before everything else, so it works even
  // in the middle of the questionnaire.
  pm.callbackQuery(/^tl:(y|n):(\d+)$/, (ctx) => onLoginAnswer(ctx, ctx.match[2], ctx.match[1] === 'y'));

  // Buttons answer the spinner first.
  pm.on('callback_query', async (ctx, next) => {
    await ctx.answerCallbackQuery().catch(() => {});
    await next();
  });

  // ---- commands ----

  pm.command('start', async (ctx) => {
    // t.me/<bot>?start=login_<token> from the website's "Log in with Telegram".
    if (typeof ctx.match === 'string' && ctx.match.startsWith('login_')) {
      const s = await getSettings();
      return onLoginStart(ctx, ctx.match.slice(6), s['site.name']);
    }
    if (await questionnaireGate(ctx)) return;
    await updateSession(ctx.from.id, { state: null });
    const accounts = await getBrokerAccounts(ctx.person.id);
    // Connected a broker on the website but never checked for the community: check now.
    if (accounts.length && !(await getAccess(ctx.person.id, 'vip'))) return detach(ctx, () => recheckAll(ctx));
    await showHome(ctx);
  });

  pm.command('status', async (ctx) => {
    if (await questionnaireGate(ctx)) return;
    await showHome(ctx);
  });

  pm.command('join', async (ctx) => {
    if (await questionnaireGate(ctx)) return;
    await withUserLock(ctx, () => deliverJoinLinks(ctx));
  });

  pm.command('verify', async (ctx) => {
    if (await questionnaireGate(ctx)) return;
    detach(ctx, () => recheckAll(ctx));
  });

  pm.command('help', (ctx) => ctx.reply(msg.help, HTML));

  // ---- questionnaire buttons ----

  pm.callbackQuery('q_resend', (ctx) => withUserLock(ctx, () => resendCode(ctx)));
  pm.callbackQuery('q_change', (ctx) => changeNumber(ctx));

  // Every other button waits until the questionnaire is done.
  pm.on('callback_query:data', async (ctx, next) => {
    if (await questionnaireGate(ctx)) return;
    await next();
  });

  // ---- buttons ----

  pm.callbackQuery('home', async (ctx) => {
    await updateSession(ctx.from.id, { state: null });
    await showHome(ctx, createScreen(ctx));
  });
  pm.callbackQuery('status', (ctx) => showHome(ctx, createScreen(ctx)));
  pm.callbackQuery('verify', (ctx) => startVerification(ctx, createScreen(ctx)));
  pm.callbackQuery(/^verify:(elefin|xm|coinswitch)$/, (ctx) => askForAccount(ctx, ctx.match[1], createScreen(ctx)));
  pm.callbackQuery('recheck', (ctx) => detach(ctx, () => recheckAll(ctx, createScreen(ctx))));
  pm.callbackQuery('retry_account', async (ctx) => {
    const session = await getSession(ctx.from.id);
    detach(ctx, () => retryLastAccount(ctx, session, createScreen(ctx)));
  });
  pm.callbackQuery('join', (ctx) => withUserLock(ctx, () => deliverJoinLinks(ctx, createScreen(ctx))));
  // Old or unknown buttons: back home.
  pm.on('callback_query:data', (ctx) => showHome(ctx, createScreen(ctx)));

  // ---- typed input ----

  // Phone shared with the "Share my phone number" button.
  pm.on('message:contact', async (ctx) => {
    if (!(await questionnaireActive(ctx.person))) return showHome(ctx);
    if (!ctx.person.full_name) return resumeQuestionnaire(ctx);
    // Only their own number counts.
    if (ctx.message.contact.user_id && String(ctx.message.contact.user_id) !== String(ctx.from.id)) return ctx.reply(msg.invalidPhone, HTML);
    await withUserLock(ctx, () => answerPhone(ctx, ctx.message.contact.phone_number));
  });

  pm.on('message:text', async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) return ctx.reply(msg.help, HTML);
    const session = await getSession(ctx.from.id);

    if (await questionnaireActive(ctx.person)) {
      if (session?.state === 'q_name' && !ctx.person.full_name) return answerName(ctx, text);
      if (session?.state === 'q_phone' && ctx.person.full_name) return withUserLock(ctx, () => answerPhone(ctx, text));
      if (session?.state === 'q_code' && ctx.person.full_name) return withUserLock(ctx, () => answerCode(ctx, text));
      return resumeQuestionnaire(ctx, session);
    }

    // An email or an XM account ID is accepted any time; otherwise only if we were waiting for one.
    const cfg = await getConfig();
    const compact = text.replace(/\s+/g, '');
    const kind =
      session?.state === 'awaiting_xm' ? 'xm'
      : isEmail(text) ? 'elefin'
      : isLoginId(compact) && cfg.brokers.xm.enabled ? 'xm'
      : session?.state === 'awaiting_email' ? 'elefin'
      : null;
    if (kind) return detach(ctx, () => verifyAccount(ctx, kind, kind === 'xm' ? compact : text));
    await showHome(ctx);
  });
}
