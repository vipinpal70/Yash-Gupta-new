import "server-only";
import { exec, one, rows } from "./db";
import type { Source } from "./incidentTypes";

/*
 * `people` is the one record per real person across the VIP bot, exclusive videos and the website.
 * `broker_accounts` holds the broker accounts they verified (one account → one person, ever).
 * `product_access` holds their access to each product ('vip' | 'videos').
 *
 * Merge rule: we never silently merge two existing people. A broker account or a Telegram ID that
 * already belongs to someone else is reported as "taken" so an admin can sort it out.
 */

export type Broker = "elefin" | "xm" | "coinswitch";
export type Product = "vip" | "videos";

export const BROKERS: Record<Broker, string> = { elefin: "Elefin", xm: "XM", coinswitch: "CoinSwitch" };

export type Person = {
  id: string;
  telegram_id: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  telegram_last_name: string | null;
  telegram_photo_url: string | null;
  telegram_linked_at: string | null;
  full_name: string | null;
  email: string | null;
  email_verified_at: string | null;
  phone: string | null;
  phone_verified_at: string | null;
  contact_phone: string | null;
  country: string | null;
  discord_user_id: string | null;
  discord_username: string | null;
  is_blocked: number;
  blocked_reason: string | null;
  first_source: string;
  admin_notes: string | null;
  last_seen_at: string | null;
  video_bot_started_at: string | null;
  community_bot_started_at: string | null;
  created_at: string;
};

export type BrokerAccount = {
  id: string;
  person_id: string;
  broker: Broker;
  account_ref: string;
  external_client_id: string | null;
  email: string | null;
  phone: string | null;
  name: string | null;
  country: string | null;
  affiliated: number | null;
  status: string | null;
  lots: number | null;
  net_deposit: number | null;
  balance: number | null;
  last_checked_at: string | null;
  verified_at: string | null;
};

export type Access = {
  id: string;
  person_id: string;
  product: Product;
  broker_account_id: string | null;
  broker: Broker | null;
  status: "active" | "ineligible" | "revoked" | "banned";
  eligible: number;
  verified_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  revoked_by: string | null;
  deliveries_count: number;
  last_delivered_at: string | null;
  pending_video_ids: string | null;
  delivery_reset_at: string | null;
};

export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 191;

/** Stable account reference for a broker account: lower-cased email for Elefin, the ID otherwise. */
export const accountRef = (broker: Broker, idOrEmail: string) => (broker === "elefin" ? normalizeEmail(idOrEmail) : String(idOrEmail).trim());

/** How to show someone: their name, Telegram name, @username, email, or "Person #id". */
export function personLabel(p: Partial<Person> & { id: string | number }) {
  const tgName = [p.telegram_first_name, p.telegram_last_name].filter(Boolean).join(" ");
  return p.full_name || tgName || (p.telegram_username ? `@${p.telegram_username}` : null) || p.email || `Person #${p.id}`;
}

type ProfileFields = Pick<Person, "full_name" | "phone" | "contact_phone">;

/** The member's phone number: the one they typed on the website, else the one from the community bot or CoinSwitch. */
export const profilePhone = (p: Pick<ProfileFields, "phone" | "contact_phone">) => p.contact_phone?.trim() || p.phone?.trim() || null;

/** Name and phone number are both there. The website asks for them (ProfileGate) until they are. */
export const profileComplete = (p: ProfileFields) => !!p.full_name?.trim() && !!profilePhone(p);

export const getPerson = (id: number | string) => one<Person>("SELECT * FROM people WHERE id = ?", [id]);
export const getPersonByTelegram = (telegramId: number | string) => one<Person>("SELECT * FROM people WHERE telegram_id = ?", [String(telegramId)]);

/** Creates an empty person. */
export async function createPerson(source: Source, fields: { email?: string | null; phone?: string | null; full_name?: string | null; country?: string | null } = {}) {
  const r = await exec("INSERT INTO people (first_source, email, phone, full_name, country, last_seen_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())", [
    source,
    fields.email ?? null,
    fields.phone ?? null,
    fields.full_name ?? null,
    fields.country ?? null,
  ]);
  return (await getPerson(r.insertId))!;
}

/** The person with this Telegram account, created if new. Telegram profile fields are refreshed. */
export async function upsertPersonByTelegram(
  source: Source,
  tg: { id: number | string; username?: string | null; first_name?: string | null; last_name?: string | null; photo_url?: string | null },
) {
  await exec(
    `INSERT INTO people (telegram_id, telegram_username, telegram_first_name, telegram_last_name, telegram_photo_url, telegram_linked_at, first_source, last_seen_at)
     VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE telegram_username = VALUES(telegram_username), telegram_first_name = VALUES(telegram_first_name),
       telegram_last_name = VALUES(telegram_last_name), telegram_photo_url = COALESCE(VALUES(telegram_photo_url), telegram_photo_url),
       last_seen_at = UTC_TIMESTAMP()`,
    [String(tg.id), tg.username ?? null, tg.first_name ?? null, tg.last_name ?? null, tg.photo_url ?? null, source],
  );
  return (await getPersonByTelegram(tg.id))!;
}

/**
 * Links a Telegram account to an existing person (e.g. after Telegram Login on the videos page).
 * Returns "taken" if that Telegram account already belongs to another person.
 */
