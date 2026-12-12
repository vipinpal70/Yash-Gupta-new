import "server-only";
import { getRules, type Broker } from "../people";
import { flag, getSettings, type Settings } from "../settings";

/*
 * What the member login can offer right now, from the shared settings:
 *   - a broker is offered when it's switched on (broker.<b>.enabled) AND configured (API token / ref code);
 *   - Elefin email codes are sent when Resend is configured (email.resend_api_key + email.from_email);
 *   - "Log in with Telegram" opens the video delivery bot with a start link (lib/member/telegramLogin.ts).
 */

export const BROKER_ORDER: Broker[] = ["elefin", "xm", "coinswitch"];

export function brokersReady(s: Settings): Record<Broker, boolean> {
  return {
    elefin: flag(s["broker.elefin.enabled"]) && !!s["broker.elefin.api_token"]?.trim() && !!s["broker.elefin.api_base"]?.trim(),
    xm: flag(s["broker.xm.enabled"]) && !!s["broker.xm.api_token"]?.trim(),
    coinswitch: flag(s["broker.coinswitch.enabled"]) && !!s["broker.coinswitch.ref_code"]?.trim(),
  };
}

/** Email codes can be sent (Resend configured). */
export const emailOtpReady = (s: Settings) => !!s["email.resend_api_key"]?.trim() && !!s["email.from_email"]?.trim();

/** The 5X Traders community bot's username (written by the bot process on start). */
export const communityBotUsername = (s: Settings) => (s["community.bot_username"] || s["site.vip_bot_username"] || "").replace(/^@/, "").trim();

/** "Log in with Telegram" works through the 5X Traders community bot (start link login_<token>, answered by the bot). */
export const telegramLoginReady = (s: Settings) => (!!s["community.bot_token"]?.trim() || !!process.env.COMMUNITY_BOT_TOKEN) && !!communityBotUsername(s);

export const signupUrl = (s: Settings, b: Broker) => s[`broker.${b}.signup_url`]?.trim() || "";

export const videoBotUsername = (s: Settings) => (s["telegram.bot_username"] || "").replace(/^@/, "").trim();

export const videoBotStartUrl = (s: Settings) => {
  const u = videoBotUsername(s);
  return u ? `https://t.me/${u}?start=video` : null;
};

const ruleValue = (r: Record<string, { value: string; active: boolean }>, k: string) => (r[k]?.active ? Number(r[k].value) || 0 : 0);

/** Public, non-secret login settings for the browser (login page, "connect another broker"). */
export async function loginConfig(settings?: Settings) {
  const s = settings ?? (await getSettings());
  const ready = brokersReady(s);
  const [elefinRules, xmRules] = await Promise.all([getRules("vip", "elefin"), getRules("vip", "xm")]);
  return {
    brokers: BROKER_ORDER.filter((b) => ready[b]),
    signup: { elefin: signupUrl(s, "elefin"), xm: signupUrl(s, "xm"), coinswitch: signupUrl(s, "coinswitch") },
    minLots: { elefin: ruleValue(elefinRules, "min_lots"), xm: ruleValue(xmRules, "min_lots") },
    emailOtp: emailOtpReady(s),
    telegram: telegramLoginReady(s),
    supportUrl: s["videos.support_url"]?.trim() || s["site.telegram_url"]?.trim() || "",
  };
}
export type LoginConfig = Awaited<ReturnType<typeof loginConfig>>;
