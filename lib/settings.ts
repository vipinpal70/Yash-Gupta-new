import "server-only";
import { exec, rows } from "./db";
import { defaultSettings } from "./schema.mjs";

/*
 * Settings live in the `settings` table under namespaced keys (site.*, broker.elefin.*, telegram.*,
 * discord.*, vip.*, videos.*, email.*). Every product reads the same rows, so e.g. the Elefin token
 * is entered once in /spaceship and used by both the VIP bot and the exclusive videos page.
 */

export type Settings = Record<string, string>;

const DEFAULTS: Settings = Object.fromEntries(defaultSettings.map(([k, v]) => [k, v]));
export const SECRET_KEYS = new Set(defaultSettings.filter((d) => d[2]).map((d) => d[0]));
export const SETTING_HELP: Record<string, string> = Object.fromEntries(defaultSettings.map(([k, , , d]) => [k, d]));

/** Every setting (defaults filled in). Pass a prefix like "videos." to get only those. */
export async function getSettings(prefix?: string): Promise<Settings> {
  const list = await rows<{ key: string; value: string | null }>(
    prefix ? "SELECT `key`, `value` FROM settings WHERE `key` LIKE ?" : "SELECT `key`, `value` FROM settings",
    prefix ? [`${prefix}%`] : [],
  );
  const out: Settings = {};
  for (const [k, v] of Object.entries(DEFAULTS)) if (!prefix || k.startsWith(prefix)) out[k] = v;
  for (const r of list) if (r.value !== null) out[r.key] = r.value;
  return out;
}

export async function getSetting(key: string): Promise<string> {
  const s = await getSettings(key);
  return s[key] ?? "";
}

/**
 * Saves settings. Secret keys sent as "" are skipped (blank = keep the stored value).
 * Returns the keys that actually changed, so callers can log them.
 */
export async function setSettings(values: Settings, by: string | null = null): Promise<string[]> {
  const current = await getSettings();
  const changed: string[] = [];
  for (const [key, raw] of Object.entries(values)) {
    const value = String(raw ?? "");
    if (SECRET_KEYS.has(key) && value === "") continue;
    if (current[key] === value) continue;
    await exec(
      "INSERT INTO settings (`key`, `value`, is_secret, description, updated_by) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updated_by = VALUES(updated_by)",
      [key, value, SECRET_KEYS.has(key) ? 1 : 0, SETTING_HELP[key] ?? null, by],
    );
    changed.push(key);
  }
  return changed;
}

export const flag = (v: string | undefined) => v === "1" || v === "true";
export const num = (v: string | undefined, fallback = 0) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? n : fallback;
};

export function maskSecret(v: string) {
  if (!v) return "";
  return v.length <= 8 ? "••••••••" : `••••••••${v.slice(-4)}`;
}

/** Public, non-secret website settings for the site layout and pages. */
export async function getSiteSettings() {
  const s = await getSettings();
  return {
    name: s["site.name"],
    tagline: s["site.tagline"],
    heroText: s["site.hero_text"],
    telegram: s["site.telegram_url"],
    instagram: s["site.instagram_url"],
    youtube: s["site.youtube_url"],
    whatsapp: s["site.whatsapp_url"],
    email: s["site.contact_email"],
    // The 5X Traders community bot (written by the bot on start); an explicit override wins.
    vipBot: s["site.vip_bot_username"] || s["community.bot_username"],
    announcement: s["site.announcement"],
    videosEnabled: flag(s["videos.enabled"]),
  };
}
export type SiteSettings = Awaited<ReturnType<typeof getSiteSettings>>;
