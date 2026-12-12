import "server-only";
import type { AdminSession } from "../auth/admin";
import { exec, one } from "../db";
import { logAdmin, recordIncident } from "../log";
import { personLabel } from "../people";
import { isUnreachable, tg, TelegramError } from "../telegram";
import { banFromChannel, kickFromChannel, unbanFromChannel } from "./channel";
import { getVipConfig, type VipConfig } from "./config";
import { banGuildMember, kickGuildMember, unbanGuildMember } from "./discord";

/*
 * Kick / ban / allow rejoin for one person, everywhere it applies (Discord server and/or the
 * Telegram group), ported from the old bot's personActions + /api/admin/members/action.
 * Telegram calls (group kicks and the "removed" notice) use the 5X Traders community bot (community.bot_token).
 *
 *   kick   removed from wherever they are, told on Telegram; community access ('vip') → 'revoked', so they
 *          can verify again (requirements are re-checked). On Telegram a kick is ban + unban.
 *   ban    removed and blocked everywhere: access → 'banned' (website and bot refuse them) until allowed.
 *   allow  lifts Discord / group bans; access 'banned' → 'revoked' (they verify again to rejoin).
 *
 * The state is always re-read from the database, never trusted from the browser.
 */

export type VipAction = "kick" | "ban" | "allow";
export const VIP_ACTIONS: VipAction[] = ["kick", "ban", "allow"];

export type ModerationResult = {
  personId: string;
  label: string;
  done: string[]; // e.g. ["Discord", "Telegram group", "VIP access"]
  failed: { where: string; error: string }[];
  skipped: boolean; // nothing to do for this person
};

