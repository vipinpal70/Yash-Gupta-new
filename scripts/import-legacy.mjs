// Migrates the two legacy apps into the shared database:
//   VIP bot           ../tg-discord-automation   (people, broker accounts, 5X Traders access, Discord / group members,
//                                                 bot sessions, verification history, incidents, settings, rules)
//   Exclusive videos  ../exclusive-video         (members, broker accounts, video access, videos, deliveries,
//                                                 page checks, CoinSwitch leads, settings, rules)
//
//   npm run db:import-legacy                     preview: reads everything, prints what it WOULD write, writes nothing
//   npm run db:import-legacy -- --apply          writes into the shared database
//   options:  --only=vip | --only=videos         one app only
//             --vip-env=PATH --videos-env=PATH    the legacy env files, when the folders aren't next to this repo
//             --verbose                           print every step, not only the summary
//
// The legacy databases are opened READ ONLY (SET SESSION TRANSACTION READ ONLY) and never changed. Their connection
// details come from the legacy apps' own env files:
//   ../tg-discord-automation/.env    DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD
//   ../exclusive-video/.env.local    DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASS
// The shared database comes from this app's .env.local.
//
// Safe to run any number of times (e.g. once now and again right before the old apps are switched off):
//   - people are matched by Telegram ID, then by broker account, then by email (profile email or Elefin account email),
//     so members who already signed up on the new site are filled in, not duplicated; only empty fields are filled;
//   - broker accounts match on (broker, account); access rows are only created when missing;
//   - history (checks, incidents, deliveries) is copied row by row and rows already copied are skipped;
//   - settings are only filled while still empty, and eligibility rules only while unchanged from the default,
//     so anything already set in Spaceship wins.
// NOT migrated: admins (recreate them in Spaceship → Admins), sign-in codes, Discord invites / OAuth states
// (short-lived), and the elefin_clients cache (refreshed by the next sync).

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { defaultRules, migrate } from '../lib/schema.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const APPLY = flag('apply');
const VERBOSE = flag('verbose');
const ONLY = opt('only');
if (ONLY && !['vip', 'videos'].includes(ONLY)) throw new Error('--only must be vip or videos');

const root = path.resolve(import.meta.dirname, '..');
const readEnv = (file) => (fs.existsSync(file) ? dotenv.parse(fs.readFileSync(file)) : null);
const shared = readEnv(path.join(root, '.env.local'));
if (!shared) throw new Error('.env.local not found: the shared database settings are needed');
const vipFile = opt('vip-env') || path.join(root, '..', 'tg-discord-automation', '.env');
const vidFile = opt('videos-env') || path.join(root, '..', 'exclusive-video', '.env.local');
const vipEnv = ONLY === 'videos' ? null : readEnv(vipFile);
const vidEnv = ONLY === 'vip' ? null : readEnv(vidFile);

/* ------------------------------------------------------------ connections */

