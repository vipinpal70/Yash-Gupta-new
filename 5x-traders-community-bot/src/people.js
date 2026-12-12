import { exec, one, rows } from './db.js';

/*
 * People, broker accounts and product access: the same rules as website/lib/people.ts.
 *   people           one row per real person (website + both bots)
 *   broker_accounts  one broker account → one person, ever ("taken" otherwise; never merged silently)
 *   product_access   one row per (person, product): 'vip' (5X Traders community) and 'videos'
 *   vip_bot_sessions this bot's conversation state per Telegram user
 */

export const BROKERS = { elefin: 'Elefin', xm: 'XM', coinswitch: 'CoinSwitch' };
export const PRODUCTS = ['vip', 'videos'];
export const PRODUCT_LABEL = { vip: '5X Traders community', videos: 'Exclusive videos' };

export const normalizeEmail = (e) => String(e ?? '').trim().toLowerCase();
export const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 191;
export const isLoginId = (v) => /^\d{5,12}$/.test(String(v ?? '').trim());

/** Stable account reference: lower-cased email for Elefin, the ID otherwise. */
export const accountRef = (broker, idOrEmail) => (broker === 'elefin' ? normalizeEmail(idOrEmail) : String(idOrEmail).trim());

/* ------------------------------------------------------------------ people */

export const getPerson = (id) => one('SELECT * FROM people WHERE id = ?', [id]);
export const getPersonByTelegram = (telegramId) => one('SELECT * FROM people WHERE telegram_id = ?', [String(telegramId)]);

/**
 * The person with this Telegram account, created if new (first_source 'vip_bot'). Telegram profile fields
 * are refreshed. `started: true` (a private message to this bot) also stamps community_bot_started_at once.
 */
export async function upsertPersonByTelegram(from, { started = false } = {}) {
  await exec(
    `INSERT INTO people (telegram_id, telegram_username, telegram_first_name, telegram_last_name, telegram_linked_at, first_source, last_seen_at, community_bot_started_at)
     VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), 'vip_bot', UTC_TIMESTAMP(), IF(?, UTC_TIMESTAMP(), NULL))
     ON DUPLICATE KEY UPDATE telegram_username = VALUES(telegram_username), telegram_first_name = VALUES(telegram_first_name),
       telegram_last_name = VALUES(telegram_last_name), telegram_linked_at = COALESCE(telegram_linked_at, VALUES(telegram_linked_at)),
       last_seen_at = UTC_TIMESTAMP(),
       community_bot_started_at = COALESCE(community_bot_started_at, VALUES(community_bot_started_at))`,
    [String(from.id), from.username ?? null, from.first_name ?? null, from.last_name ?? null, started ? 1 : 0],
  );
  return getPersonByTelegram(from.id);
}

export const saveFullName = (personId, name) => exec('UPDATE people SET full_name = ? WHERE id = ?', [name, personId]);

export const savePhoneVerified = (personId, phone) =>
  exec('UPDATE people SET phone = ?, phone_verified_at = UTC_TIMESTAMP() WHERE id = ?', [phone, personId]);

export const needsProfile = (person) => !person?.full_name || !person?.phone_verified_at;

/** First name to greet someone with. */
export const firstName = (person, from) => person?.full_name?.split(' ')[0] || from?.first_name || person?.telegram_first_name || 'Trader';

/* ------------------------------------------------------------------ bot session */

/** Creates the session row on first contact. Returns true when it was just created. */
export async function touchSession(telegramId, personId) {
  const r = await exec(
    `INSERT INTO vip_bot_sessions (telegram_id, person_id, last_message_at) VALUES (?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE person_id = VALUES(person_id), last_message_at = UTC_TIMESTAMP()`,
    [String(telegramId), personId],
  );
  return r.affectedRows === 1;
}

export const getSession = (telegramId) => one('SELECT * FROM vip_bot_sessions WHERE telegram_id = ?', [String(telegramId)]);

const SESSION_FIELDS = new Set([
  'state', 'selected_broker', 'last_checked_account', 'pending_phone', 'phone_request_id', 'phone_code_sent_at',
  'channel_invite_link', 'channel_invite_expires_at',
]);

