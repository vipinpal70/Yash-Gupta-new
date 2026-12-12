import { exec, rows } from './db.js';
import { env } from './env.js';
import { defaultSettings } from '../../lib/schema.mjs';

/*
 * Settings live in the shared `settings` table (namespaced keys, edited in /spaceship).
 * Read with a short cache so admin changes apply within ~15 seconds, without a restart.
 */

const DEFAULTS = Object.fromEntries(defaultSettings.map(([k, v]) => [k, v]));
const SECRET_KEYS = new Set(defaultSettings.filter((d) => d[2]).map((d) => d[0]));
const HELP = Object.fromEntries(defaultSettings.map(([k, , , d]) => [k, d]));
const CACHE_MS = 15_000;

let cache = null;
let cacheAt = 0;
let loading = null;

/** Every setting (defaults filled in). Cached for 15 s; `fresh: true` reads the database now. */
export async function getSettings({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cacheAt < CACHE_MS) return cache;
  loading ??= (async () => {
    try {
      const list = await rows('SELECT `key`, `value` FROM settings');
      const out = { ...DEFAULTS };
      for (const r of list) if (r.value !== null) out[r.key] = r.value;
      cache = out;
      cacheAt = Date.now();
      return out;
    } finally {
      loading = null;
    }
  })();
  return loading;
}

export async function getSetting(key, opts) {
  return (await getSettings(opts))[key] ?? '';
}

/** Upserts one setting written by the bot itself (bot username, heartbeat). */
export async function setSetting(key, value) {
  await exec(
    'INSERT INTO settings (`key`, `value`, is_secret, description, updated_by) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updated_by = VALUES(updated_by)',
    [key, String(value ?? ''), SECRET_KEYS.has(key) ? 1 : 0, HELP[key] ?? null, 'community_bot'],
  );
  if (cache) cache[key] = String(value ?? '');
}

export const flag = (v) => v === '1' || v === 'true';
export const num = (v, fallback = 0) => {
  const n = Number(v);
  return v !== undefined && v !== null && v !== '' && Number.isFinite(n) ? n : fallback;
};

const normalizeUrl = (url) => String(url ?? '').trim().replace(/\/+$/, '');

/** Telegram refuses URL buttons that point at localhost / private hosts, so only public http(s) URLs count. */
export function isButtonUrl(url) {
  try {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol)) return false;
    return !/^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.)/i.test(u.hostname) && u.hostname.includes('.');
  } catch {
    return false;
  }
}

/** Everything the bot needs from settings, as one object. */
export function botConfig(s) {
  const site = normalizeUrl(s['site.public_url']);
  return {
    botToken: env.botToken || (s['community.bot_token'] || '').trim(),
    botUsername: (s['community.bot_username'] || '').replace(/^@/, '').trim(),
    siteUrl: isButtonUrl(site) ? site : '',
    siteUrlRaw: site,
    discord: {
      enabled: flag(s['discord.enabled']),
      botToken: (s['discord.bot_token'] || '').trim(),
      guildId: (s['discord.guild_id'] || '').trim(),
      memberRoleId: (s['discord.member_role_id'] || '').trim(),
    },
    channel: {
      enabled: flag(s['telegram.channel_enabled']),
      channelId: (s['telegram.channel_id'] || '').trim(),
    },
    gatewayToken: (s['telegram.gateway_token'] || '').trim(),
    questionnaire: flag(s['vip.questionnaire_enabled']),
    linkTtlMinutes: Math.max(5, num(s['vip.join_link_ttl_minutes'], 60)),
    maxChecksPerHour: Math.max(1, num(s['vip.max_checks_per_hour'], 10)),
    brokers: {
      elefin: { enabled: flag(s['broker.elefin.enabled']), signupUrl: (s['broker.elefin.signup_url'] || '').trim() },
      xm: { enabled: flag(s['broker.xm.enabled']), signupUrl: (s['broker.xm.signup_url'] || '').trim() },
      coinswitch: { enabled: flag(s['broker.coinswitch.enabled']), signupUrl: (s['broker.coinswitch.signup_url'] || '').trim() },
    },
  };
}

export async function getConfig(opts) {
  return botConfig(await getSettings(opts));
}

/** Discord joins are offered when Discord is on and the website can run "Login with Discord". */
export const discordReady = (c) => c.discord.enabled && !!c.discord.botToken && !!c.discord.guildId;
export const channelReady = (c) => c.channel.enabled && !!c.channel.channelId;
