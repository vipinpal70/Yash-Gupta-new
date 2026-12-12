import { exec, one } from '../db.js';
import { logActivity } from '../log.js';
import { esc } from '../messages.js';
import { HTML } from './common.js';

/*
 * "Log in with Telegram" on the website (lib/member/telegramLogin.ts):
 *   1. the website creates a telegram_logins row and opens t.me/<this bot>?start=login_<token>;
 *   2. here: /start login_<token> records who opened it and asks "Log in?" with Yes / No;
 *   3. Yes / No is written to the row (approved / denied); the waiting browser polls it and signs in.
 * Only the Telegram account that opened the request can answer it. The question stops someone from logging a browser
 * of theirs in with a link they talked you into opening.
 */

const SELECT = 'SELECT *, (expires_at < UTC_TIMESTAMP()) AS expired FROM telegram_logins';

const ACTION = {
  login: 'log in to the website with this Telegram account',
  connect: 'connect this Telegram account to an account on the website',
  confirm: 'confirm a sign-in on the website',
};

/** /start login_<token> */
export async function onLoginStart(ctx, token, siteName) {
  const from = ctx.from;
  const r = await one(`${SELECT} WHERE token = ?`, [String(token).slice(0, 48)]);
  let problem = null;
  if (!r) problem = 'This login link isn’t valid. Go back to the website and tap <b>Log in with Telegram</b> again.';
  else if (Number(r.expired)) problem = '⌛ This login link has expired. Go back to the website and tap <b>Log in with Telegram</b> again.';
  else if (r.status !== 'pending' && !(r.status === 'opened' && String(r.telegram_id) === String(from.id)))
    problem = 'This login link was already used. Go back to the website and start again if you still need to log in.';
  if (problem) return ctx.reply(problem, HTML);

  await exec(
    `UPDATE telegram_logins SET status = 'opened', telegram_id = ?, telegram_username = ?, telegram_first_name = ?, telegram_last_name = ?, opened_at = UTC_TIMESTAMP()
     WHERE id = ?`,
    [String(from.id), from.username ?? null, from.first_name ?? null, from.last_name ?? null, r.id],
  );
  const sent = await ctx.reply(
    `🔐 <b>${esc(siteName || 'Yash Gupta')}</b>\n\nSomeone asked to ${ACTION[r.purpose] ?? ACTION.login} just now.\n\nTap <b>Yes</b> only if it was you, on your own device.`,
    {
      ...HTML,
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Yes, it’s me', callback_data: `tl:y:${r.id}` },
            { text: '✖️ No', callback_data: `tl:n:${r.id}` },
          ],
        ],
      },
    },
  );
  if (sent?.message_id) await exec('UPDATE telegram_logins SET prompt_message_id = ? WHERE id = ?', [sent.message_id, r.id]);
}

/** tl:y:<id> / tl:n:<id> */
export async function onLoginAnswer(ctx, id, yes) {
  const r = await one(`${SELECT} WHERE id = ?`, [id]);
  let res;
  if (!r || String(r.telegram_id) !== String(ctx.from.id) || r.status !== 'opened') res = 'invalid';
  else if (Number(r.expired)) res = 'expired';
  else {
    await exec("UPDATE telegram_logins SET status = ?, answered_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'opened'", [yes ? 'approved' : 'denied', id]);
    res = yes ? 'approved' : 'denied';
    await logActivity({
      source: 'website',
      action: yes ? 'member.telegram_approved' : 'member.telegram_denied',
      actorType: 'user',
      actorId: String(ctx.from.id),
      personId: ctx.person?.id ?? null,
      telegramId: String(ctx.from.id),
      summary: `Telegram login (${r.purpose}) ${yes ? 'approved' : 'declined'} in the 5X Traders bot`,
    });
  }
  await ctx.answerCallbackQuery({ text: res === 'approved' ? 'Logged in' : '' }).catch(() => {});
  const text =
    res === 'approved'
      ? '✅ <b>Done.</b> Go back to your browser: you’re being logged in automatically.'
      : res === 'denied'
        ? '✖️ Declined. Nobody was logged in.'
        : res === 'expired'
          ? '⌛ This login request expired. Start again on the website.'
          : 'This login request is no longer valid.';
  await ctx.editMessageText(text, HTML).catch(() => {});
}
