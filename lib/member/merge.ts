import "server-only";
import { exec, scalar } from "../db";
import { logActivity } from "../log";
import { getPerson } from "../people";

/*
 * Someone signs in with a broker account (new person) and then connects a Telegram account that already belongs
 * to another person (e.g. they used the VIP bot before). They proved both, so the fresh person is folded into
 * the Telegram owner, but only when it's a bare website/videos person: no Telegram, no Discord, not blocked,
 * no banned product. Anything else is refused and reported ("taken").
 *
 * Product access isn't moved: it's recomputed for the owner by refreshAccess() right after.
 */

const MOVE_TABLES = ["verification_checks", "activity_log", "incidents", "video_deliveries", "member_sessions"];

export async function absorbPlaceholder(placeholderId: string, ownerId: string, why = "after Telegram Login"): Promise<boolean> {
  if (placeholderId === ownerId) return true;
  const p = await getPerson(placeholderId);
  const owner = await getPerson(ownerId);
  if (!p || !owner || owner.is_blocked) return false;
  if (p.telegram_id || p.discord_user_id || p.is_blocked || !["videos", "website"].includes(p.first_source)) return false;
  if ((await scalar("SELECT COUNT(*) FROM product_access WHERE person_id = ? AND status = 'banned'", [placeholderId])) > 0) return false;

  await exec("UPDATE broker_accounts SET person_id = ? WHERE person_id = ?", [ownerId, placeholderId]);
  await exec("DELETE FROM product_access WHERE person_id = ?", [placeholderId]);
  for (const table of MOVE_TABLES) await exec(`UPDATE ${table} SET person_id = ? WHERE person_id = ?`, [ownerId, placeholderId]);
  await exec(
    `UPDATE people o JOIN people x ON x.id = ?
       SET o.email = COALESCE(o.email, x.email), o.email_verified_at = COALESCE(o.email_verified_at, x.email_verified_at),
           o.phone = COALESCE(o.phone, x.phone), o.phone_verified_at = COALESCE(o.phone_verified_at, x.phone_verified_at),
           o.contact_phone = COALESCE(o.contact_phone, x.contact_phone),
           o.full_name = COALESCE(o.full_name, x.full_name), o.country = COALESCE(o.country, x.country)
     WHERE o.id = ?`,
    [placeholderId, ownerId],
  );
  await exec("DELETE FROM people WHERE id = ?", [placeholderId]);
  await logActivity({
    source: "website",
    action: "member.person_merged",
    actorType: "system",
    personId: ownerId,
    summary: `Website person #${placeholderId} merged into person #${ownerId} ${why}`,
    details: { from: placeholderId, into: ownerId },
  });
  return true;
}

/**
 * The opposite direction: the Telegram account a member connects belongs to a BARE person that a bot created when
 * this Telegram user first messaged it (video bot: first_source 'videos'; community bot: 'vip_bot'). Bare means no
 * broker accounts, no product access, no member sessions, no Discord, not blocked. That person is folded into the
 * member (logs, bot-started markers), deleted, and the caller links the Telegram account to the member.
 */
const BARE_MOVE_TABLES = ["verification_checks", "activity_log", "incidents", "video_deliveries", "vip_bot_sessions", "channel_members"];

export async function absorbTelegramPlaceholder(placeholderId: string, memberId: string): Promise<boolean> {
  if (placeholderId === memberId) return true;
  const p = await getPerson(placeholderId);
  const member = await getPerson(memberId);
  if (!p || !member || member.is_blocked || p.is_blocked || p.discord_user_id) return false;
  const used =
    (await scalar("SELECT COUNT(*) FROM broker_accounts WHERE person_id = ?", [placeholderId])) +
    (await scalar("SELECT COUNT(*) FROM product_access WHERE person_id = ?", [placeholderId])) +
    (await scalar("SELECT COUNT(*) FROM member_sessions WHERE person_id = ?", [placeholderId]));
  if (used > 0) return false;

  for (const table of BARE_MOVE_TABLES) await exec(`UPDATE ${table} SET person_id = ? WHERE person_id = ?`, [memberId, placeholderId]);
  await exec(
    `UPDATE people o JOIN people x ON x.id = ?
       SET o.video_bot_started_at = COALESCE(o.video_bot_started_at, x.video_bot_started_at),
           o.community_bot_started_at = COALESCE(o.community_bot_started_at, x.community_bot_started_at),
           o.email = COALESCE(o.email, x.email), o.phone = COALESCE(o.phone, x.phone),
           o.full_name = COALESCE(o.full_name, x.full_name), o.country = COALESCE(o.country, x.country)
     WHERE o.id = ?`,
    [placeholderId, memberId],
  );
  await exec("DELETE FROM people WHERE id = ?", [placeholderId]);
  await logActivity({
    source: "website",
    action: "member.person_merged",
    actorType: "system",
    personId: memberId,
    summary: `Bot-created person #${placeholderId} (Telegram only) merged into member #${memberId} after Telegram Login`,
    details: { from: placeholderId, into: memberId, firstSource: p.first_source },
  });
  return true;
}
