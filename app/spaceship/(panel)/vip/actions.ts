"use server";

import { requireAdminAction } from "@/lib/auth/admin";
import { exec, one, rows } from "@/lib/db";
import { logAdmin, recordIncident } from "@/lib/log";
import { back, checked, str } from "@/lib/spaceship/actions";
import { setSettings, type Settings } from "@/lib/settings";
import { getVipConfig, normalizeUrl } from "@/lib/vip/config";
import { enableMembersIntent } from "@/lib/vip/discord";
import { GATEWAY_RESTART_KEY } from "@/lib/vip/heartbeat";

/* Server actions for 5X Traders community → Settings and Setup & status. Every action checks vip.settings. */

const SETTINGS = "/spaceship/vip/settings";
const SETUP = "/spaceship/vip/setup";

const SNOWFLAKE = /^\d{15,25}$/;
const isUrl = (v: string) => /^https?:\/\/[^\s]+$/i.test(v);

async function save(values: Settings, by: string, admin: Awaited<ReturnType<typeof requireAdminAction>>, what: string) {
  const changed = await setSettings(values, by);
  if (changed.length) {
    // Never log secret values, only which keys changed.
    await logAdmin(admin, "vip.settings_saved", `${what}: changed ${changed.join(", ")}`, { target: `settings:${what.toLowerCase()}`, details: { keys: changed } });
  }
  return changed;
}

/** Legacy: asked the old bot to reconnect its Discord gateway. The community bot ignores this key (harmless). */
async function requestRestart(by: string) {
  await setSettings({ [GATEWAY_RESTART_KEY]: new Date().toISOString() }, by);
}

/* ---------------------------------------------------------------- questionnaire + limits */

export async function saveVipBasics(form: FormData) {
  const admin = await requireAdminAction("vip.settings");
  const ttl = Number(str(form, "vip.join_link_ttl_minutes"));
  const checks = Number(str(form, "vip.max_checks_per_hour"));
  if (!Number.isInteger(ttl) || ttl < 5 || ttl > 10080) back(SETTINGS, "err", "Join link lifetime must be a whole number of minutes between 5 and 10080");
  if (!Number.isInteger(checks) || checks < 1 || checks > 1000) back(SETTINGS, "err", "Checks per hour must be a whole number between 1 and 1000");
  const changed = await save(
    { "vip.questionnaire_enabled": checked(form, "vip.questionnaire_enabled") ? "1" : "0", "vip.join_link_ttl_minutes": String(ttl), "vip.max_checks_per_hour": String(checks) },
    admin.username,
    admin,
    "Questionnaire and limits",
  );
  back(SETTINGS, "ok", changed.length ? "Questionnaire and limits saved" : "Nothing changed");
}

/* ---------------------------------------------------------------- join requirements */

export async function saveVipRequirements(form: FormData) {
  const admin = await requireAdminAction("vip.settings");
  const broker = str(form, "broker");
  if (broker !== "elefin" && broker !== "xm") back(SETTINGS, "err", "Unknown broker");
  const list = await rows<{ rule_key: string; value: string; is_active: number }>("SELECT rule_key, value, is_active FROM eligibility_rules WHERE product = 'vip' AND broker = ?", [broker]);
  const changes: string[] = [];
  for (const r of list) {
    const hasValue = form.has(`v:${r.rule_key}`);
    const hasToggle = form.has(`t:${r.rule_key}`);
    let value = r.value;
    if (hasValue) {
      value = str(form, `v:${r.rule_key}`);
      const n = Number(value);
      if (value === "" || !Number.isFinite(n) || n < 0) back(SETTINGS, "err", "Requirement values must be positive numbers");
      if (r.rule_key === "lots_window_days" && !(Number.isInteger(n) && n >= 1 && n <= 365)) back(SETTINGS, "err", "The XM lots window must be 1 to 365 days");
      if (/days|trades/.test(r.rule_key) && !Number.isInteger(n)) back(SETTINGS, "err", "Days and trades must be whole numbers");
      value = String(n);
    }
    const active = hasToggle ? (checked(form, `a:${r.rule_key}`) ? 1 : 0) : Number(r.is_active);
    if (value === r.value && active === Number(r.is_active)) continue;
    await exec("UPDATE eligibility_rules SET value = ?, is_active = ?, updated_by = ? WHERE product = 'vip' AND broker = ? AND rule_key = ?", [value, active, admin.username, broker, r.rule_key]);
    changes.push(`${r.rule_key}=${value}${active ? " (on)" : " (off)"}`);
  }
  const label = broker === "xm" ? "XM" : "Elefin";
  if (changes.length) {
    await logAdmin(admin, "vip.requirements_saved", `${label} community join requirements: ${changes.join(", ")}`, { target: `rules:vip:${broker}`, details: { broker, changes } });
  }
  back(SETTINGS, "ok", changes.length ? `${label} join requirements saved` : "Nothing changed");
}