async function connect(env, passKey, readOnly) {
  // Remote hosts sometimes refuse a new connection; retry a few times with a pause.
  for (let attempt = 1; ; attempt++) {
    try {
      const c = await mysql.createConnection({
        host: env.DB_HOST,
        port: Number(env.DB_PORT || 3306),
        user: env.DB_USER,
        password: env[passKey],
        database: env.DB_NAME,
        timezone: 'Z',
        dateStrings: true,
        supportBigNumbers: true,
        bigNumberStrings: true,
      });
      if (readOnly) await c.query('SET SESSION TRANSACTION READ ONLY');
      return c;
    } catch (e) {
      if (attempt >= 5 || !['ETIMEDOUT', 'ER_ACCESS_DENIED_ERROR', 'ECONNRESET', 'ECONNREFUSED'].includes(e.code)) throw e;
      console.error(`  … ${env.DB_NAME}: ${e.code}, retrying (${attempt}/4)`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

const out = await connect(shared, 'DB_PASS', false);
const run = async (sql, params = []) => (await out.query(sql, params))[0];
await migrate(run);

/* ------------------------------------------------------------ plan, counters, writes */

const lines = [];
const counts = {};
const count = (k, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
const note = (s) => lines.push(s);
let fakeId = 0;

/** Runs a write (or, in preview, records it and returns a placeholder id so later steps can refer to it). */
async function write(kind, desc, sql, params) {
  count(kind);
  note(`${APPLY ? '+' : '·'} ${desc}`);
  if (APPLY) return run(sql, params);
  return { insertId: `new${++fakeId}`, affectedRows: 1 };
}

const cols = (obj) => Object.entries(obj).filter(([, v]) => v !== undefined);
const insertSql = (table, pairs, ignore = false) =>
  `INSERT ${ignore ? 'IGNORE ' : ''}INTO ${table} (${pairs.map(([k]) => `\`${k}\``).join(', ')}) VALUES (${pairs.map(() => '?').join(', ')})`;
const lower = (v) => (v == null || v === '' ? null : String(v).trim().toLowerCase());

/* ------------------------------------------------------------ people */

// What this run has created (only matters in preview, where nothing is written).
const planned = { tg: new Map(), broker: new Map(), email: new Map() };
const plannedFields = new Map();

async function findPerson({ telegramId, brokerKey, email }) {
  if (telegramId) {
    const tg = String(telegramId);
    if (planned.tg.has(tg)) return planned.tg.get(tg);
    const p = (await run('SELECT id FROM people WHERE telegram_id = ?', [tg]))[0];
    if (p) return p.id;
  }
  if (brokerKey) {
    const k = brokerKey.join(':');
    if (planned.broker.has(k)) return planned.broker.get(k);
    const b = (await run('SELECT person_id FROM broker_accounts WHERE broker = ? AND account_ref = ?', brokerKey))[0];
    if (b) return b.person_id;
  }
  const e = lower(email);
  if (e) {
    if (planned.email.has(e)) return planned.email.get(e);
    const p = (await run('SELECT id FROM people WHERE LOWER(email) = ? ORDER BY id LIMIT 1', [e]))[0];
    if (p) return p.id;
    const b = (await run("SELECT person_id FROM broker_accounts WHERE broker = 'elefin' AND account_ref = ? LIMIT 1", [e]))[0];
    if (b) return b.person_id;
  }
  return null;
}

/** Finds the person (Telegram → broker account → email) or creates one. Fills empty fields only. */
async function ensurePerson({ telegramId, brokerKey, email, fields, source }) {
  const id = await findPerson({ telegramId, brokerKey, email });
  if (id) {
    const current = String(id).startsWith('new') ? plannedFields.get(id) ?? {} : (await run('SELECT * FROM people WHERE id = ?', [id]))[0] ?? {};
    const sets = [];
    const vals = [];
    for (const [k, v] of Object.entries(fields)) {
      if (v == null || v === '' || (current[k] != null && current[k] !== '')) continue;
      if (k === 'telegram_id' && current.telegram_id) continue;
      sets.push(`\`${k}\` = ?`);
      vals.push(v);
    }
    // A Telegram ID can only be added if no other person has it.
    if (telegramId && !current.telegram_id) {
      const other = (await run('SELECT id FROM people WHERE telegram_id = ? AND id <> ?', [String(telegramId), id]))[0];
      if (other) note(`! Telegram ${telegramId} is on person #${other.id}, not added to person #${id}`);
      else (sets.push('`telegram_id` = ?'), vals.push(String(telegramId)));
    }
    if (sets.length) await write('people_updated', `person #${id}: fill ${sets.length} empty field(s)`, `UPDATE people SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
    remember(id, { telegramId, brokerKey, email });
    return id;
  }
  const data = cols({ telegram_id: telegramId ? String(telegramId) : undefined, first_source: source, ...fields }).filter(([, v]) => v != null && v !== '');
  const r = await write('people_new', `new person (${telegramId ? `Telegram ${telegramId}` : brokerKey ? brokerKey.join(':') : lower(email)})`, insertSql('people', data), data.map(([, v]) => v));
  const newId = r.insertId;
  if (!APPLY) plannedFields.set(newId, Object.fromEntries(data));
  remember(newId, { telegramId, brokerKey, email });
  return newId;
}

function remember(id, { telegramId, brokerKey, email }) {
  if (telegramId) planned.tg.set(String(telegramId), id);
  if (brokerKey) planned.broker.set(brokerKey.join(':'), id);
  if (lower(email)) planned.email.set(lower(email), id);
}

const brokerRef = (broker, ref) => (ref == null || ref === '' ? null : broker === 'elefin' ? String(ref).trim().toLowerCase() : String(ref).trim());

async function ensureBrokerAccount(personId, broker, ref, fields) {
  const key = brokerRef(broker, ref);
  if (!personId || !key) return null;
  const planKey = `${broker}:${key}`;
  if (planned.broker.has(planKey) && String(planned.broker.get(planKey)).startsWith('new') && !APPLY) return `acct:${planKey}`;
  const existing = (await run('SELECT id, person_id FROM broker_accounts WHERE broker = ? AND account_ref = ?', [broker, key]))[0];
  if (existing) {
    if (String(existing.person_id) !== String(personId)) note(`! ${broker} ${key} already belongs to person #${existing.person_id}; left as is`);
    return existing.id;
  }
  const data = cols({ person_id: personId, broker, account_ref: key, ...fields });
  const r = await write('broker_accounts', `${broker} account ${key} → person #${personId}`, insertSql('broker_accounts', data), data.map(([, v]) => v));
  planned.broker.set(planKey, personId);
  return r.insertId;
}

