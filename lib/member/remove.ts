import "server-only";
import type { AdminSession } from "../auth/admin";
import { exec, one, rows, transaction, type Tx } from "../db";
import { logAdmin } from "../log";
import { accountRef, BROKERS, getPerson, normalizeEmail, type BrokerAccount, type Person, type Product } from "../people";
import { deleteAttachmentFile } from "../support/files";
import { kickFromChannel } from "../vip/channel";
import { getVipConfig } from "../vip/config";
import { kickGuildMember } from "../vip/discord";
import { moderatePerson } from "../vip/moderation";
import { PRODUCT_LABEL, PRODUCTS, refreshAccess } from "./eligibility";

/*
 * Taking things away from a person, from /spaceship → People → a person:
 *
 *   disconnectBroker()  removes ONE broker account from the person; everything else of theirs stays.
 *   deletePerson()      erases the person and every record about them, for good.
 *
 * The schema has no foreign keys, so every reference is cleaned up here by hand. A new table that stores people
 * needs an entry in RECORDS below. Callers check permissions.
 *
 * Deleting is not blocking: a deleted person can sign up again, and the bots create a new person when they write
 * to them. To keep someone out, block them instead.
 */

export class RemoveError extends Error {}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The database step failed after the community step already changed something (Discord, Telegram, VIP access).
 * Those can't be rolled back, so the message says what did happen instead of "nothing changed".
 */
function failedAfter(e: unknown, done: string[], what: string): unknown {
  if (!done.length) return e;
  if (!(e instanceof RemoveError)) console.error("[people]", what, e);
  return new RemoveError(`Already done: removed from ${[...new Set(done)].join(", ")}. But ${what}: ${errText(e)}`);
}

/* ---------------------------------------------------------------- disconnect one broker account */

export type DisconnectResult = {
  account: string; // "Elefin name@example.com"
  /** Products the person could use before and can't any more. */
  lost: Product[];
  /** Set when "also remove from community" was ticked. */
  kicked: { done: string[]; failed: { where: string; error: string }[] } | null;
  /** TradingView username that still has indicator access although the community access is gone. */
  tradingView: string | null;
  /** Remaining accounts the broker couldn't re-check just now. */
  recheckErrors: string[];
};

