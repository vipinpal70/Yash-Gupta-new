import { GrammyError, HttpError, InlineKeyboard } from 'grammy';
import { recordIncident } from '../log.js';
import * as msg from '../messages.js';

export const HTML = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } };

/**
 * One bot message per interaction, updated in place: button presses edit the message that holds the
 * button; typed input gets one new message, and later updates edit that message.
 */
export function createScreen(ctx) {
  let messageId = ctx.callbackQuery?.message?.message_id ?? null;
  return {
    async show(text, { keyboard, ...extra } = {}) {
      const options = { ...HTML, ...extra, reply_markup: keyboard ?? new InlineKeyboard() };
      if (messageId) {
        try {
          await ctx.api.editMessageText(ctx.chat.id, messageId, text, options);
          return;
        } catch (err) {
          if (err instanceof GrammyError && err.description.includes('message is not modified')) return;
          // Can't be edited (deleted, too old, …): send a new one.
        }
      }
      const sent = await ctx.reply(text, options);
      messageId = sent.message_id;
    },
  };
}

/* ------------------------------------------------------------------ one task per user at a time */

const busy = new Set();

/** Runs fn unless this user already has a task running (double taps, impatient re-sends). */
export async function withUserLock(ctx, fn) {
  const id = String(ctx.from.id);
  if (busy.has(id)) return;
  busy.add(id);
  try {
    await fn();
  } finally {
    busy.delete(id);
  }
}

/**
 * grammY's polling handles updates one after another, so a slow broker check (XM can take many seconds)
 * would hold up everyone else. Long tasks run detached instead; their errors go to the same handler as
 * bot.catch.
 */
export function detach(ctx, fn) {
  withUserLock(ctx, fn).catch((err) => reportError(err, ctx));
}

/** bot.catch and detached tasks: log, record a bot_error incident, tell the user something went wrong. */
export async function reportError(err, ctx) {
  const e = err?.error ?? err;
  if (e instanceof GrammyError) console.error('[telegram] request error:', e.description);
  else if (e instanceof HttpError) console.error('[telegram] network error:', e.message);
  else console.error('[bot] unhandled error:', e);
  await recordIncident({
    type: 'bot_error',
    reason: String(e?.description ?? e?.message ?? e).slice(0, 255),
    personId: ctx?.person?.id ?? null,
    telegramId: ctx?.from?.id ?? null,
    details: { update: ctx?.update ? Object.keys(ctx.update).filter((k) => k !== 'update_id') : null },
    error: e,
  });
  if (ctx?.chat?.type === 'private') await ctx.reply(msg.genericError, HTML).catch(() => {});
}

/* ------------------------------------------------------------------ keyboards */

/** "Manage on the website" → <site.public_url>/account (only when a public website URL is set). */
export function addWebsiteButton(keyboard, cfg, label = '🌐 Manage on the website') {
  if (cfg.siteUrl) keyboard.row().url(label, `${cfg.siteUrl}/account`);
  return keyboard;
}

export const backKeyboard = () => new InlineKeyboard().text('⬅️ Back', 'home');