/** UPDATE vip_bot_sessions with the given columns ('phone_code_sent_at: "now"' writes UTC_TIMESTAMP()). */
export async function updateSession(telegramId, fields) {
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!SESSION_FIELDS.has(k)) throw new Error(`Unknown session field ${k}`);
    if (v === 'now') sets.push(`\`${k}\` = UTC_TIMESTAMP()`);
    else {
      sets.push(`\`${k}\` = ?`);
      params.push(v);
    }
  }
  if (!sets.length) return;
  await exec(`UPDATE vip_bot_sessions SET ${sets.join(', ')} WHERE telegram_id = ?`, [...params, String(telegramId)]);
}

/* ------------------------------------------------------------------ broker accounts */

export const getBrokerAccount = (broker, ref) =>
  one('SELECT * FROM broker_accounts WHERE broker = ? AND account_ref = ?', [broker, accountRef(broker, ref)]);

export const getBrokerAccounts = (personId) =>
  rows('SELECT * FROM broker_accounts WHERE person_id = ? ORDER BY verified_at DESC, id DESC', [personId]);

/**
 * Saves a broker check on a person's account (same SQL as website saveBrokerAccount).
 * Returns { result: 'taken', ownerId } and changes nothing if the account belongs to another person.
 */
export async function saveBrokerAccount(personId, broker, ref, data = {}) {
  const key = accountRef(broker, ref);
  const existing = await getBrokerAccount(broker, key);
  if (existing && String(existing.person_id) !== String(personId)) return { result: 'taken', ownerId: existing.person_id };
  const b = (v) => (v == null ? null : v ? 1 : 0);
  try {
    await exec(
      `INSERT INTO broker_accounts (person_id, broker, account_ref, external_client_id, email, phone, name, country, affiliated, status, lots,
         net_deposit, balance, trades, last_trade_at, last_check_json, last_checked_at, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?)
       ON DUPLICATE KEY UPDATE external_client_id = COALESCE(VALUES(external_client_id), external_client_id), email = COALESCE(VALUES(email), email),
         phone = COALESCE(VALUES(phone), phone), name = COALESCE(VALUES(name), name), country = COALESCE(VALUES(country), country),
         affiliated = VALUES(affiliated), status = VALUES(status), lots = VALUES(lots), net_deposit = VALUES(net_deposit), balance = VALUES(balance),
         trades = VALUES(trades), last_trade_at = VALUES(last_trade_at), last_check_json = VALUES(last_check_json), last_checked_at = UTC_TIMESTAMP(),
         verified_at = COALESCE(verified_at, VALUES(verified_at))`,
      [
        personId,
        broker,
        key,
        data.externalClientId == null ? null : String(data.externalClientId),
        data.email ?? null,
        data.phone ?? null,
        data.name ?? null,
        data.country ?? null,
        b(data.affiliated),
        data.status ?? null,
        data.lots ?? null,
        data.netDeposit ?? null,
        data.balance ?? null,
        data.trades ?? null,
        data.lastTradeAt ?? null,
        data.raw == null ? null : JSON.stringify(data.raw).slice(0, 200_000),
        data.verified ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null,
      ],
    );
  } catch (err) {
    // Someone else saved the same account at the same moment.
    if (err.code === 'ER_DUP_ENTRY') {
      const owner = await getBrokerAccount(broker, key);
      if (owner && String(owner.person_id) !== String(personId)) return { result: 'taken', ownerId: owner.person_id };
    }
    throw err;
  }
  return { result: 'ok', account: await getBrokerAccount(broker, key) };
}

/** Marks an account as verified (first time only), after it passed a product's rules. */
export const markAccountVerified = (accountId) =>
  exec('UPDATE broker_accounts SET verified_at = COALESCE(verified_at, UTC_TIMESTAMP()) WHERE id = ?', [accountId]);

/* ------------------------------------------------------------------ product access */

export const getAccess = (personId, product) => one('SELECT * FROM product_access WHERE person_id = ? AND product = ?', [personId, product]);