export async function linkTelegram(
  personId: number | string,
  tg: { id: number | string; username?: string | null; first_name?: string | null; last_name?: string | null; photo_url?: string | null },
): Promise<"ok" | "taken"> {
  const owner = await getPersonByTelegram(tg.id);
  if (owner && String(owner.id) !== String(personId)) return "taken";
  await exec(
    `UPDATE people SET telegram_id = ?, telegram_username = ?, telegram_first_name = ?, telegram_last_name = ?,
       telegram_photo_url = COALESCE(?, telegram_photo_url), telegram_linked_at = COALESCE(telegram_linked_at, UTC_TIMESTAMP()), last_seen_at = UTC_TIMESTAMP()
     WHERE id = ?`,
    [String(tg.id), tg.username ?? null, tg.first_name ?? null, tg.last_name ?? null, tg.photo_url ?? null, personId],
  );
  return "ok";
}

export const getBrokerAccount = (broker: Broker, ref: string) =>
  one<BrokerAccount>("SELECT * FROM broker_accounts WHERE broker = ? AND account_ref = ?", [broker, accountRef(broker, ref)]);

export const getBrokerAccounts = (personId: number | string) =>
  rows<BrokerAccount>("SELECT * FROM broker_accounts WHERE person_id = ? ORDER BY verified_at DESC, id DESC", [personId]);

/**
 * Saves the result of a broker check on a person's account.
 * Returns "taken" (and changes nothing) if the account already belongs to another person.
 */
export async function saveBrokerAccount(
  personId: number | string,
  broker: Broker,
  ref: string,
  data: {
    externalClientId?: string | number | null;
    email?: string | null;
    phone?: string | null;
    name?: string | null;
    country?: string | null;
    affiliated?: boolean | null;
    status?: string | null;
    lots?: number | null;
    netDeposit?: number | null;
    balance?: number | null;
    trades?: number | null;
    lastTradeAt?: string | null;
    raw?: unknown;
    verified?: boolean;
  },
): Promise<{ result: "ok"; account: BrokerAccount } | { result: "taken"; ownerId: string }> {
  const key = accountRef(broker, ref);
  const existing = await getBrokerAccount(broker, key);
  if (existing && String(existing.person_id) !== String(personId)) return { result: "taken", ownerId: existing.person_id };
  const b = (v: boolean | null | undefined) => (v == null ? null : v ? 1 : 0);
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
      data.verified ? new Date().toISOString().slice(0, 19).replace("T", " ") : null,
    ],
  );
  return { result: "ok", account: (await getBrokerAccount(broker, key))! };
}

export const getAccess = (personId: number | string, product: Product) =>
  one<Access>("SELECT * FROM product_access WHERE person_id = ? AND product = ?", [personId, product]);

/** Creates or updates a person's access to a product after a check. Banned access stays banned. */
export async function setAccess(personId: number | string, product: Product, brokerAccountId: number | string | null, broker: Broker | null, eligible: boolean) {
  await exec(
    `INSERT INTO product_access (person_id, product, broker_account_id, broker, status, eligible, verified_at)
     VALUES (?, ?, ?, ?, ?, ?, IF(?, UTC_TIMESTAMP(), NULL))
     ON DUPLICATE KEY UPDATE broker_account_id = VALUES(broker_account_id), broker = VALUES(broker), eligible = VALUES(eligible),
       status = IF(status = 'banned', 'banned', VALUES(status)),
       verified_at = IF(VALUES(eligible) = 1, COALESCE(verified_at, UTC_TIMESTAMP()), verified_at)`,
    [personId, product, brokerAccountId, broker, eligible ? "active" : "ineligible", eligible ? 1 : 0, eligible ? 1 : 0],
  );
  return (await getAccess(personId, product))!;
}

/** Records one broker check in verification_checks. Never throws. */
export async function logCheck(c: {
  product: Product;
  source: Source;
  personId?: number | string | null;
  telegramId?: number | string | null;
  broker: Broker;
  account: string;
  result: "passed" | "failed" | "not_found" | "taken" | "error";
  lots?: number | null;
  reason?: string | null;
  details?: unknown;
  ip?: string | null;
}) {
  try {
    await exec(
      `INSERT INTO verification_checks (product, source, person_id, telegram_id, broker, account_ref, result, lots, reason, details, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        c.product,
        c.source,
        c.personId ?? null,
        c.telegramId == null ? null : String(c.telegramId),
        c.broker,
        accountRef(c.broker, c.account).slice(0, 191),
        c.result,
        c.lots ?? null,
        c.reason?.slice(0, 500) ?? null,
        c.details == null ? null : JSON.stringify(c.details).slice(0, 60_000),
        c.ip ?? null,
      ],
    );
  } catch (err) {
    console.error("[checks] could not log:", (err as Error).message);
  }
}

/** Eligibility rules for a product + broker as { rule_key: { value, active, label } }. */
export async function getRules(product: Product, broker: Broker) {
  const list = await rows<{ rule_key: string; label: string; value: string; is_active: number }>(
    "SELECT rule_key, label, value, is_active FROM eligibility_rules WHERE product = ? AND broker = ? ORDER BY sort_order, id",
    [product, broker],
  );
  return Object.fromEntries(list.map((r) => [r.rule_key, { value: r.value, active: !!r.is_active, label: r.label.replace("{{value}}", r.value) }])) as Record<
    string,
    { value: string; active: boolean; label: string }
  >;
}
