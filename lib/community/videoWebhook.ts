import "server-only";
import { randomBytes } from "node:crypto";
import { getSettings, setSettings } from "../settings";
import { tg } from "../telegram";
import { normalizeUrl } from "../vip/config";

/*
 * The video delivery bot (telegram.bot_token) receives its updates through the website webhook
 * <site origin>/api/bot/webhook, protected by telegram.webhook_secret (sent by Telegram in
 * X-Telegram-Bot-Api-Secret-Token). Spaceship → Settings → Telegram bots connects and checks it.
 */

export const WEBHOOK_PATH = "/api/bot/webhook";

type WebhookInfo = { url: string; pending_update_count: number; last_error_date?: number; last_error_message?: string };

export type WebhookStatus = {
  configured: boolean; // bot token set
  expected: string;
  url: string | null;
  connected: boolean;
  pending: number;
  lastError: string | null;
  lastErrorAt: string | null;
  error: string | null; // getWebhookInfo itself failed
};

/** Webhook state of the video bot, compared with the URL for `origin`. */
export async function getVideoWebhookStatus(origin: string): Promise<WebhookStatus> {
  const s = await getSettings("telegram.");
  const expected = `${normalizeUrl(origin)}${WEBHOOK_PATH}`;
  const base: WebhookStatus = { configured: !!s["telegram.bot_token"], expected, url: null, connected: false, pending: 0, lastError: null, lastErrorAt: null, error: null };
  if (!base.configured) return base;
  try {
    const info = await tg<WebhookInfo>(s["telegram.bot_token"], "getWebhookInfo");
    return {
      ...base,
      url: info.url || null,
      connected: !!info.url && info.url === expected && !!s["telegram.webhook_secret"],
      pending: info.pending_update_count ?? 0,
      lastError: info.last_error_message ?? null,
      lastErrorAt: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : null,
    };
  } catch (e) {
    return { ...base, error: (e as Error).message };
  }
}

/** Points the video bot's webhook at `origin` with a fresh secret, and sets its /videos command. */
export async function connectVideoWebhook(origin: string, by: string) {
  const s = await getSettings("telegram.");
  const token = s["telegram.bot_token"];
  if (!token) throw new Error("Save the video delivery bot token first.");
  const url = `${normalizeUrl(origin)}${WEBHOOK_PATH}`;
  if (!url.startsWith("https://")) throw new Error(`Telegram needs a public HTTPS address, but the website address is ${normalizeUrl(origin)}. Set the website address (site.public_url) to your HTTPS domain.`);
  const secret = randomBytes(32).toString("hex");
  await tg(token, "setWebhook", { url, secret_token: secret, allowed_updates: ["message", "callback_query"] });
  // Saved right after Telegram accepted it, so the very next update already matches.
  await setSettings({ "telegram.webhook_secret": secret }, by);
  await tg(token, "setMyCommands", { commands: [{ command: "videos", description: "Get the mentorship videos" }] }).catch(() => {});
  return url;
}

export async function disconnectVideoWebhook(by: string) {
  const s = await getSettings("telegram.");
  if (!s["telegram.bot_token"]) throw new Error("Save the video delivery bot token first.");
  await tg(s["telegram.bot_token"], "deleteWebhook", {});
  // Secret keys can't be cleared through setSettings("") (blank = keep), so rotate to a value nobody has.
  await setSettings({ "telegram.webhook_secret": `off-${randomBytes(16).toString("hex")}` }, by);
}