async function ensureAccess(personId, product, fields) {
  if (!personId) return;
  if (!String(personId).startsWith('new')) {
    const existing = (await run('SELECT id FROM product_access WHERE person_id = ? AND product = ?', [personId, product]))[0];
    if (existing) return;
  }
  const data = cols({ person_id: personId, product, ...fields });
  await write('product_access', `${product === 'vip' ? '5X Traders' : 'videos'} access (${fields.status}) → person #${personId}`, insertSql('product_access', data), data.map(([, v]) => v));
}

const realId = (id) => (id == null || String(id).startsWith('new') || String(id).startsWith('acct:') ? null : id);

/* ------------------------------------------------------------ settings and rules */

// Only settings that are still EMPTY are filled: a value in the new system (even the default, e.g. a switch left off
// on purpose) always wins over the legacy one.
async function importSetting(newKey, value, from) {
  if (value == null || value === '') return;
  const cur = (await run('SELECT `value` FROM settings WHERE `key` = ?', [newKey]))[0]?.value ?? '';
  if (cur === String(value)) return;
  if (cur !== '') return count('settings_kept');
  await write('settings', `setting ${newKey} ← ${from}`, 'INSERT INTO settings (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)', [newKey, String(value)]);
}

const ruleDefaults = new Map(defaultRules.map(([product, broker, key, , value, active]) => [`${product}/${broker}/${key}`, { value: String(value), active: Number(active) }]));
async function importRule(product, broker, ruleKey, value, active) {
  if (value == null) return;
  const cur = (await run('SELECT value, is_active FROM eligibility_rules WHERE product = ? AND broker = ? AND rule_key = ?', [product, broker, ruleKey]))[0];
  if (!cur) return;
  const def = ruleDefaults.get(`${product}/${broker}/${ruleKey}`);
  const same = String(cur.value) === String(value) && (active == null || Number(cur.is_active) === (active ? 1 : 0));
  if (same) return;
  if (def && (String(cur.value) !== def.value || Number(cur.is_active) !== def.active)) return count('rules_kept'); // changed in Spaceship
  await write(
    'rules',
    `rule ${product}/${broker}/${ruleKey} = ${value}${active == null ? '' : active ? ' (on)' : ' (off)'}`,
    `UPDATE eligibility_rules SET value = ?${active == null ? '' : ', is_active = ?'} WHERE product = ? AND broker = ? AND rule_key = ?`,
    active == null ? [String(value), product, broker, ruleKey] : [String(value), active ? 1 : 0, product, broker, ruleKey],
  );
}

/** Keys of history rows already copied, so each legacy row is copied once. */
async function existingKeys(sql, params, key) {
  return new Set((await run(sql, params)).map(key));
}

/* ------------------------------------------------------------ VIP bot */

