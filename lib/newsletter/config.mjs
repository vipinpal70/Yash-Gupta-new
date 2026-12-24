// Newsletter settings (newsletter.* in the settings table, edited in Spaceship → Newsletter → Settings) and the
// SMTP mailbox (.env.local / .env on the server: SENDER_EMAIL, EMAIL_PASSWORD, SMTP_SERVER, SMTP_PORT).
// Used by scripts/newsletter-worker.mjs and by Spaceship, so it is plain JavaScript.

import { defaultSettings } from '../schema.mjs';
import { parseDay, parseTime } from './time.mjs';

// Defaults for settings not in the database yet (the worker's migrate inserts them; --preview may run before it).
const DEFAULTS = Object.fromEntries(defaultSettings.filter(([k]) => k.startsWith('newsletter.')).map(([k, v]) => [k, v]));

/** The name in the newsletters (header, footer, mentors, default sender). The website's own name is site.name. */
export const BRAND = 'The Traders Circle By YG';

export const KINDS = {
  trades: { label: 'Trade results', defaultDay: 'tue', defaultTime: '10:00' },
  week: { label: 'Week ahead', defaultDay: 'mon', defaultTime: '07:00' },
};

// A scheduled edition still goes out on its own this long after its send time (worker restarts, retries); one
// later than that, or built for an earlier week in Spaceship, only goes out when an admin presses Send.
export const GRACE_HOURS = 6;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** "a@x.com, b@y.com" → ["a@x.com", "b@y.com"] (lower-cased, no duplicates), and what isn't an address. */
export function parseAddresses(v) {
  const all = [...new Set(String(v || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  return { valid: all.filter((x) => EMAIL.test(x) && x.length <= 254), invalid: all.filter((x) => !EMAIL.test(x) || x.length > 254) };
}

const flag = (v) => v === '1' || v === 'true';
const num = (v, d) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const list = (v) => parseAddresses(v).valid;

/** @param {Record<string,string>} s settings  @param {Record<string,string|undefined>} env process.env */
export function newsletterConfig(settings, env = process.env) {
  const s = { ...DEFAULTS, ...settings };
  const kind = (k) => ({
    enabled: flag(s[`newsletter.${k}_enabled`]),
    day: parseDay(s[`newsletter.${k}_day`]) ?? parseDay(KINDS[k].defaultDay),
    time: parseTime(s[`newsletter.${k}_time`]) ?? KINDS[k].defaultTime,
  });
  const site = (s['newsletter.site_url'] || s['site.public_url'] || 'https://thetradercircle.com').trim().replace(/\/+$/, '');
  const previews = list(s['newsletter.preview_emails']);
  return {
    trades: kind('trades'),
    week: kind('week'),
    previewHours: clamp(num(s['newsletter.preview_hours'], 3), 0, 48),
    previewEmails: previews.length ? previews : list(env.RECIPIENT_EMAIL),
    verifiedOnly: s['newsletter.verified_only'] === undefined ? true : flag(s['newsletter.verified_only']),
    dailyLimit: Math.max(1, Math.floor(num(s['newsletter.daily_limit'], 480))),
    intervalSeconds: clamp(num(s['newsletter.send_interval_seconds'], 3), 0.5, 120),
    fromName: (s['newsletter.from_name'] || BRAND).replace(/[<>"]/g, '').trim(),
    lots: num(s['newsletter.lot_size'], 1) > 0 ? num(s['newsletter.lot_size'], 1) : 1,
    siteUrl: /^https?:\/\//.test(site) ? site : `https://${site}`,
    marathon: {
      enabled: s['newsletter.marathon_enabled'] === undefined ? true : flag(s['newsletter.marathon_enabled']),
      nextBatch: /^\d{4}-\d{2}-\d{2}$/.test(s['newsletter.marathon_next_batch'] || '') ? s['newsletter.marathon_next_batch'] : '',
      fee: (s['newsletter.marathon_fee'] || '').trim(),
      url: (s['newsletter.marathon_url'] || 'https://tradersmarathon.thetradercircle.com/').trim(),
    },
    social: {
      telegram: s['site.telegram_url'] || 'https://t.me/YashGuptaTrader',
      instagram: s['site.instagram_url'] || 'https://www.instagram.com/iiamyashgupta',
      youtube: s['site.youtube_url'] || 'https://www.youtube.com/@iamyashgupta',
    },
    // The AI that writes the week-ahead commentary: the support assistant's key (Support → AI & settings).
    ai: {
      apiKey: (s['support.ai_api_key'] || env.AIMLAPI_KEY || '').trim(),
      baseUrl: (s['support.ai_base_url'] || 'https://api.aimlapi.com/v1').trim().replace(/\/+$/, ''),
      model: (s['newsletter.ai_model'] || s['support.ai_model'] || 'gpt-4o-mini').trim(),
    },
    smtp: smtpConfig(env),
  };
}

export function smtpConfig(env = process.env) {
  const port = Number(env.SMTP_PORT || 465);
  return {
    host: (env.SMTP_SERVER || '').trim(),
    port,
    secure: port === 465,
    user: (env.SENDER_EMAIL || '').trim(),
    pass: env.EMAIL_PASSWORD || '',
    ready: !!(env.SMTP_SERVER && env.SENDER_EMAIL && env.EMAIL_PASSWORD),
  };
}
