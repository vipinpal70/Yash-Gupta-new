import { NextResponse } from "next/server";
import {
  authorizeUrl,
  createWebsiteState,
  discordClientId,
  getUsableState,
} from "@/lib/community/discord";
import { requestOrigin, safeReturnPath } from "@/lib/community/origin";
import { htmlPage } from "@/lib/community/page";
import { communityEligibility } from "@/lib/community/status";
import { clientIp } from "@/lib/http";
import { logActivity, recordIncident } from "@/lib/log";
import { getMember } from "@/lib/member/session";
import {
  discordJoinReady,
  discordRedirectUri,
  getVipConfig,
} from "@/lib/vip/config";

export const dynamic = "force-dynamic";

/**
 * GET /api/community/discord/start: sends the visitor to Discord's "Authorize" screen.
 *   ?state=<s>   from the community bot: a discord_oauth_states row (source 'bot', unused, unexpired)
 *   (no state)   from the website: needs a member session and active community access; creates the state row.
 *                ?next=/path chooses where to come back to (default /account).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const here = requestOrigin(req);
  const c = await getVipConfig();
  const redirectUri = discordRedirectUri(c, here);
  const ip = clientIp(req);
  const given = url.searchParams.get("state");

  // ---- started in the community bot
  if (given) {
    const st = /^[A-Za-z0-9_-]{16,64}$/.test(given)
      ? await getUsableState(given)
      : null;
    if (!st || st.source !== "bot") {
      return htmlPage(400, {
        title: "This link has expired",
        body: "Join links work once and for a limited time. Open the 5X Traders community bot and tap “Join the Discord server” again.",
      });
    }
    if (!discordJoinReady(c))
      return htmlPage(503, {
        title: "Discord joining is closed",
        body: "Joining the Discord server is turned off right now. Please check back later.",
      });
    try {
      const clientId = await discordClientId(c);
      await logActivity({
        source: "vip_bot",
        action: "vip.discord_login_started",
        actorType: "user",
        actorId: st.telegram_id,
        personId: st.person_id,
        telegramId: st.telegram_id,
        summary: "Opened Login with Discord (bot)",
        ip,
      });
      return NextResponse.redirect(
        authorizeUrl(clientId, redirectUri, st.state),
      );
    } catch (e) {
      await recordIncident({
        source: "vip_bot",
        type: "discord_unavailable",
        reason: (e as Error).message.slice(0, 255),
        personId: st.person_id,
        telegramId: st.telegram_id,
        error: e,
      });
      return htmlPage(503, {
        title: "Something went wrong",
        body: "We couldn’t open Discord right now. Please try again in a few minutes.",
      });
    }
  }

  // ---- started on the website
  const returnTo = safeReturnPath(url.searchParams.get("next"), "/account");
  const back = (error: string) => {
    const to = new URL(returnTo, here);
    to.searchParams.set("community_error", error);
    return NextResponse.redirect(to);
  };
  const member = await getMember();
  if (!member)
    return NextResponse.redirect(
      new URL(`/login?next=${encodeURIComponent(returnTo)}`, here),
    );
  const p = member.person;
  if (!discordJoinReady(c))
    return back("Joining the Discord server isn’t available right now.");
  const elig = await communityEligibility(p);
  if (!elig.eligible)
    return back(
      elig.reason ??
        "Your account isn’t eligible for the 5X Traders community yet.",
    );

  try {
    const clientId = await discordClientId(c);
    const state = await createWebsiteState({
      personId: p.id,
      telegramId: p.telegram_id,
      returnTo,
      ttlMinutes: c.vip.linkTtlMinutes,
    });
    await logActivity({
      source: "vip_bot",
      action: "vip.discord_login_started",
      actorType: "user",
      actorId: p.telegram_id,
      personId: p.id,
      telegramId: p.telegram_id,
      summary: "Opened Login with Discord (website)",
      ip,
    });
    return NextResponse.redirect(authorizeUrl(clientId, redirectUri, state));
  } catch (e) {
    await recordIncident({
      source: "vip_bot",
      type: "discord_unavailable",
      reason: (e as Error).message.slice(0, 255),
      personId: p.id,
      telegramId: p.telegram_id,
      error: e,
    });
    return back(
      "We couldn’t open Discord right now. Please try again in a few minutes.",
    );
  }
}