if (vipEnv) {
  const vip = await connect(vipEnv, 'DB_PASSWORD', true);
  const q = async (sql) => (await vip.query(sql))[0];
  note(`--- VIP bot database "${vipEnv.DB_NAME}" (read only)`);

  const s = Object.fromEntries((await q('SELECT `key`, `value` FROM settings')).map((r) => [r.key, r.value]));
  const map = {
    elefin_enabled: 'broker.elefin.enabled', elefin_token: 'broker.elefin.api_token', elefin_api_base: 'broker.elefin.api_base', referral_link: 'broker.elefin.signup_url',
    xm_enabled: 'broker.xm.enabled', xm_api_token: 'broker.xm.api_token', xm_api_base: 'broker.xm.api_base', xm_signup_url: 'broker.xm.signup_url',
    questionnaire_enabled: 'vip.questionnaire_enabled', telegram_gateway_token: 'telegram.gateway_token',
    discord_enabled: 'discord.enabled', telegram_channel_enabled: 'telegram.channel_enabled', telegram_channel_id: 'telegram.channel_id',
    public_url: 'discord.public_url', discord_bot_token: 'discord.bot_token', discord_guild_id: 'discord.guild_id', discord_client_secret: 'discord.client_secret',
    discord_client_id: 'discord.client_id', discord_member_role_id: 'discord.member_role_id',
    discord_connect_link_ttl_minutes: 'vip.join_link_ttl_minutes', max_verification_attempts_per_hour: 'vip.max_checks_per_hour',
  };
  for (const [o, n] of Object.entries(map)) await importSetting(n, s[o], `vip:${o}`);
  await importRule('vip', 'xm', 'min_lots', s.xm_min_lots, null);
  await importRule('vip', 'xm', 'lots_window_days', s.xm_lots_window_days, null);
  if (s.xm_reject_archived != null) await importRule('vip', 'xm', 'reject_archived', '1', s.xm_reject_archived === '1');
  if (s.xm_require_balance != null) await importRule('vip', 'xm', 'require_balance', '1', s.xm_require_balance === '1');
  for (const c of await q('SELECT condition_key, threshold, is_active FROM conditions')) await importRule('vip', 'elefin', c.condition_key, Number(c.threshold), !!Number(c.is_active));

  for (const u of await q('SELECT * FROM tg_users ORDER BY created_at')) {
    const elefin = brokerRef('elefin', u.verified_email);
    const xm = brokerRef('xm', u.xm_login_id);
    const personId = await ensurePerson({
      telegramId: u.telegram_id,
      brokerKey: elefin ? ['elefin', elefin] : xm ? ['xm', xm] : null,
      source: 'vip_bot',
      fields: {
        telegram_username: u.username, telegram_first_name: u.first_name, telegram_last_name: u.last_name, full_name: u.full_name,
        phone: u.phone, phone_verified_at: u.phone_verified_at, discord_user_id: u.discord_user_id, created_at: u.created_at,
      },
    });
    let accountId = null;
    if (elefin) accountId = await ensureBrokerAccount(personId, 'elefin', elefin, { email: elefin, external_client_id: u.elefin_client_id, verified_at: u.verified_at });
    if (xm) accountId = await ensureBrokerAccount(personId, 'xm', xm, { verified_at: u.verified_at });
    if (u.broker && u.verified_at) await ensureAccess(personId, 'vip', { broker: u.broker, broker_account_id: realId(accountId), status: 'active', eligible: 1, verified_at: u.verified_at });
    const hasSession = (await run('SELECT 1 FROM vip_bot_sessions WHERE telegram_id = ?', [u.telegram_id])).length > 0;
    if (!hasSession && (u.state || u.channel_invite_link || u.pending_phone)) {
      await write(
        'bot_sessions',
        `VIP bot session Telegram ${u.telegram_id}`,
        'INSERT IGNORE INTO vip_bot_sessions (telegram_id, person_id, state, last_checked_account, pending_phone, phone_request_id, phone_code_sent_at, channel_invite_link, channel_invite_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [u.telegram_id, realId(personId), u.state, u.last_checked_email, u.pending_phone, u.phone_request_id, u.phone_code_sent_at, u.channel_invite_link, u.channel_invite_expires_at],
      );
    }
  }

  const haveDiscord = await existingKeys('SELECT discord_user_id FROM discord_members', [], (r) => String(r.discord_user_id));
  for (const d of await q('SELECT * FROM discord_members')) {
    if (haveDiscord.has(String(d.discord_user_id))) continue;
    const personId = await findPerson({ telegramId: d.telegram_id });
    await write(
      'discord_members',
      `Discord member ${d.username || d.discord_user_id} (${d.status})`,
      `INSERT IGNORE INTO discord_members (discord_user_id, person_id, telegram_id, username, display_name, status, joined_at, left_at, action_reason, action_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [d.discord_user_id, realId(personId), d.telegram_id, d.username, d.display_name, d.status, d.joined_at, d.left_at, d.action_reason, d.action_at, d.created_at],
    );
  }
  const haveChannel = await existingKeys('SELECT telegram_id, channel_id FROM channel_members', [], (r) => `${r.telegram_id}:${r.channel_id}`);
  for (const c of await q('SELECT * FROM channel_members')) {
    if (haveChannel.has(`${c.telegram_id}:${c.channel_id}`)) continue;
    const personId = await findPerson({ telegramId: c.telegram_id });
    await write(
      'channel_members',
      `Telegram group member ${c.telegram_id} (${c.status})`,
      'INSERT IGNORE INTO channel_members (telegram_id, channel_id, person_id, status, joined_at, left_at, action_reason, action_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [c.telegram_id, c.channel_id, realId(personId), c.status, c.joined_at, c.left_at, c.action_reason, c.action_at, c.created_at],
    );
  }
  const haveChats = await existingKeys('SELECT chat_id FROM bot_chats', [], (r) => String(r.chat_id));
  for (const b of await q('SELECT * FROM bot_chats')) {
    if (haveChats.has(String(b.chat_id))) continue;
    await write('bot_chats', `bot chat ${b.title || b.chat_id}`, 'INSERT IGNORE INTO bot_chats (chat_id, title, type, username, bot_status) VALUES (?, ?, ?, ?, ?)', [b.chat_id, b.title, b.type, b.username, b.bot_status]);
  }

  // History: copied once per legacy row (matched on time + account / type).
  const haveChecks = await existingKeys("SELECT account_ref, created_at FROM verification_checks WHERE source = 'vip_bot'", [], (r) => `${r.account_ref}|${r.created_at}`);
  for (const v of await q('SELECT * FROM verification_logs ORDER BY id')) {
    const ref = v.broker === 'elefin' ? lower(v.email) : String(v.email ?? '');
    if (haveChecks.has(`${ref}|${v.created_at}`)) continue;
    const personId = await findPerson({ telegramId: v.telegram_id });
    let details = {};
    try {
      details = JSON.parse(v.details ?? '{}') ?? {};
    } catch {
      /* keep empty */
    }
    await write(
      'checks',
      `VIP check ${v.broker} ${ref} (${v.result})`,
      `INSERT INTO verification_checks (product, source, person_id, telegram_id, broker, account_ref, result, details, created_at) VALUES ('vip', 'vip_bot', ?, ?, ?, ?, ?, ?, ?)`,
      [realId(personId), v.telegram_id, v.broker, ref, v.result, JSON.stringify({ ...details, imported: true, legacy_id: `vip:${v.id}` }), v.created_at],
    );
  }
  const haveIncidents = await existingKeys("SELECT type, telegram_id, created_at FROM incidents WHERE source = 'vip_bot'", [], (r) => `${r.type}|${r.telegram_id}|${r.created_at}`);
  for (const i of await q('SELECT * FROM incidents ORDER BY id')) {
    const type = i.type === 'email_taken' ? 'account_taken' : i.type;
    if (haveIncidents.has(`${type}|${i.telegram_id}|${i.created_at}`)) continue;
    const personId = await findPerson({ telegramId: i.telegram_id });
    await write(
      'incidents',
      `incident ${type} (${i.status})`,
      `INSERT INTO incidents (source, type, severity, person_id, telegram_id, reason, details, occurrences, last_seen_at, status, resolved_by, resolution_note, resolved_at, created_at)
       VALUES ('vip_bot', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [type, i.severity, realId(personId), i.telegram_id, i.reason, i.details, i.occurrences, i.last_seen_at, i.status, i.resolved_by, i.resolution_note, i.resolved_at, i.created_at],
    );
  }
  if (vipEnv.TELEGRAM_BOT_TOKEN) note('i The old VIP bot token is in its .env (TELEGRAM_BOT_TOKEN) and is not copied. The 5X Traders bot token lives in Spaceship → 5X Traders → Settings.');
  note(`i elefin_clients cache (${(await q('SELECT COUNT(*) AS n FROM elefin_clients'))[0].n} rows) not copied: refreshed by the next sync`);
  await vip.end();
} else if (ONLY !== 'videos') note(`! ${vipFile} not found: VIP bot data skipped`);

/* ------------------------------------------------------------ Exclusive videos */

if (vidEnv) {
  const vid = await connect(vidEnv, 'DB_PASS', true);
  const q = async (sql) => (await vid.query(sql))[0];
  note(`--- Exclusive videos database "${vidEnv.DB_NAME}" (read only)`);

  const s = Object.fromEntries((await q('SELECT `key`, `value` FROM settings')).map((r) => [r.key, r.value]));
  const map = {
    signup_url: 'broker.elefin.signup_url', elefin_api_base: 'broker.elefin.api_base', elefin_api_token: 'broker.elefin.api_token',
    xm_enabled: 'broker.xm.enabled', xm_api_base: 'broker.xm.api_base', xm_api_token: 'broker.xm.api_token', xm_signup_url: 'broker.xm.signup_url',
    allow_redelivery: 'videos.allow_redelivery', redelivery_cooldown_minutes: 'videos.redelivery_cooldown_minutes',
    telegram_bot_token: 'telegram.bot_token', telegram_bot_username: 'telegram.bot_username', telegram_client_id: 'telegram.login_client_id',
    telegram_client_secret: 'telegram.login_client_secret', telegram_test_chat_id: 'telegram.test_chat_id',
    telegram_intro_message: 'videos.intro_message', telegram_outro_message: 'videos.outro_message', telegram_protect_content: 'videos.protect_content',
    otp_enabled: 'email.otp_enabled', resend_api_key: 'email.resend_api_key', resend_from_email: 'email.from_email', resend_from_name: 'email.from_name',
    otp_expiry_minutes: 'email.otp_expiry_minutes', cs_enabled: 'broker.coinswitch.enabled', cs_ref_code: 'broker.coinswitch.ref_code',
    cs_signup_url: 'broker.coinswitch.signup_url', cs_phone: 'broker.coinswitch.partner_phone', cs_refresh_token: 'broker.coinswitch.refresh_token',
    cs_access_token: 'broker.coinswitch.access_token', cs_token_expires_at: 'broker.coinswitch.token_expires_at', cs_last_sync_at: 'broker.coinswitch.last_sync_at',
    hero_title: 'videos.title', hero_subtitle: 'videos.subtitle',
  };
  for (const [o, n] of Object.entries(map)) await importSetting(n, s[o], `videos:${o}`);
  await importRule('videos', 'elefin', 'min_lots', s.min_lots, null);
  if (s.require_affiliated != null) await importRule('videos', 'elefin', 'require_affiliated', '1', s.require_affiliated === '1');
  if (s.require_active != null) await importRule('videos', 'elefin', 'require_active', '1', s.require_active === '1');
  if (s.min_net_deposit != null) await importRule('videos', 'elefin', 'min_net_deposit', s.min_net_deposit, Number(s.min_net_deposit) > 0);
  await importRule('videos', 'xm', 'min_lots', s.xm_min_lots, null);
  await importRule('videos', 'xm', 'lots_window_days', s.xm_lots_window_days, null);
  if (s.xm_reject_archived != null) await importRule('videos', 'xm', 'reject_archived', '1', s.xm_reject_archived === '1');
  if (s.xm_require_balance != null) await importRule('videos', 'xm', 'require_balance', '1', s.xm_require_balance === '1');
  if (s.cs_require_kyc != null) await importRule('videos', 'coinswitch', 'require_kyc', '1', s.cs_require_kyc === '1');

  // Videos keep their ids so deliveries line up. A video already in the new system (same Telegram message) is reused.
  const videoMap = new Map();
  for (const v of await q('SELECT * FROM videos ORDER BY id')) {
    const same = (await run('SELECT id FROM videos WHERE (from_chat_id <=> ? AND message_id <=> ?) OR id = ? ORDER BY id = ? DESC LIMIT 1', [v.from_chat_id, v.message_id, v.id, v.id]))[0];
    if (same) {
      videoMap.set(String(v.id), same.id);
      continue;
    }
    await write(
      'videos',
      `video #${v.id} “${v.title}”`,
      `INSERT IGNORE INTO videos (id, title, link, from_chat_id, message_id, chat_title, caption, sort_order, is_active, verify_status, verify_message, verified_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [v.id, v.title, v.link, v.from_chat_id, v.message_id, v.chat_title, v.caption, v.sort_order, v.is_active, v.verify_status, v.verify_message, v.verified_at, v.created_at],
    );
    videoMap.set(String(v.id), v.id);
  }

  const memberPerson = new Map();
  for (const m of await q('SELECT * FROM members ORDER BY created_at')) {
    const broker = m.broker || 'elefin';
    const ref = brokerRef(broker, broker === 'elefin' ? m.email : m.broker_account_id);
    const [first, ...rest] = String(m.telegram_name ?? '').split(' ');
    const personId = await ensurePerson({
      telegramId: m.telegram_id,
      brokerKey: ref ? [broker, ref] : null,
      email: m.email,
      source: 'videos',
      fields: {
        email: lower(m.email), email_verified_at: m.email_verified_at, phone: m.phone, full_name: m.name, country: m.country,
        telegram_username: m.telegram_id ? m.telegram_username : null, telegram_first_name: m.telegram_id ? first || null : null,
        telegram_last_name: m.telegram_id ? rest.join(' ') || null : null, telegram_photo_url: m.telegram_photo_url, telegram_linked_at: m.telegram_linked_at,
        is_blocked: Number(m.is_blocked) ? 1 : null, created_at: m.created_at,
      },
    });
    memberPerson.set(String(m.id), personId);
    const accountId = ref
      ? await ensureBrokerAccount(personId, broker, ref, {
          email: lower(m.email), phone: m.phone, external_client_id: m.elefin_client_id ?? (broker === 'coinswitch' ? m.broker_account_id : null), name: m.name, country: m.country,
          affiliated: m.affiliated, lots: m.lots, net_deposit: m.net_deposit, last_check_json: m.lookup_json, last_checked_at: m.last_lookup_at,
          verified_at: Number(m.eligible) ? m.last_lookup_at : null,
        })
      : null;
    await ensureAccess(personId, 'videos', {
      broker, broker_account_id: realId(accountId), status: Number(m.is_blocked) ? 'banned' : Number(m.eligible) ? 'active' : 'ineligible', eligible: Number(m.eligible) ? 1 : 0,
      verified_at: Number(m.eligible) ? m.last_lookup_at : null, deliveries_count: m.deliveries_count, last_delivered_at: m.last_delivered_at,
      pending_video_ids: m.pending_video_ids, delivery_reset_at: m.delivery_reset_at,
    });
  }

  const haveDeliveries = await existingKeys("SELECT video_id, telegram_id, created_at FROM video_deliveries WHERE channel = 'imported'", [], (r) => `${r.video_id}|${r.telegram_id}|${r.created_at}`);
  for (const d of await q('SELECT * FROM deliveries ORDER BY id')) {
    const videoId = d.video_id == null ? null : videoMap.get(String(d.video_id)) ?? d.video_id;
    if (haveDeliveries.has(`${videoId}|${d.telegram_id}|${d.created_at}`)) continue;
    const personId = memberPerson.get(String(d.member_id));
    if (!personId || !d.telegram_id) {
      note(`! delivery #${d.id} skipped (no member or Telegram ID)`);
      continue;
    }
    await write(
      'deliveries',
      `delivery of video #${videoId ?? '-'} → person #${personId} (${d.status})`,
      `INSERT INTO video_deliveries (person_id, video_id, telegram_id, channel, status, telegram_message_id, error, created_at) VALUES (?, ?, ?, 'imported', ?, ?, ?, ?)`,
      [realId(personId) ?? 0, videoId, d.telegram_id, d.status, d.telegram_message_id, d.error, d.created_at],
    );
  }

  const haveLookups = await existingKeys("SELECT account_ref, created_at FROM verification_checks WHERE source = 'videos'", [], (r) => `${r.account_ref}|${r.created_at}`);
  for (const l of await q('SELECT * FROM lookup_logs ORDER BY id')) {
    const isXm = /^xm:/i.test(l.email) || /^\d{5,12}$/.test(l.email);
    const broker = isXm ? 'xm' : /^cs:/i.test(l.email) ? 'coinswitch' : 'elefin';
    const ref = String(l.email).replace(/^(xm|cs):/i, '').toLowerCase();
    if (haveLookups.has(`${ref}|${l.created_at}`)) continue;
    const result = Number(l.eligible) ? 'passed' : Number(l.found) ? 'failed' : 'not_found';
    await write(
      'checks',
      `videos check ${broker} ${ref} (${result})`,
      `INSERT INTO verification_checks (product, source, broker, account_ref, result, lots, reason, details, ip, created_at) VALUES ('videos', 'videos', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [broker, ref, result, l.lots, l.reason, JSON.stringify({ imported: true, legacy_id: `videos:${l.id}` }), l.ip, l.created_at],
    );
  }

  const haveLeads = await existingKeys('SELECT client_id FROM cs_leads', [], (r) => String(r.client_id));
  for (const c of await q('SELECT * FROM cs_leads')) {
    if (haveLeads.has(String(c.client_id))) continue;
    await write(
      'cs_leads',
      `CoinSwitch lead ${c.client_id}`,
      `INSERT IGNORE INTO cs_leads (client_id, phone_last4, user_name, signup_date, last_activity_date, user_stage, kyc_status, bank_status, deposit_status, trade_status, lead_source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [c.client_id, c.phone_last4, c.user_name, c.signup_date, c.last_activity_date, c.user_stage, c.kyc_status, c.bank_status, c.deposit_status, c.trade_status, c.lead_source],
    );
  }
  await vid.end();
} else if (ONLY !== 'vip') note(`! ${vidFile} not found: exclusive videos data skipped`);

/* ------------------------------------------------------------ summary */

const LABELS = {
  people_new: 'new people',
  people_updated: 'people filled in',
  broker_accounts: 'broker accounts',
  product_access: 'product access rows',
  discord_members: 'Discord members',
  channel_members: 'Telegram group members',
  bot_sessions: 'VIP bot sessions',
  bot_chats: 'bot chats',
  videos: 'videos',
  deliveries: 'video deliveries',
  checks: 'verification checks',
  incidents: 'incidents',
  cs_leads: 'CoinSwitch leads',
  settings: 'settings filled',
  settings_kept: 'settings kept (already set in the new system)',
  rules: 'eligibility rules updated',
  rules_kept: 'eligibility rules kept (changed in Spaceship)',
};
const writes = Object.entries(counts).filter(([k]) => !k.endsWith('_kept')).reduce((n, [, v]) => n + v, 0);

if (APPLY && writes) {
  await run(
    "INSERT INTO activity_log (source, action, actor_type, actor_id, summary, details) VALUES ('system', 'system.legacy_import', 'system', 'import-legacy', ?, ?)",
    [`Imported legacy data (${writes} writes)`, JSON.stringify({ counts, steps: lines.slice(0, 500) })],
  );
}
await out.end();

const shown = VERBOSE ? lines : lines.filter((l) => l.startsWith('---') || l.startsWith('!') || l.startsWith('i '));
if (shown.length) console.log(shown.join('\n'));
console.log(`\n${APPLY ? 'Migrated' : 'Would migrate'}:`);
const rows = Object.entries(LABELS).filter(([k]) => counts[k]);
if (rows.length) for (const [k, label] of rows) console.log(`  ${String(counts[k]).padStart(6)}  ${label}`);
else console.log('  nothing: the shared database is already up to date');
console.log(APPLY ? `\nDone: ${writes} writes.` : `\nPreview only, nothing was written. Add --apply to migrate${VERBOSE ? '' : ' (and --verbose to list every step)'}.`);
