import "server-only";
import { randomBytes } from "node:crypto";
import { exec, one } from "../db";
import type { VipConfig } from "../vip/config";
import { discordFetch, getApplication } from "../vip/discord";

/*
 * "Login with Discord" for the 5X Traders community, hosted by the website (ported from the old bot's
 * src/services/discord.js + src/web/discordCallback.js).
 *
 *   /api/community/discord/start     → Discord authorize (scope identify + guilds.join)
 *   /api/community/discord/callback  → exchange the code, add the person to the server, link the account
 *
 * One-time links live in discord_oauth_states: source 'website' (made by /start for a signed-in member) or
 * 'bot' (made by the community bot, which sends people to /start?state=…).
 */

export type OAuthState = {
  state: string;
  person_id: string | null;
  telegram_id: string | null;
  source: "website" | "bot";
  return_to: string | null;
  expires_at: string;
  used_at: string | null;
};

export type DiscordUser = { id: string; username: string; global_name?: string | null };

// The application ID never changes for a token; remember it so /start doesn't call Discord every time.
const g = globalThis as unknown as { __ygDiscordAppId?: Map<string, string> };
const appIds = (g.__ygDiscordAppId ??= new Map());

/** The saved Client ID, else the bot's application ID (they're the same thing). */
export async function discordClientId(c: VipConfig) {
  if (c.discord.clientId) return c.discord.clientId;
  const cached = appIds.get(c.discord.botToken);
  if (cached) return cached;
  const app = await getApplication(c);
  appIds.set(c.discord.botToken, app.id);
  return app.id;
}

export function authorizeUrl(clientId: string, redirectUri: string, state: string) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "identify guilds.join", state, prompt: "none" });
  // URLSearchParams encodes the space as "+"; Discord expects %20.
  return `https://discord.com/oauth2/authorize?${q.toString().replace(/\+/g, "%20")}`;
}

export const newState = () => randomBytes(24).toString("base64url");

/** A one-time link for a signed-in member on the website. */
export async function createWebsiteState(p: { personId: string; telegramId: string | null; returnTo: string; ttlMinutes: number }) {
  const state = newState();
  await exec(
    `INSERT INTO discord_oauth_states (state, person_id, telegram_id, source, return_to, expires_at)
     VALUES (?, ?, ?, 'website', ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE)`,
    [state, p.personId, p.telegramId, p.returnTo, Math.max(5, Math.round(p.ttlMinutes))],
  );
  return state;
}

/** The state row if it can still be used (unused and unexpired). */
export const getUsableState = (state: string) =>
  one<OAuthState>("SELECT state, person_id, telegram_id, source, return_to, expires_at, used_at FROM discord_oauth_states WHERE state = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()", [state]);

/** Any state row (to tell a used / expired link apart from a made-up one). */
export const getState = (state: string) =>
  one<OAuthState>("SELECT state, person_id, telegram_id, source, return_to, expires_at, used_at FROM discord_oauth_states WHERE state = ?", [state]);

/** Marks the link used, atomically. False when it was already used or has expired. */
export async function consumeState(state: string) {
  const r = await exec("UPDATE discord_oauth_states SET used_at = UTC_TIMESTAMP() WHERE state = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()", [state]);
  return r.affectedRows === 1;
}

export async function setStateDiscordUser(state: string, discordUserId: string) {
  await exec("UPDATE discord_oauth_states SET discord_user_id = ? WHERE state = ?", [discordUserId, state]);
}

/** Exchanges the OAuth2 code for the user's access token and Discord profile. */
export async function exchangeCode(c: VipConfig, code: string, redirectUri: string) {
  const clientId = await discordClientId(c);
  const { data: token } = await discordFetch<{ access_token: string }>("", "/oauth2/token", {
    method: "POST",
    auth: `Basic ${Buffer.from(`${clientId}:${c.discord.clientSecret}`).toString("base64")}`,
    form: { grant_type: "authorization_code", code, redirect_uri: redirectUri },
  });
  const { data: user } = await discordFetch<DiscordUser>("", "/users/@me", { auth: `Bearer ${token.access_token}` });
  return { accessToken: token.access_token, user };
}

/**
 * Adds the user to the server with their OAuth2 token, with discord.member_role_id if set.
 * Needs "Create Instant Invite" (and "Manage Roles" for the role). Already a member → only the role is added.
 */
export async function addToGuild(c: VipConfig, discordUserId: string, accessToken: string, reason: string): Promise<"added" | "already_member"> {
  const roles = c.discord.memberRoleId ? [c.discord.memberRoleId] : undefined;
  const { status } = await discordFetch(c.discord.botToken, `/guilds/${c.discord.guildId}/members/${discordUserId}`, {
    method: "PUT",
    body: { access_token: accessToken, ...(roles ? { roles } : {}) },
    reason,
  });
  if (status === 204 && roles) {
    // Already in the server: Discord ignores `roles` then, so add it separately.
    await discordFetch(c.discord.botToken, `/guilds/${c.discord.guildId}/members/${discordUserId}/roles/${roles[0]}`, { method: "PUT", reason });
  }
  return status === 201 ? "added" : "already_member";
}

export const serverUrl = (c: VipConfig) => (c.discord.guildId ? `https://discord.com/channels/${c.discord.guildId}` : "https://discord.com/app");

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Telegram message after joining (the old bot's joinedSuccess). */
export const joinedSuccessMessage = (name: string | null) =>
  `🎉 <b>Welcome to the 5X Traders community${name ? `, ${esc(name)}` : ""}!</b>\n\nYou've been added to our private Discord server. Open Discord to see the daily updates and trading tips. 📈🔥`;