export async function disconnectBroker(admin: AdminSession, personId: string, accountId: string, opts: { kick: boolean }): Promise<DisconnectResult> {
  const person = await getPerson(personId);
  const account = await one<BrokerAccount>("SELECT * FROM broker_accounts WHERE id = ? AND person_id = ?", [accountId, personId]);
  if (!person || !account) throw new RemoveError("That broker account isn’t connected to this person any more");
  const name = `${BROKERS[account.broker]} ${account.account_ref}`;
  const reason = "Broker account disconnected";

  // The kick comes first, while they still count as verified: only then are they told on Telegram.
  const kick = opts.kick ? await moderatePerson("kick", personId, { admin, reason }) : null;

  const granted = await transaction(async (tx) => {
    const locked = await tx.one("SELECT id FROM broker_accounts WHERE id = ? AND person_id = ? FOR UPDATE", [accountId, personId]);
    if (!locked) throw new RemoveError("That broker account isn’t connected to this person any more");
    const active = await tx.rows<{ product: Product }>("SELECT product FROM product_access WHERE broker_account_id = ? AND status = 'active' FOR UPDATE", [accountId]);
    // refreshAccess() leaves access alone when no account is left, so what this account granted is revoked here.
    // It's the "can verify again" state, so reconnecting works. (MySQL applies SET left to right: status last.)
    await tx.exec(
      `UPDATE product_access SET revoked_at = IF(status = 'active', UTC_TIMESTAMP(), revoked_at), revoked_reason = IF(status = 'active', ?, revoked_reason),
         revoked_by = IF(status = 'active', ?, revoked_by), status = IF(status = 'active', 'revoked', status), eligible = 0, broker_account_id = NULL, broker = NULL
       WHERE broker_account_id = ?`,
      [reason, admin.username, accountId],
    );
    await tx.exec("UPDATE discord_members SET broker_account_id = NULL WHERE broker_account_id = ?", [accountId]);
    await tx.exec("UPDATE channel_members SET broker_account_id = NULL WHERE broker_account_id = ?", [accountId]);
    // Only Elefin accounts are in cashback. The wallet, ledger and payouts belong to the person and stay.
    await tx.exec(
      `UPDATE cashback_participants SET status = 'left', broker_account_id = NULL, next_check_at = NULL, force_check = 0
       WHERE broker_account_id = ? OR (? = 'elefin' AND person_id = ? AND email = ?)`,
      [accountId, account.broker, personId, accountRef(account.broker, account.account_ref)],
    );
    await tx.exec("DELETE FROM broker_accounts WHERE id = ?", [accountId]);
    return active.map((a) => a.product);
  }).catch((e) => {
    throw failedAfter(e, kick?.done ?? [], `${name} is still connected`);
  });

  const refresh = await refreshAccess(personId, { source: "spaceship", telegramId: person.telegram_id, admin: admin.username });

  // The refresh turns "revoked" into "ineligible" when another account was checked and fails. Keep it revoked (with
  // the reason), so lost community access shows up under "remove indicator access". A kick also stays a kick, even
  // if another account qualifies: they have to verify again.
  const kickedOut = !!kick?.done.includes("VIP access");
  const had = PRODUCTS.filter((p) => granted.includes(p) || (p === "vip" && kickedOut));
  const gone = had.filter((p) => !refresh.products[p].eligible || (p === "vip" && kickedOut));
  if (gone.length) await exec("UPDATE product_access SET status = 'revoked' WHERE person_id = ? AND product IN (?) AND status IN ('active', 'ineligible')", [personId, gone]);

  const tv = await one<{ tradingview_username: string }>(
    `SELECT r.tradingview_username FROM indicator_requests r LEFT JOIN product_access a ON a.person_id = r.person_id AND a.product = 'vip'
     WHERE r.person_id = ? AND r.status = 'granted' AND (a.id IS NULL OR a.status <> 'active' OR a.eligible = 0)`,
    [personId],
  );
  const result: DisconnectResult = {
    account: name,
    lost: gone,
    kicked: kick ? { done: kick.done, failed: kick.failed } : null,
    tradingView: tv?.tradingview_username ?? null,
    recheckErrors: refresh.errors.map((e) => `${BROKERS[e.broker]} ${e.account}`),
  };
  await logAdmin(admin, "broker_disconnected", `Disconnected ${name} from person #${personId}${gone.length ? ` · lost ${gone.map((p) => PRODUCT_LABEL[p]).join(" and ")}` : ""}`, {
    personId,
    telegramId: person.telegram_id,
    target: `${account.broker}:${account.account_ref}`,
    details: { ...result, verified_at: account.verified_at, also_remove_from_community: opts.kick },
  });
  return result;
}

/* ---------------------------------------------------------------- everything stored about a person */

type Ctx = {
  id: string;
  tg: string | null;
  discord: string | null;
  /** Their addresses and phones (one-time codes, sent emails), minus any another person also uses. */
  contacts: string[];
  /** "broker:ref" of their broker accounts, disconnected ones included unless someone else has them now. */
  accounts: string[];
};

/** mysql2 writes an empty array as nothing, so IN () needs a value that never matches. */
const list = (v: string[]) => (v.length ? v : [null]);

const TICKETS = "SELECT id FROM support_tickets WHERE person_id = ?";
const CHATS = "SELECT id FROM support_ai_chats WHERE person_id = ?";

/**
 * Every table holding something about a person, in delete order (children before the rows they hang from).
 * The same conditions count the records for the confirmation dialog and delete them.
 * Logs of another person that mention the same Telegram account are that person's history and stay.
 */
