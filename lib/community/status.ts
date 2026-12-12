import "server-only";
import { one } from "../db";
import type { Person } from "../people";
import { channelJoinReady, discordJoinReady, getVipConfig, type VipConfig } from "../vip/config";

/*
 * Where a signed-in member stands with the 5X Traders community (DB product 'vip'):
 * eligible or not (and why), and their Discord server / Telegram group membership.
 * This is the body of GET /api/community/status (the account page and /community use it).
 */

export type CommunityStatus = {
  eligible: boolean;
  reason: string | null;
  discord: { enabled: boolean; joined: boolean; username: string | null; status: string | null };
  telegram: { enabled: boolean; telegramLinked: boolean; joined: boolean; status: string | null };
  botUsername: string | null;
};

type VipAccess = { status: "active" | "ineligible" | "revoked" | "banned"; eligible: number; broker_account_id: string | null };

export const getVipAccess = (personId: string | number) =>
  one<VipAccess>("SELECT status, eligible, broker_account_id FROM product_access WHERE person_id = ? AND product = 'vip'", [String(personId)]);

/** eligible = 'vip' access active and eligible, and the person isn't blocked. */
export async function communityEligibility(person: Pick<Person, "id" | "is_blocked">): Promise<{ eligible: boolean; reason: string | null; access: VipAccess | null }> {
  const access = await getVipAccess(person.id);
  if (person.is_blocked) return { eligible: false, reason: "Your account is blocked. If you think this is a mistake, please contact support.", access };
  if (!access) return { eligible: false, reason: "Connect a broker account that meets the 5X Traders community requirements.", access };
  if (access.status === "banned") return { eligible: false, reason: "Your access to the 5X Traders community has been removed. If you think this is a mistake, please contact support.", access };
  if (access.status === "revoked") return { eligible: false, reason: "Your community access was reset. Check your broker account again on your account page to rejoin.", access };
  if (access.status === "active" && Number(access.eligible) === 1) return { eligible: true, reason: null, access };
  const last = await one<{ reason: string | null }>(
    "SELECT reason FROM verification_checks WHERE person_id = ? AND product = 'vip' AND result IN ('failed', 'not_found') ORDER BY id DESC LIMIT 1",
    [String(person.id)],
  );
  return {
    eligible: false,
    reason: `Your broker account doesn’t meet the 5X Traders community requirements yet${last?.reason ? `: ${last.reason}` : "."}`,
    access,
  };
}

/** The person's Discord account: the linked one, else a server member row attached to them. */
export async function discordMembership(person: Pick<Person, "id" | "discord_user_id" | "discord_username">) {
  const row = await one<{ discord_user_id: string; username: string | null; status: string }>(
    person.discord_user_id
      ? "SELECT discord_user_id, username, status FROM discord_members WHERE discord_user_id = ?"
      : "SELECT discord_user_id, username, status FROM discord_members WHERE person_id = ? ORDER BY status = 'member' DESC, updated_at DESC LIMIT 1",
    [person.discord_user_id ?? String(person.id)],
  );
  return { userId: person.discord_user_id ?? row?.discord_user_id ?? null, username: person.discord_username ?? row?.username ?? null, status: row?.status ?? null };
}

export async function getCommunityStatus(person: Person, config?: VipConfig): Promise<CommunityStatus> {
  const c = config ?? (await getVipConfig());
  const [elig, discord, channel] = await Promise.all([
    communityEligibility(person),
    discordMembership(person),
    person.telegram_id && c.channel.channelId
      ? one<{ status: string }>("SELECT status FROM channel_members WHERE telegram_id = ? AND channel_id = ?", [person.telegram_id, c.channel.channelId])
      : Promise.resolve(null),
  ]);
  return {
    eligible: elig.eligible,
    reason: elig.reason,
    discord: { enabled: discordJoinReady(c), joined: discord.status === "member", username: discord.username, status: discord.status },
    telegram: { enabled: channelJoinReady(c), telegramLinked: !!person.telegram_id, joined: channel?.status === "member", status: channel?.status ?? null },
    botUsername: c.bot.username || null,
  };
}
