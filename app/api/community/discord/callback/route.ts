import { NextResponse } from "next/server";
import { addToGuild, consumeState, exchangeCode, getState, joinedSuccessMessage, serverUrl, setStateDiscordUser, type DiscordUser } from "@/lib/community/discord";
import { requestOrigin, safeReturnPath } from "@/lib/community/origin";
import { htmlPage } from "@/lib/community/page";
import { communityEligibility } from "@/lib/community/status";
import { sendCommunityMessage } from "@/lib/community/telegram";
import { exec, one } from "@/lib/db";
import { clientIp } from "@/lib/http";
import { logActivity, recordIncident } from "@/lib/log";
import { BROKERS, getPerson, getPersonByTelegram, personLabel, type Broker, type Person } from "@/lib/people";
import { isUnreachable } from "@/lib/telegram";
import { discordRedirectUri, getVipConfig } from "@/lib/vip/config";

export const dynamic = "force-dynamic";

/**
 * GET /api/community/discord/callback?code=…&state=…
 * Discord sends people here after "Authorize". We learn their Discord ID, add them to the server and link the
 * account to the person (port of the old bot's src/web/discordCallback.js).
 * Website-started → back to return_to with ?community=discord_joined or ?community_error=…
 * Bot-started → a small "You're in" page, plus a Telegram message from the community bot.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const here = requestOrigin(req);
  const ip = clientIp(req);
  const c = await getVipConfig();
  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");
  const st = stateParam && /^[A-Za-z0-9_-]{16,64}$/.test(stateParam) ? await getState(stateParam) : null;
  const fromWebsite = st?.source === "website";
  const returnTo = safeReturnPath(st?.return_to, "/account");
  const botLink = c.bot.username ? { href: `https://t.me/${c.bot.username}`, label: "Back to the community bot" } : undefined;

  /** Ends with an error, the way this flow started (website redirect or bot page). */
  const fail = (title: string, body: string, status = 400) => {
    if (fromWebsite) {
      const to = new URL(returnTo, here);
      to.searchParams.set("community_error", body);
      return NextResponse.redirect(to);
    }
    return htmlPage(status, { title, body, button: botLink });
  };

  if (url.searchParams.get("error")) {
    return fail("Authorization cancelled", "Discord authorization was cancelled. Tap “Join the Discord server” again whenever you’re ready.");
  }
  if (!code || !st) return fail("Invalid link", "This Discord link isn’t valid. Please start again from the 5X Traders community page or bot.");
  if (!(await consumeState(st.state))) {
    return fail("This link has expired", "Join links work once and for a limited time. Please start again to get a new one.");
  }
  if (!c.discord.enabled) return fail("Discord joining is closed", "Joining the Discord server is turned off right now. Please check back later.", 503);

  const person: Person | null = st.person_id ? await getPerson(st.person_id) : st.telegram_id ? await getPersonByTelegram(st.telegram_id) : null;
  if (!person) return fail("Not verified", "Please verify your broker account first, then try again.", 403);
  const telegramId = person.telegram_id ?? st.telegram_id;
  const via = fromWebsite ? "website" : "bot";

  let discordUser: DiscordUser | null = null;
  const rejected = async (reason: string, title: string, body: string) => {
    await recordIncident({
      source: "vip_bot",
      type: "discord_login_rejected",
      reason,
      personId: person.id,
      telegramId,
      details: { discord_user_id: discordUser?.id ?? null, discord_username: discordUser?.username ?? null, via },
    });
    return fail(title, body, 403);
  };

  if (person.is_blocked) return rejected("Blocked person tried to join Discord", "Access removed", "Your access has been removed. If you think this is a mistake, please contact support.");
  const elig = await communityEligibility(person);
  if (!elig.eligible) {
    if (elig.access?.status === "banned") return rejected("Banned person tried to rejoin Discord", "Access removed", "Your access to the server has been removed. If you think this is a mistake, please contact support.");
    return fail("Not eligible", elig.reason ?? "Your account isn’t eligible for the 5X Traders community right now.", 403);
  }

  try {
    const redirectUri = discordRedirectUri(c, here);
    const { accessToken, user } = await exchangeCode(c, code, redirectUri);
    discordUser = user;
    const displayName = user.global_name || user.username;

    // One Discord account per person, and vice versa.
    if (person.discord_user_id && person.discord_user_id !== user.id) {
      return rejected(
        "Logged in with a different Discord account than the one linked",
        "Different Discord account",
        "Your account is already linked to another Discord account. Log in with that one, or contact support to change it.",
      );
    }
    const other = await one<{ id: string }>("SELECT id FROM people WHERE discord_user_id = ? AND id <> ?", [user.id, person.id]);
    const row = await one<{ person_id: string | null; status: string }>("SELECT person_id, status FROM discord_members WHERE discord_user_id = ?", [user.id]);
    if (other || (row?.person_id && String(row.person_id) !== String(person.id))) {
      return rejected("Discord account already linked to another member", "Account already linked", "This Discord account is already linked to another member. Please contact support.");
    }
    if (row?.status === "banned") {
      return rejected("Banned Discord account tried to rejoin", "Access removed", "Your access to the server has been removed. If you think this is a mistake, please contact support.");
    }

    const access = elig.access;
    const account = access?.broker_account_id
      ? await one<{ broker: Broker; account_ref: string }>("SELECT broker, account_ref FROM broker_accounts WHERE id = ?", [access.broker_account_id])
      : null;
    const reason = `5X Traders community · person #${person.id}${telegramId ? ` / TG ${telegramId}` : ""}${account ? ` · ${BROKERS[account.broker]} ${account.account_ref}` : ""}`;
    const result = await addToGuild(c, user.id, accessToken, reason.slice(0, 400));

    await exec("UPDATE people SET discord_user_id = ?, discord_username = ?, discord_linked_at = COALESCE(discord_linked_at, UTC_TIMESTAMP()) WHERE id = ?", [
      user.id,
      user.username.slice(0, 64),
      person.id,
    ]);
    await exec(
      `INSERT INTO discord_members (discord_user_id, person_id, telegram_id, broker_account_id, username, display_name, status, joined_at, left_at)
       VALUES (?, ?, ?, ?, ?, ?, 'member', UTC_TIMESTAMP(), NULL)
       ON DUPLICATE KEY UPDATE joined_at = IF(status = 'member' AND joined_at IS NOT NULL, joined_at, VALUES(joined_at)),
         person_id = VALUES(person_id), telegram_id = COALESCE(VALUES(telegram_id), telegram_id), broker_account_id = VALUES(broker_account_id),
         username = VALUES(username), display_name = VALUES(display_name), status = 'member', left_at = NULL`,
      [user.id, person.id, telegramId, access?.broker_account_id ?? null, user.username.slice(0, 64), displayName.slice(0, 128)],
    );
    await setStateDiscordUser(st.state, user.id);
    await logActivity({
      source: "vip_bot",
      action: "vip.discord_joined",
      actorType: "user",
      actorId: telegramId,
      personId: person.id,
      telegramId,
      target: `discord:${user.id}`,
      summary: `${personLabel(person)} ${result === "added" ? "joined" : "is already in"} the Discord server as ${user.username} (${via})`,
      details: { discord_user_id: user.id, username: user.username, result, via },
      ip,
    });

    const server = serverUrl(c);
    // Started in the community bot, so the bot can message them.
    if (!fromWebsite && telegramId && c.bot.token) {
        await sendCommunityMessage(c, telegramId, joinedSuccessMessage(displayName), { reply_markup: { inline_keyboard: [[{ text: "💬 Open Discord", url: server }]] } }).catch(async (e) => {
          if (!isUnreachable(e)) {
            await recordIncident({ source: "vip_bot", type: "notify_failed", reason: (e as Error).message.slice(0, 255), personId: person.id, telegramId, details: { message: "discord joined" } });
          }
        });
    }

    if (fromWebsite) {
      const to = new URL(returnTo, here);
      to.searchParams.set("community", "discord_joined");
      return NextResponse.redirect(to);
    }
    return htmlPage(200, {
      title: `You’re in, ${displayName}! 🎉`,
      body: "You’ve been added to the 5X Traders Discord server. Opening Discord…",
      button: { href: server, label: "Open Discord" },
      secondary: botLink,
      autoRedirect: server,
    });
  } catch (e) {
    const msg = (e as Error).message;
    await recordIncident({
      source: "vip_bot",
      type: "discord_join_failed",
      reason: msg.slice(0, 255),
      personId: person.id,
      telegramId,
      details: { discord_user_id: discordUser?.id ?? null, via, state_prefix: st.state.slice(0, 6) },
    });
    return fail("Something went wrong", "We couldn’t add you to the Discord server. Please try again in a few minutes.", 500);
  }
}