type Target = {
  id: string;
  telegram_id: string | null;
  community_bot_started_at: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  telegram_last_name: string | null;
  full_name: string | null;
  email: string | null;
  discord_user_id: string | null;
  access_status: string | null;
  access_broker_account_id: string | null;
  discord_status: string | null;
  channel_status: string | null;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The "removed" notice (from the old bot's kickedNotice), pointing at the new ways back in. */
export const kickedNotice = (reason: string | null, siteUrl?: string | null) =>
  `👋 <b>You've been removed from the 5X Traders community.</b>
${
  reason
    ? `
Reason: <i>${esc(reason)}</i>
`
    : ""
}
Want back in? Send /start${
    siteUrl ? ` or open ${esc(siteUrl)}/account` : ""
  }, check your broker account again and, if you meet the requirements, you'll get new join links. 🔄`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function loadTarget(personId: string, channelId: string) {
  // The person's Discord account: the linked one, else a server member row the bot attached to them.
  return one<Target>(
    `SELECT t.*, d.status AS discord_status, ch.status AS channel_status
     FROM (
       SELECT p.id, p.telegram_id, p.community_bot_started_at, p.telegram_username, p.telegram_first_name, p.telegram_last_name, p.full_name, p.email,
              COALESCE(p.discord_user_id, (SELECT x.discord_user_id FROM discord_members x WHERE x.person_id = p.id
                                           ORDER BY x.status = 'member' DESC, x.updated_at DESC LIMIT 1)) AS discord_user_id,
              a.status AS access_status, a.broker_account_id AS access_broker_account_id
       FROM people p
       LEFT JOIN product_access a ON a.person_id = p.id AND a.product = 'vip'
       WHERE p.id = ?
     ) t
     LEFT JOIN discord_members d ON d.discord_user_id = t.discord_user_id
     LEFT JOIN channel_members ch ON ch.telegram_id = t.telegram_id AND ch.channel_id = ?`,
    [personId, channelId],
  );
}

/** Does `action` apply to a place where the person's status is `s`? (Same rule as the old panel.) */
const applies = (action: VipAction, s: string | null) =>
  action === "kick"
    ? s === "member"
    : action === "ban"
      ? s !== "banned"
      : s === "kicked" || s === "banned";

async function setDiscordStatus(
  t: Target,
  discordUserId: string,
  status: "kicked" | "banned" | "left",
  reason: string | null,
  by: string,
) {
  await exec(
    `INSERT INTO discord_members (discord_user_id, person_id, telegram_id, broker_account_id, status, action_reason, action_by, action_at, left_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE status = VALUES(status), action_reason = VALUES(action_reason), action_by = VALUES(action_by),
       action_at = UTC_TIMESTAMP(), left_at = COALESCE(left_at, UTC_TIMESTAMP()), person_id = COALESCE(person_id, VALUES(person_id)),
       telegram_id = COALESCE(telegram_id, VALUES(telegram_id))`,
    [
      discordUserId,
      t.id,
      t.telegram_id,
      t.access_broker_account_id,
      status,
      reason,
      by,
    ],
  );
}

async function setChannelStatus(
  t: Target,
  channelId: string,
  status: "kicked" | "banned" | "left",
  reason: string | null,
  by: string,
) {
  await exec(
    `INSERT INTO channel_members (telegram_id, channel_id, person_id, broker_account_id, status, action_reason, action_by, action_at, left_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE status = VALUES(status), action_reason = VALUES(action_reason), action_by = VALUES(action_by),
       action_at = UTC_TIMESTAMP(), left_at = COALESCE(left_at, UTC_TIMESTAMP()), person_id = COALESCE(person_id, VALUES(person_id))`,
    [
      t.telegram_id,
      channelId,
      t.id,
      t.access_broker_account_id,
      status,
      reason,
      by,
    ],
  );
}

/** After a kick or ban: unused join links stop working (personal group link, Discord login links from the bot or website). */
async function expireJoinLinks(t: Target) {
  if (t.telegram_id) {
    await exec(
      "UPDATE vip_bot_sessions SET channel_invite_link = NULL, channel_invite_expires_at = NULL, state = NULL WHERE telegram_id = ?",
      [t.telegram_id],
    );
  }
  await exec(
    "UPDATE discord_oauth_states SET expires_at = UTC_TIMESTAMP() WHERE (person_id = ? OR (telegram_id IS NOT NULL AND telegram_id = ?)) AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()",
    [t.id, t.telegram_id],
  );
}

/** Tells them with the community bot. Skipped when they never started it (a bot can't message them first). */
async function notifyKicked(c: VipConfig, t: Target, reason: string | null) {
  if (!t.telegram_id || !c.bot.token || !t.community_bot_started_at) return;
  try {
    await tg(c.bot.token, "sendMessage", {
      chat_id: t.telegram_id,
      text: kickedNotice(reason, c.site.publicUrl || null),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });
  } catch (e) {
    if (isUnreachable(e)) return; // blocked the bot: nothing to fix
    await recordIncident({
      source: "vip_bot",
      type: "notify_failed",
      reason: e instanceof TelegramError ? e.message : errText(e),
      personId: t.id,
      telegramId: t.telegram_id,
      details: { message: "kicked notice" },
      error: e,
    });
  }
}

export async function moderatePerson(
  action: VipAction,
  personId: string,
  opts: {
    admin: AdminSession;
    reason?: string | null;
    source?: "members" | "cleanup";
    config?: VipConfig;
  },
): Promise<ModerationResult> {
  const c = opts.config ?? (await getVipConfig());
  const reason = opts.reason?.trim().slice(0, 255) || null;
  const by = opts.admin.username;
  const t = await loadTarget(personId, c.channel.channelId);
  if (!t)
    return {
      personId,
      label: `Person #${personId}`,
      done: [],
      failed: [{ where: "Database", error: "Person not found" }],
      skipped: false,
    };
  const label = personLabel(t);
  const res: ModerationResult = {
    personId,
    label,
    done: [],
    failed: [],
    skipped: false,
  };

  const discordUser = t.discord_user_id;
  const discordReady =
    c.discord.enabled && !!c.discord.botToken && !!c.discord.guildId;
  const channelReady =
    c.channel.enabled && !!c.channel.channelId && !!c.bot.token;
  const doDiscord =
    discordReady && !!discordUser && applies(action, t.discord_status);
  const doChannel =
    channelReady && !!t.telegram_id && applies(action, t.channel_status);
  const access = t.access_status;
  const doAccess =
    action === "kick"
      ? access === "active" || access === "ineligible"
      : action === "ban"
        ? access !== "banned"
        : access === "banned";

  if (!doDiscord && !doChannel && !doAccess) return { ...res, skipped: true };

  const fail = async (where: string, e: unknown) => {
    const msg = errText(e);
    res.failed.push({ where, error: msg });
    await recordIncident({
      source: "vip_bot",
      type: "removal_failed",
      reason: `${action} on ${where} failed: ${msg}`,
      personId: t.id,
      telegramId: t.telegram_id,
      details: {
        action,
        where,
        discord_user_id: discordUser,
        by,
        source: opts.source ?? "members",
      },
    });
  };

  // Discord server
  if (doDiscord && discordUser) {
    try {
      if (action === "kick") await kickGuildMember(c, discordUser, reason);
      else if (action === "ban") await banGuildMember(c, discordUser, reason);
      else await unbanGuildMember(c, discordUser);
      await setDiscordStatus(
        t,
        discordUser,
        action === "kick" ? "kicked" : action === "ban" ? "banned" : "left",
        action === "allow" ? null : reason,
        by,
      );
      res.done.push("Discord");
    } catch (e) {
      await fail("Discord", e);
    }
    await sleep(250);
  }

  // Telegram group
  if (doChannel && t.telegram_id) {
    try {
      if (action === "kick") await kickFromChannel(c, t.telegram_id);
      else if (action === "ban") await banFromChannel(c, t.telegram_id);
      else await unbanFromChannel(c, t.telegram_id);
      await setChannelStatus(
        t,
        c.channel.channelId,
        action === "kick" ? "kicked" : action === "ban" ? "banned" : "left",
        action === "allow" ? null : reason,
        by,
      );
      res.done.push("Telegram group");
    } catch (e) {
      await fail("Telegram group", e);
    }
    await sleep(250);
  }

  // VIP access. A kick that failed everywhere it was tried leaves the access alone (like the old bot).
  const triedPlaces = Number(doDiscord) + Number(doChannel);
  const removedSomewhere = res.done.length > 0;
  if (
    doAccess &&
    (action !== "kick" || triedPlaces === 0 || removedSomewhere)
  ) {
    try {
      if (action === "kick") {
        await exec(
          `UPDATE product_access SET status = 'revoked', revoked_at = UTC_TIMESTAMP(), revoked_reason = ?, revoked_by = ?
           WHERE person_id = ? AND product = 'vip' AND status IN ('active', 'ineligible')`,
          [reason ?? "Kicked from Spaceship", by, t.id],
        );
      } else if (action === "ban") {
        await exec(
          `INSERT INTO product_access (person_id, product, status, eligible, revoked_at, revoked_reason, revoked_by)
           VALUES (?, 'vip', 'banned', 0, UTC_TIMESTAMP(), ?, ?)
           ON DUPLICATE KEY UPDATE status = 'banned', revoked_at = UTC_TIMESTAMP(), revoked_reason = VALUES(revoked_reason), revoked_by = VALUES(revoked_by)`,
          [t.id, reason ?? "Banned from Spaceship", by],
        );
      } else {
        await exec(
          "UPDATE product_access SET status = 'revoked', revoked_by = ? WHERE person_id = ? AND product = 'vip' AND status = 'banned'",
          [by, t.id],
        );
      }
      res.done.push("VIP access");
    } catch (e) {
      await fail("VIP access", e);
    }
  }
  if (
    action !== "allow" &&
    (removedSomewhere || res.done.includes("VIP access"))
  )
    await expireJoinLinks(t).catch(() => {});

  // Tell them once, only if they were verified (same rule as the old bot).
  if (action === "kick" && access === "active" && res.done.length)
    await notifyKicked(c, t, reason);

  const verb = { kick: "Kicked", ban: "Banned", allow: "Allowed rejoin for" }[
    action
  ];
  const where = res.done.filter((d) => d !== "VIP access");
  await logAdmin(
    opts.admin,
    `vip.${action}`,
    `${verb} ${label}${where.length ? ` (${where.join(" + ")})` : ""}${res.failed.length ? ` · failed: ${res.failed.map((f) => f.where).join(", ")}` : ""}`,
    {
      personId: t.id,
      telegramId: t.telegram_id,
      target: `person:${t.id}`,
      details: {
        reason,
        done: res.done,
        failed: res.failed,
        discord_user_id: discordUser,
        source: opts.source ?? "members",
      },
    },
  );
  return res;
}