/* ---------------------------------------------------------------- Discord server */

export async function saveVipDiscord(form: FormData) {
  const admin = await requireAdminAction("vip.settings");
  const values: Settings = {
    "discord.enabled": checked(form, "discord.enabled") ? "1" : "0",
    "discord.bot_token": str(form, "discord.bot_token"),
    "discord.client_secret": str(form, "discord.client_secret"),
    "discord.guild_id": str(form, "discord.guild_id"),
    "discord.client_id": str(form, "discord.client_id"),
    "discord.member_role_id": str(form, "discord.member_role_id"),
    // Legacy address of the old bot server: kept as-is unless the admin ticks "Clear the old bot server address".
    "discord.public_url": checked(form, "discord.clear_public_url") ? "" : normalizeUrl(str(form, "discord.public_url")),
  };
  for (const k of ["discord.guild_id", "discord.client_id", "discord.member_role_id"]) {
    if (values[k] && !SNOWFLAKE.test(values[k])) back(SETTINGS, "err", "Discord IDs are long numbers, e.g. 123456789012345678");
  }
  if (values["discord.public_url"] && !isUrl(values["discord.public_url"])) back(SETTINGS, "err", "The website address must start with https:// (or http:// for testing)");
  if (/\s/.test(values["discord.bot_token"]) || /\s/.test(values["discord.client_secret"])) back(SETTINGS, "err", "Tokens can’t contain spaces");
  const changed = await save(values, admin.username, admin, "Discord server");
  // Legacy signal (the community bot re-reads Discord settings itself and ignores it).
  if (changed.some((k) => k === "discord.bot_token" || k === "discord.guild_id" || k === "discord.enabled")) await requestRestart(admin.username);
  back(SETTINGS, "ok", changed.length ? "Discord settings saved" : "Nothing changed");
}

/* ---------------------------------------------------------------- Telegram channel */

/** Personal channel links belong to one channel: drop them when the channel changes. */
async function clearChannelInvites() {
  await exec("UPDATE vip_bot_sessions SET channel_invite_link = NULL, channel_invite_expires_at = NULL WHERE channel_invite_link IS NOT NULL");
}

export async function saveVipChannel(form: FormData) {
  const admin = await requireAdminAction("vip.settings");
  const id = str(form, "telegram.channel_id");
  if (id && !/^-\d{5,20}$/.test(id)) back(SETTINGS, "err", "Group and channel IDs look like -1001234567890. Pick yours from the list instead.");
  const enabled = checked(form, "telegram.channel_enabled");
  if (enabled && !id) back(SETTINGS, "err", "Pick a group before turning the Telegram group on");
  const changed = await save({ "telegram.channel_enabled": enabled ? "1" : "0", "telegram.channel_id": id }, admin.username, admin, "Telegram channel");
  if (changed.includes("telegram.channel_id")) await clearChannelInvites();
  back(SETTINGS, "ok", changed.length ? "Telegram group saved" : "Nothing changed");
}

export async function pickVipChannel(form: FormData) {
  const admin = await requireAdminAction("vip.settings");
  const chatId = str(form, "chat_id");
  const chat = await one<{ chat_id: string; title: string | null }>("SELECT chat_id, title FROM bot_chats WHERE chat_id = ?", [chatId]);
  if (!chat) back(SETTINGS, "err", "That channel isn’t in the list any more. Refresh the page.");
  const changed = await save({ "telegram.channel_id": chat.chat_id, "telegram.channel_enabled": "1" }, admin.username, admin, "Telegram channel");
  if (changed.includes("telegram.channel_id")) await clearChannelInvites();
  back(SETTINGS, "ok", `Now using “${chat.title || chat.chat_id}” as the community’s Telegram group`);
}

/* ---------------------------------------------------------------- Setup fixes */

export async function enableVipIntent() {
  const admin = await requireAdminAction("vip.settings");
  const c = await getVipConfig();
  try {
    const turnedOn = await enableMembersIntent(c);
    await logAdmin(admin, "vip.discord_intent_enabled", turnedOn ? "Enabled the Discord Server Members Intent" : "Server Members Intent was already on", { target: "discord:intent" });
  } catch (e) {
    const msg = (e as Error).message;
    await recordIncident({ source: "vip_bot", type: "discord_connection_error", reason: `Enabling the Server Members Intent failed: ${msg}`.slice(0, 255) });
    back(SETUP, "err", `Could not enable it: ${msg}`);
  }
  back(SETUP, "ok", "Server Members Intent enabled. The community bot’s next member sync will use it.");
}