const RECORDS: { table: string; label: string; where: string; params: (c: Ctx) => unknown[] }[] = [
  {
    table: "support_attachments",
    label: "Support images",
    where: `person_id = ? OR ticket_id IN (${TICKETS}) OR ai_message_id IN (SELECT id FROM support_ai_messages WHERE chat_id IN (${CHATS}))`,
    params: (c) => [c.id, c.id, c.id],
  },
  { table: "support_messages", label: "Ticket messages", where: `ticket_id IN (${TICKETS})`, params: (c) => [c.id] },
  { table: "support_tickets", label: "Support tickets", where: "person_id = ?", params: (c) => [c.id] },
  { table: "support_ai_messages", label: "AI chat messages", where: `chat_id IN (${CHATS})`, params: (c) => [c.id] },
  { table: "support_ai_chats", label: "AI chats", where: "person_id = ?", params: (c) => [c.id] },
  { table: "cashback_transactions", label: "Cashback ledger entries", where: "person_id = ?", params: (c) => [c.id] },
  { table: "cashback_withdrawals", label: "Cashback payouts", where: "person_id = ?", params: (c) => [c.id] },
  { table: "cashback_participants", label: "Cashback accounts", where: "person_id = ?", params: (c) => [c.id] },
  { table: "cashback_wallets", label: "Cashback wallet", where: "person_id = ?", params: (c) => [c.id] },
  { table: "indicator_requests", label: "Indicator requests", where: "person_id = ?", params: (c) => [c.id] },
  { table: "video_deliveries", label: "Video deliveries", where: "person_id = ?", params: (c) => [c.id] },
  {
    table: "verification_checks",
    label: "Broker checks",
    where: "person_id = ? OR (person_id IS NULL AND (telegram_id = ? OR CONCAT(broker, ':', account_ref) IN (?)))",
    params: (c) => [c.id, c.tg, list(c.accounts)],
  },
  { table: "discord_members", label: "Discord membership", where: "person_id = ? OR discord_user_id = ?", params: (c) => [c.id, c.discord] },
  { table: "channel_members", label: "Telegram group membership", where: "person_id = ? OR telegram_id = ?", params: (c) => [c.id, c.tg] },
  { table: "vip_bot_sessions", label: "Bot conversations", where: "person_id = ? OR telegram_id = ?", params: (c) => [c.id, c.tg] },
  { table: "discord_oauth_states", label: "Discord login links", where: "person_id = ? OR telegram_id = ? OR discord_user_id = ?", params: (c) => [c.id, c.tg, c.discord] },
  { table: "telegram_logins", label: "Telegram logins", where: "person_id = ? OR telegram_id = ?", params: (c) => [c.id, c.tg] },
  { table: "member_sessions", label: "Website logins", where: "person_id = ?", params: (c) => [c.id] },
  { table: "otp_codes", label: "One-time codes", where: "target IN (?)", params: (c) => [list(c.contacts)] },
  { table: "email_log", label: "Sent emails", where: "to_email IN (?)", params: (c) => [list(c.contacts)] },
  { table: "incidents", label: "Incidents", where: "person_id = ? OR (person_id IS NULL AND telegram_id = ?)", params: (c) => [c.id, c.tg] },
  { table: "activity_log", label: "Activity entries", where: "person_id = ? OR (person_id IS NULL AND telegram_id = ?)", params: (c) => [c.id, c.tg] },
  { table: "product_access", label: "Product access", where: "person_id = ?", params: (c) => [c.id] },
  { table: "broker_accounts", label: "Broker accounts", where: "person_id = ?", params: (c) => [c.id] },
];

async function contextOf(q: Pick<Tx, "rows">, p: Person): Promise<Ctx> {
  const accounts = await q.rows<{ broker: string; account_ref: string; email: string | null; phone: string | null }>("SELECT broker, account_ref, email, phone FROM broker_accounts WHERE person_id = ?", [p.id]);
  const cashback = await q.rows<{ email: string }>("SELECT email FROM cashback_participants WHERE person_id = ?", [p.id]);
  // Accounts disconnected earlier are only known from the person's own broker checks.
  const past = await q.rows<{ broker: string; account_ref: string }>(
    `SELECT DISTINCT v.broker, v.account_ref FROM verification_checks v
     WHERE v.person_id = ? AND v.result <> 'taken' AND NOT EXISTS (SELECT 1 FROM broker_accounts b WHERE b.broker = v.broker AND b.account_ref = v.account_ref)`,
    [p.id],
  );
  const refs = [...accounts, ...past];
  const mine = new Set<string>();
  for (const v of [p.email, p.phone, p.contact_phone, ...accounts.flatMap((a) => [a.email, a.phone]), ...refs.map((a) => (a.broker === "elefin" ? a.account_ref : null)), ...cashback.map((c) => c.email)])
    if (v?.trim()) mine.add(normalizeEmail(v));
  if (mine.size) {
    // Emails and phones aren't unique per person: leave alone what someone else uses too.
    const all = [...mine];
    const shared = await q.rows<{ v: string }>(
      `SELECT LOWER(TRIM(email)) AS v FROM people WHERE id <> ? AND email IN (?)
       UNION SELECT phone FROM people WHERE id <> ? AND phone IN (?)
       UNION SELECT TRIM(contact_phone) FROM people WHERE id <> ? AND contact_phone IN (?)
       UNION SELECT LOWER(TRIM(email)) FROM broker_accounts WHERE person_id <> ? AND email IN (?)`,
      [p.id, all, p.id, all, p.id, all, p.id, all],
    );
    for (const s of shared) mine.delete(s.v);
  }
  return { id: String(p.id), tg: p.telegram_id, discord: p.discord_user_id, contacts: [...mine], accounts: refs.map((a) => `${a.broker}:${a.account_ref}`) };
}

