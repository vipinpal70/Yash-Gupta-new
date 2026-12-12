import "server-only";
import { scalar } from "../db";
import { getRules } from "../people";
import { flag, getSettings, num, type Settings } from "../settings";

/*
 * Settings used by exclusive videos (all in the shared `settings` table):
 *   videos.*   page text, re-delivery rules, intro/outro, protect content
 *              (+ videos.page_url, videos.support_url: not in the schema defaults, saved from Videos → Settings)
 *   email.*    email OTP through Resend (+ email.header, optional, not in the schema defaults)
 *   telegram.* the one shared bot (token, username, Telegram Login client id/secret, test chat)
 *   broker.*   shared broker API access and sign-up links
 */

export const allSettings = () => getSettings();

export function brokersAvailable(s: Settings) {
  return {
    elefin: flag(s["broker.elefin.enabled"]),
    xm: flag(s["broker.xm.enabled"]) && !!s["broker.xm.api_token"],
    coinswitch: flag(s["broker.coinswitch.enabled"]) && !!s["broker.coinswitch.ref_code"]?.trim(),
  };
}

export const botStartUrl = (s: Settings) => (s["telegram.bot_username"] ? `https://t.me/${s["telegram.bot_username"].replace(/^@/, "")}?start=video` : null);

export const telegramLoginReady = (s: Settings) => !!(s["telegram.bot_token"] && s["telegram.bot_username"]);

export const otpEnabled = (s: Settings) => flag(s["email.otp_enabled"]);

export const redelivery = (s: Settings) => ({ allow: flag(s["videos.allow_redelivery"]), cooldownMinutes: Math.max(0, num(s["videos.redelivery_cooldown_minutes"], 0)) });

const ruleValue = (r: Record<string, { value: string; active: boolean }>, k: string) => (r[k]?.active ? Number(r[k].value) || 0 : 0);

/** Public, non-secret settings for the /exclusive page. */
export async function publicConfig() {
  const s = await getSettings();
  const [elefinRules, xmRules, videoCount] = await Promise.all([getRules("videos", "elefin"), getRules("videos", "xm"), scalar("SELECT COUNT(*) FROM videos WHERE is_active = 1")]);
  const b = brokersAvailable(s);
  return {
    enabled: flag(s["videos.enabled"]),
    title: s["videos.title"] || "Exclusive mentorship videos",
    subtitle: s["videos.subtitle"] || "",
    supportUrl: s["videos.support_url"] || s["site.telegram_url"] || "",
    otpEnabled: otpEnabled(s),
    botUsername: (s["telegram.bot_username"] || "").replace(/^@/, ""),
    telegramLoginReady: telegramLoginReady(s),
    videoCount,
    brokers: {
      elefin: { enabled: b.elefin, signupUrl: s["broker.elefin.signup_url"] || "", minLots: ruleValue(elefinRules, "min_lots") },
      xm: {
        enabled: b.xm,
        signupUrl: s["broker.xm.signup_url"] || "",
        minLots: ruleValue(xmRules, "min_lots"),
        windowDays: Math.min(365, Math.max(1, Number(xmRules.lots_window_days?.value) || 90)),
      },
      coinswitch: { enabled: b.coinswitch, signupUrl: s["broker.coinswitch.signup_url"] || "" },
    },
  };
}
export type PublicConfig = Awaited<ReturnType<typeof publicConfig>>;