/** Same SQL as website setAccess: banned access stays banned. */
export async function setAccess(personId, product, brokerAccountId, broker, eligible) {
  await exec(
    `INSERT INTO product_access (person_id, product, broker_account_id, broker, status, eligible, verified_at)
     VALUES (?, ?, ?, ?, ?, ?, IF(?, UTC_TIMESTAMP(), NULL))
     ON DUPLICATE KEY UPDATE broker_account_id = VALUES(broker_account_id), broker = VALUES(broker), eligible = VALUES(eligible),
       status = IF(status = 'banned', 'banned', VALUES(status)),
       verified_at = IF(VALUES(eligible) = 1, COALESCE(verified_at, UTC_TIMESTAMP()), verified_at)`,
    [personId, product, brokerAccountId, broker, eligible ? 'active' : 'ineligible', eligible ? 1 : 0, eligible ? 1 : 0],
  );
  return getAccess(personId, product);
}

/** Active, eligible VIP access (what join links and join requests require). */
export const isVipActive = (access) => access?.status === 'active' && Number(access?.eligible) === 1;

/* ------------------------------------------------------------------ checks + rules */

/** One broker check → verification_checks (source 'vip_bot'). Never throws. */
export async function logCheck(c) {
  try {
    await exec(
      `INSERT INTO verification_checks (product, source, person_id, telegram_id, broker, account_ref, result, lots, reason, details, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        c.product,
        c.source ?? 'vip_bot',
        c.personId ?? null,
        c.telegramId == null ? null : String(c.telegramId),
        c.broker,
        accountRef(c.broker, c.account).slice(0, 191),
        c.result,
        c.lots ?? null,
        c.reason ? String(c.reason).slice(0, 500) : null,
        c.details == null ? null : JSON.stringify(c.details).slice(0, 60_000),
      ],
    );
  } catch (err) {
    console.error('[checks] could not log:', err.message);
  }
}

/** Live checks this Telegram user ran in the bot in the last hour (the rate limit). */
export async function countRecentChecks(telegramId) {
  const r = await one(
    `SELECT COUNT(*) AS c FROM verification_checks
     WHERE product = 'vip' AND source = 'vip_bot' AND telegram_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR`,
    [String(telegramId)],
  );
  return Number(r?.c ?? 0);
}

/** The latest check of one account for one product (any source: the website writes them too). */
export const latestCheck = (personId, broker, ref, product) =>
  one(
    'SELECT result, lots, reason, details, source, created_at FROM verification_checks WHERE person_id = ? AND broker = ? AND account_ref = ? AND product = ? ORDER BY id DESC LIMIT 1',
    [personId, broker, accountRef(broker, ref), product],
  );

/** Eligibility rules for a product + broker as { rule_key: { value, active, label } } (website getRules). */
export async function getRules(product, broker) {
  const list = await rows(
    'SELECT rule_key, label, value, is_active FROM eligibility_rules WHERE product = ? AND broker = ? ORDER BY sort_order, id',
    [product, broker],
  );
  return Object.fromEntries(list.map((r) => [r.rule_key, { value: r.value, active: !!Number(r.is_active), label: r.label.replace('{{value}}', r.value) }]));
}

/* ------------------------------------------------------------------ bans */

/**
 * Banned anywhere = banned everywhere: global block (people.is_blocked), VIP access banned,
 * or banned in the Discord server / Telegram group.
 */
export async function isPersonBanned(person, channelId) {
  if (!person) return false;
  if (Number(person.is_blocked) === 1) return true;
  const r = await one(
    `SELECT 1 AS x FROM people p
     LEFT JOIN product_access a ON a.person_id = p.id AND a.product = 'vip'
     LEFT JOIN discord_members d ON d.discord_user_id = p.discord_user_id
     LEFT JOIN channel_members ch ON ch.telegram_id = p.telegram_id AND ch.channel_id = ?
     WHERE p.id = ? AND (p.is_blocked = 1 OR a.status = 'banned' OR d.status = 'banned' OR ch.status = 'banned')
     LIMIT 1`,
    [String(channelId || ''), person.id],
  );
  return !!r;
}

/* ------------------------------------------------------------------ Telegram group / channel */

export const getChannelMember = (telegramId, channelId) =>
  one('SELECT * FROM channel_members WHERE telegram_id = ? AND channel_id = ?', [String(telegramId), String(channelId)]);

/** Records a join. person_id / broker_account_id are set only for people with VIP access (joined through us). */
export async function recordChannelJoin({ telegramId, channelId, personId = null, brokerAccountId = null }) {
  await exec(
    `INSERT INTO channel_members (telegram_id, channel_id, person_id, broker_account_id, status, joined_at, left_at)
     VALUES (?, ?, ?, ?, 'member', UTC_TIMESTAMP(), NULL)
     ON DUPLICATE KEY UPDATE person_id = COALESCE(VALUES(person_id), person_id), broker_account_id = COALESCE(VALUES(broker_account_id), broker_account_id),
       joined_at = IF(status = 'member' AND joined_at IS NOT NULL, joined_at, VALUES(joined_at)), status = 'member', left_at = NULL`,
    [String(telegramId), String(channelId), personId, brokerAccountId],
  );
}

/** member → left. Returns true when the row was a member (so the caller can log it once). */
export async function markChannelMemberLeft(telegramId, channelId) {
  const r = await exec(
    "UPDATE channel_members SET status = 'left', left_at = UTC_TIMESTAMP() WHERE telegram_id = ? AND channel_id = ? AND status = 'member'",
    [String(telegramId), String(channelId)],
  );
  return r.affectedRows > 0;
}

/** Ban made in Telegram itself: member → banned (kicks/bans from /spaceship set their own status first). */
export async function markChannelMemberBanned(telegramId, channelId) {
  const r = await exec(
    `UPDATE channel_members SET status = 'banned', action_by = 'telegram', action_at = UTC_TIMESTAMP(), left_at = COALESCE(left_at, UTC_TIMESTAMP())
     WHERE telegram_id = ? AND channel_id = ? AND status = 'member'`,
    [String(telegramId), String(channelId)],
  );
  return r.affectedRows > 0;
}

export async function upsertBotChat({ chatId, title, type, username, botStatus }) {
  await exec(
    `INSERT INTO bot_chats (chat_id, title, type, username, bot_status) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE title = VALUES(title), type = VALUES(type), username = VALUES(username), bot_status = VALUES(bot_status)`,
    [String(chatId), title ?? null, type ?? null, username ?? null, botStatus ?? null],
  );
}

/* ------------------------------------------------------------------ Discord */

export const getDiscordMember = (discordUserId) => one('SELECT * FROM discord_members WHERE discord_user_id = ?', [discordUserId]);

export async function markDiscordMemberLeft(discordUserId) {
  const r = await exec("UPDATE discord_members SET status = 'left', left_at = UTC_TIMESTAMP() WHERE discord_user_id = ? AND status = 'member'", [discordUserId]);
  return r.affectedRows > 0;
}

/**
 * One-time "Login with Discord" state for the website's /api/community/discord/start. An unused state
 * of the same person with at least 5 minutes left is reused, so tapping /join repeatedly doesn't pile up rows.
 */
export async function createDiscordState({ state, personId, telegramId, ttlMinutes }) {
  const existing = await one(
    `SELECT state FROM discord_oauth_states WHERE person_id = ? AND source = 'bot' AND used_at IS NULL
       AND expires_at > UTC_TIMESTAMP() + INTERVAL 5 MINUTE ORDER BY created_at DESC LIMIT 1`,
    [personId],
  );
  if (existing) return existing.state;
  await exec(
    `INSERT INTO discord_oauth_states (state, person_id, telegram_id, source, expires_at)
     VALUES (?, ?, ?, 'bot', UTC_TIMESTAMP() + INTERVAL ? MINUTE)`,
    [state, personId, telegramId == null ? null : String(telegramId), Math.round(ttlMinutes)],
  );
  return state;
}