export type Footprint = {
  counts: { label: string; n: number }[];
  balance: number;
  /** Payouts waiting for review: they block the deletion. */
  pendingPayouts: number;
  /** In the Discord server or Telegram group right now. */
  inCommunity: boolean;
  /** Blocked, or banned from a product: deleting forgets that. */
  blocked: boolean;
  tradingView: string | null;
};

/** What deleting this person would erase, for the confirmation dialog (one query). */
export async function personFootprint(p: Person): Promise<Footprint> {
  const c = await contextOf({ rows }, p);
  const r = await one<Record<string, number | string | null>>(
    `SELECT ${RECORDS.map((x, i) => `(SELECT COUNT(*) FROM ${x.table} WHERE ${x.where}) AS c${i}`).join(", ")},
       (SELECT balance FROM cashback_wallets WHERE person_id = ?) AS balance,
       (SELECT COUNT(*) FROM cashback_withdrawals WHERE person_id = ? AND status = 'pending') AS pending,
       (SELECT COUNT(*) FROM discord_members WHERE status = 'member' AND (person_id = ? OR discord_user_id = ?))
         + (SELECT COUNT(*) FROM channel_members WHERE status = 'member' AND (person_id = ? OR telegram_id = ?)) AS places,
       (SELECT COUNT(*) FROM product_access WHERE person_id = ? AND status = 'banned') AS banned,
       (SELECT tradingview_username FROM indicator_requests WHERE person_id = ? AND status = 'granted') AS tv`,
    [...RECORDS.flatMap((x) => x.params(c)), c.id, c.id, c.id, c.discord, c.id, c.tg, c.id, c.id],
  );
  return {
    counts: RECORDS.map((x, i) => ({ label: x.label, n: Number(r?.[`c${i}`] ?? 0) })).filter((x) => x.n > 0),
    balance: Number(r?.balance ?? 0),
    pendingPayouts: Number(r?.pending ?? 0),
    inCommunity: Number(r?.places ?? 0) > 0,
    blocked: !!p.is_blocked || Number(r?.banned ?? 0) > 0,
    tradingView: r?.tv == null ? null : String(r.tv),
  };
}

/* ---------------------------------------------------------------- delete a person */

const money = (n: number) => `$${n.toFixed(2)}`;

/** Refuses while a payout is pending, or when there's money left and that wasn't confirmed. */
function checkMoney(balance: number, pending: number, acceptBalance: boolean) {
  if (pending) throw new RemoveError("A cashback payout is waiting for review. Pay or reject it first, then delete this person.");
  if (balance !== 0 && !acceptBalance) throw new RemoveError(`Their cashback balance is ${money(balance)}. Confirm that it will be lost to delete them.`);
}

/**
 * Community rows can still point at a person whose Telegram or Discord account was since linked to someone else.
 * They belong to the current owner; without this, deleting the old person would remove the new owner from the community.
 */
async function returnForeignRows(id: string) {
  for (const t of ["channel_members", "vip_bot_sessions"])
    await exec(`UPDATE ${t} x JOIN people o ON o.telegram_id = x.telegram_id SET x.person_id = o.id WHERE x.person_id = ? AND o.id <> ?`, [id, id]);
  await exec("UPDATE discord_members x JOIN people o ON o.discord_user_id = x.discord_user_id SET x.person_id = o.id WHERE x.person_id = ? AND o.id <> ?", [id, id]);
}

/** Takes them out of the Discord server and Telegram group. Returns where that worked and where it failed. */
async function leaveCommunity(admin: AdminSession, p: Person) {
  const c = await getVipConfig();
  const done = (await moderatePerson("kick", p.id, { admin, reason: null, config: c })).done;
  // Whatever is still "member" was missed: an API error, an older account of theirs, or a connection that's turned off.
  const failed: string[] = [];
  const attempt = async (where: string, ready: boolean, kick: () => Promise<void>) => {
    try {
      if (!ready) throw new Error("not connected in the community settings");
      await kick();
      done.push(where);
    } catch (e) {
      failed.push(`${where}: ${errText(e)}`);
    }
  };
  const discord = await rows<{ id: string }>("SELECT discord_user_id AS id FROM discord_members WHERE status = 'member' AND (person_id = ? OR discord_user_id = ?)", [p.id, p.discord_user_id]);
  for (const d of discord) await attempt("Discord", !!c.discord.botToken && !!c.discord.guildId, () => kickGuildMember(c, d.id, null));
  const groups = await rows<{ telegram_id: string; channel_id: string }>("SELECT telegram_id, channel_id FROM channel_members WHERE status = 'member' AND (person_id = ? OR telegram_id = ?)", [p.id, p.telegram_id]);
  for (const g of groups) await attempt("Telegram group", !!c.bot.token, () => kickFromChannel({ ...c, channel: { ...c.channel, channelId: g.channel_id } }, g.telegram_id));
  return { done, failed };
}

