// Sends newsletter emails through the SMTP mailbox in .env (SENDER_EMAIL, EMAIL_PASSWORD, SMTP_SERVER, SMTP_PORT).
// Each email gets its own Message-ID, a hidden reference and one-click unsubscribe headers (RFC 8058), so Gmail
// doesn't fold repeated content behind "…" and offers its own Unsubscribe button.

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { GRACE_HOURS } from './config.mjs';
import { esc, HERO_CID } from './render.mjs';
import { fmtWhen } from './time.mjs';

// Next and the worker both run from the project folder; next to this file is the fallback for the worker run from
// elsewhere (inside a Next bundle import.meta.url may not point at the source tree).
function heroPath() {
  const fromCwd = resolve(process.cwd(), 'public', 'newsletter', 'hero.png');
  if (existsSync(fromCwd)) return fromCwd;
  try {
    return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'newsletter', 'hero.png');
  } catch {
    return fromCwd;
  }
}
export const HERO_PATH = heroPath();

const SMTP_KEYS = ['SENDER_EMAIL', 'EMAIL_PASSWORD', 'SMTP_SERVER', 'SMTP_PORT'];

/**
 * SMTP settings in .env files that are read differently from how they look. In an unquoted value everything from a
 * "#" on is taken as a comment, so a password like abc#123 is read as abc and the login fails (535). `files` are in
 * load order ({ name, text }; .env.local before .env): each setting is checked in the file it is read from. Never
 * returns a value. The worker runs this on its .env files and reports the result in its heartbeat for Spaceship.
 */
export function smtpEnvProblems(files) {
  const out = [];
  const seen = new Set();
  for (const { name, text } of files) {
    for (const line of String(text).split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*)$/);
      if (!m || !SMTP_KEYS.includes(m[1]) || seen.has(m[1])) continue;
      seen.add(m[1]);
      if (!/^["'`]/.test(m[2]) && /(^|\S)#/.test(m[2])) out.push(`${m[1]} in ${name} has a # but no quotes, so the part from the # on is dropped: put the value in double quotes and restart`);
    }
  }
  return out;
}

export function createTransport(smtp) {
  if (!smtp.ready) throw new Error('SMTP isn’t set up: SENDER_EMAIL, EMAIL_PASSWORD, SMTP_SERVER and SMTP_PORT must be in the server’s .env');
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
    authMethod: 'LOGIN', // GoDaddy hangs up on a failed AUTH PLAIN; LOGIN returns a readable 535
    pool: true,
    maxConnections: 1,
    maxMessages: 20, // GoDaddy refuses more after about 25 emails in one session (452): reconnect before that
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 60_000,
  });
}

/**
 * What a send error means:
 *   recipient  this address is bad (mark it failed, carry on)
 *   session    too many emails over this connection (reconnect and carry on)
 *   limit      the mailbox hit its sending limit (stop for a while)
 *   auth       wrong password / SMTP turned off (stop and raise an incident)
 *   transient  network or temporary server problem (retry later)
 */
export function classifyError(err) {
  const msg = `${err?.response || ''} ${err?.message || ''}`;
  // The recipient's mailbox is full (552, x.2.2): that member's problem, not the sender's quota.
  if (err?.responseCode === 552 || /\b[45]\.2\.2\b/.test(msg) || /mailbox (is )?full/i.test(msg)) return 'recipient';
  if (/\b(single|new) session\b/i.test(msg)) return 'session';
  if (/\b(limits?|quota|too many|exceeded)\b/i.test(msg)) return 'limit';
  if (err?.code === 'EAUTH' || err?.responseCode === 535) return 'auth';
  if (err?.code === 'EENVELOPE' || [501, 550, 551, 553].includes(err?.responseCode)) return 'recipient';
  return 'transient';
}

export const newRef = (prefix = 'nl') => `${prefix}-${Date.now().toString(36)}-${randomBytes(5).toString('hex')}`;

/** Fills the per-recipient placeholders. */
export function personalize(body, { unsubscribeUrl, ref }) {
  return body.replaceAll('%%UNSUBSCRIBE_URL%%', unsubscribeUrl).replaceAll('%%REF%%', ref);
}

