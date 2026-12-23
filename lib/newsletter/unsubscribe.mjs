// Signed unsubscribe links: /newsletter/unsubscribe?e=<email, base64url>&t=<HMAC>. The HMAC key comes from
// SESSION_SECRET, so a link only works for the address it was made for and can't be guessed for another one.

import { createHmac, timingSafeEqual } from 'node:crypto';

const norm = (email) => String(email || '').trim().toLowerCase();

function secret(env) {
  const s = env.SESSION_SECRET || '';
  if (s.length < 16) throw new Error('SESSION_SECRET must be set (16+ characters) to sign unsubscribe links');
  return s;
}

const sign = (email, env) => createHmac('sha256', `newsletter-unsubscribe:${secret(env)}`).update(norm(email)).digest('base64url').slice(0, 32);

/** Links for one recipient: `page` (in the footer) and `oneClick` (List-Unsubscribe header, RFC 8058 POST). */
export function unsubscribeLinks(siteUrl, email, env = process.env) {
  const q = `e=${Buffer.from(norm(email)).toString('base64url')}&t=${sign(email, env)}`;
  return { page: `${siteUrl}/newsletter/unsubscribe?${q}`, oneClick: `${siteUrl}/api/newsletter/unsubscribe?${q}` };
}

/** The email a link was made for, or null when it's been tampered with. */
export function verifyUnsubscribe(e, t, env = process.env) {
  try {
    const email = norm(Buffer.from(String(e || ''), 'base64url').toString('utf8'));
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) return null;
    const want = Buffer.from(sign(email, env));
    const got = Buffer.from(String(t || ''));
    return got.length === want.length && timingSafeEqual(got, want) ? email : null;
  } catch {
    return null;
  }
}