export type DeleteResult = {
  records: number;
  /** Support images whose file couldn't be removed from the server's disk. */
  filesLeft: number;
  communityFailed: string[];
  tradingView: string | null;
};

export async function deletePerson(admin: AdminSession, personId: string, opts: { acceptBalance: boolean; ignoreCommunityErrors: boolean }): Promise<DeleteResult> {
  const person = await getPerson(personId);
  if (!person) throw new RemoveError("This person doesn’t exist any more");
  const id = String(person.id);

  // Checked before touching Discord or Telegram, and again under lock below.
  const before = await personFootprint(person);
  checkMoney(before.balance, before.pendingPayouts, opts.acceptBalance);

  await returnForeignRows(id);
  const community = await leaveCommunity(admin, person);
  const communityFailed = community.failed;
  if (communityFailed.length && !opts.ignoreCommunityErrors) {
    const done = community.done.length ? `Removed from ${[...new Set(community.done)].join(", ")}, but no` : "No";
    throw new RemoveError(`${done} records were deleted, because removing them from the community failed. ${communityFailed.join(" · ")}. Fix it, or tick “Delete even if…” and remove them by hand.`);
  }

  const { files, records } = await transaction(async (tx) => {
    const p = await tx.one<Person>("SELECT * FROM people WHERE id = ? FOR UPDATE", [id]);
    if (!p) throw new RemoveError("This person doesn’t exist any more");
    // Same lock order as the cashback worker (account, then wallet), so a credit in progress finishes first.
    await tx.rows("SELECT id FROM cashback_participants WHERE person_id = ? FOR UPDATE", [id]);
    const wallet = await tx.one<{ balance: number }>("SELECT balance FROM cashback_wallets WHERE person_id = ? FOR UPDATE", [id]);
    const pending = await tx.rows("SELECT id FROM cashback_withdrawals WHERE person_id = ? AND status = 'pending' FOR UPDATE", [id]);
    checkMoney(Number(wallet?.balance ?? 0), pending.length, opts.acceptBalance);

    const c = await contextOf(tx, p);
    const images = RECORDS[0];
    const files = (await tx.rows<{ storage_path: string }>(`SELECT storage_path FROM ${images.table} WHERE ${images.where}`, images.params(c))).map((f) => f.storage_path);

    const deleted: Record<string, number> = {};
    for (const r of RECORDS) {
      const n = (await tx.exec(`DELETE FROM ${r.table} WHERE ${r.where}`, r.params(c))).affectedRows;
      if (n) deleted[r.table] = n;
    }
    await tx.exec("DELETE FROM people WHERE id = ?", [id]);

    // The only trace left: who deleted which ID. Part of the transaction, so there's never a deletion without it.
    // person_id stays empty (there's no person to link to) and nothing personal goes in.
    await tx.exec("INSERT INTO activity_log (source, action, actor_type, actor_id, target, summary, details) VALUES ('spaceship', 'admin.person_deleted', 'admin', ?, ?, ?, ?)", [
      admin.username.slice(0, 64),
      `person:${id}`,
      `Permanently deleted person #${id}`,
      JSON.stringify({ deleted }),
    ]);
    return { files, records: Object.values(deleted).reduce((a, n) => a + n, 1) };
  }).catch((e) => {
    throw failedAfter(e, community.done, "no records were deleted");
  });

  // Files can't be rolled back, so they go once the deletion is final.
  let filesLeft = 0;
  for (const f of files) {
    try {
      await deleteAttachmentFile(f);
    } catch (e) {
      filesLeft++;
      console.error(`[people] support image ${f} of deleted person #${id} is still on disk:`, errText(e));
    }
  }
  return { records, filesLeft, communityFailed, tradingView: before.tradingView };
}