/**
 * How a scheduled edition will go out, for its preview banner: 'scheduled' (on its own at send_at), 'off' (its
 * newsletter is switched off) or 'earlier' (its send time is more than GRACE_HOURS ago: built for an earlier week,
 * or the worker was stopped). The last two go out only when an admin sends them. force_send is 1 for Send now (goes
 * out however late) and 2 for a time picked in Spaceship (the grace applies to it too).
 * @param e  { kind, send_at: Date, force_send }
 */
export function sendMode(e, cfg, now = new Date()) {
  if (e.force_send === 1) return 'scheduled';
  if (e.send_at.getTime() < now.getTime() - GRACE_HOURS * 3_600_000) return 'earlier';
  return e.force_send || cfg[e.kind]?.enabled ? 'scheduled' : 'off';
}

/**
 * Adds the yellow preview note (who gets it, when, and the build notes) to the top of a built edition.
 * @param e     { kind, html, text_body, send_at: Date, force_send, notes }
 * @param opts  { cfg, recipients: number, now? }
 * @returns {{ html: string, text: string, mode: string }}
 */
export function withPreviewBanner(e, { cfg, recipients, now = new Date() }) {
  const n = `${recipients} member${recipients === 1 ? '' : 's'}`;
  const mode = sendMode(e, cfg, now);
  const panel = `<a href="${esc(cfg.siteUrl)}/spaceship/newsletter" style="color:#5C4400">Spaceship → Newsletter</a>`;
  const lead = {
    scheduled: [`<b>Preview.</b> This goes to ${n} on ${esc(fmtWhen(e.send_at))}. To stop or rebuild it, open ${panel}.`, `PREVIEW: goes to ${n} on ${fmtWhen(e.send_at)}.`],
    off: [`<b>Preview.</b> This newsletter is switched off, so this edition only goes out (to ${n}) if you press Send in ${panel}.`, `PREVIEW: this newsletter is switched off; it goes out (to ${n}) only if you press Send in Spaceship.`],
    earlier: [`<b>Preview of an earlier edition.</b> It isn’t sent on its own: to send it to ${n}, press Send in ${panel}.`, `PREVIEW of an earlier edition: it isn't sent on its own. Press Send in Spaceship to send it to ${n}.`],
  }[mode];
  const notes = e.notes ? String(e.notes).replace(/\n/g, ' · ') : '';
  const banner = `<div style="background:#FFF4D6;border-bottom:1px solid #F2D27A;padding:12px 16px;font:14px/20px Helvetica,Arial,sans-serif;color:#5C4400;text-align:center">
${lead[0]}${notes ? `<br><span style="font-size:12px">Notes: ${esc(notes)}</span>` : ''}</div>`;
  return {
    html: String(e.html).replace(/(<body[^>]*>)/, `$1\n${banner}`),
    text: `${lead[1]}${notes ? `\nNotes: ${notes}` : ''}\n\n${e.text_body ?? ''}`,
    mode,
  };
}

/**
 * @param transport  createTransport()
 * @param m          { fromName, fromEmail, to, subject, html, text, unsubscribeUrl, oneClickUrl, ref }
 */
export async function sendEmail(transport, m) {
  const html = personalize(m.html, m);
  const text = personalize(m.text, m);
  const domain = m.fromEmail.split('@')[1] || 'localhost';
  const headers = { 'X-Entity-Ref-ID': m.ref };
  if (m.oneClickUrl) {
    headers['List-Unsubscribe'] = `<${m.oneClickUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }
  const attachments = html.includes(`cid:${HERO_CID}`) && existsSync(HERO_PATH) ? [{ filename: 'hero.png', path: HERO_PATH, cid: HERO_CID, contentDisposition: 'inline' }] : [];
  const info = await transport.sendMail({
    from: { name: m.fromName, address: m.fromEmail },
    to: m.to,
    subject: m.subject,
    html,
    text,
    headers,
    attachments,
    messageId: `<${m.ref}@${domain}>`,
  });
  return { messageId: info.messageId, response: String(info.response || '').slice(0, 200) };
}
