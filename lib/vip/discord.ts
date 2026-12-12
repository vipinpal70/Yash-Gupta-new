import "server-only";
import type { VipConfig } from "./config";

/*
 * Discord REST v10 with the bot token (discord.bot_token). Used by /spaceship for kicks, bans,
 * allow-rejoin and the Setup checks, and by the website's "Login with Discord" (lib/community/discord.ts).
 * The community bot process keeps the gateway (member join/leave tracking); nothing here needs it.
 */

const API = "https://discord.com/api/v10";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class DiscordError extends Error {
  constructor(message: string, public status = 0) {
    super(message);
  }
}

export type DiscordFetchOpts = { method?: string; auth?: string; body?: unknown; form?: Record<string, string>; reason?: string | null };

/** Discord REST call. Uses `Bot <token>` unless `auth` (a full Authorization value) is given. */
export async function discordFetch<T = unknown>(botToken: string, path: string, opts: DiscordFetchOpts = {}): Promise<{ status: number; data: T }> {
  const method = opts.method ?? "GET";
  const auth = opts.auth ?? (botToken ? `Bot ${botToken}` : "");
  if (!auth) throw new DiscordError("The Discord bot token isn’t set (5X Traders community → Settings → Discord server)");
  const headers: Record<string, string> = { Authorization: auth };
  if (opts.reason) headers["X-Audit-Log-Reason"] = encodeURIComponent(opts.reason.slice(0, 400));
  if (opts.form) headers["Content-Type"] = "application/x-www-form-urlencoded";
  else if (opts.body !== undefined) headers["Content-Type"] = "application/json";

  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers,
        body: opts.form ? new URLSearchParams(opts.form) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new DiscordError(`Could not reach Discord: ${e instanceof Error ? e.message : e}`);
    }
    const data = (res.status === 204 ? null : await res.json().catch(() => null)) as (T & { message?: string; error_description?: string; retry_after?: number }) | null;
    // Respect a short rate limit once or twice.
    if (res.status === 429 && attempt < 3) {
      const wait = Number(data?.retry_after ?? res.headers.get("retry-after") ?? 1);
      if (wait <= 5) {
        await sleep(Math.ceil(wait * 1000) + 100);
        continue;
      }
    }
    if (!res.ok) {
      throw new DiscordError(`Discord ${method} ${path.split("?")[0]} failed (HTTP ${res.status}): ${data?.message ?? data?.error_description ?? "unknown error"}`, res.status);
    }
    return { status: res.status, data: data as T };
  }
}

/* ---------------------------------------------------------------- moderation */

/** Removes someone from the server (they can join again through the bot). 404 = already gone. */
export async function kickGuildMember(c: VipConfig, discordUserId: string, reason: string | null) {
  try {
    await discordFetch(c.discord.botToken, `/guilds/${c.discord.guildId}/members/${discordUserId}`, { method: "DELETE", reason });
  } catch (e) {
    if ((e as DiscordError).status !== 404) throw e;
  }
}

/** Bans someone (works even if they aren't in the server right now). Needs "Ban Members". */
export async function banGuildMember(c: VipConfig, discordUserId: string, reason: string | null) {
  await discordFetch(c.discord.botToken, `/guilds/${c.discord.guildId}/bans/${discordUserId}`, { method: "PUT", body: { delete_message_seconds: 0 }, reason });
}

/** Lifts a ban. 404 = wasn't banned. */
export async function unbanGuildMember(c: VipConfig, discordUserId: string) {
  try {
    await discordFetch(c.discord.botToken, `/guilds/${c.discord.guildId}/bans/${discordUserId}`, { method: "DELETE", reason: "Allowed to rejoin from Spaceship" });
  } catch (e) {
    if ((e as DiscordError).status !== 404) throw e;
  }
}

/* ---------------------------------------------------------------- setup helpers */

export type DiscordApplication = {
  id: string;
  name: string;
  flags: number;
  redirect_uris?: string[];
  bot?: { id: string; username: string };
};

export const PERM = {
  CREATE_INSTANT_INVITE: BigInt(1) << BigInt(0),
  KICK_MEMBERS: BigInt(1) << BigInt(1),
  BAN_MEMBERS: BigInt(1) << BigInt(2),
  ADMINISTRATOR: BigInt(1) << BigInt(3),
  VIEW_CHANNEL: BigInt(1) << BigInt(10),
  MANAGE_ROLES: BigInt(1) << BigInt(28),
} as const;
export const INTENT_MEMBERS = 1 << 14;
export const INTENT_MEMBERS_LIMITED = 1 << 15;

export function requiredPermissions(c: VipConfig) {
  let p = PERM.CREATE_INSTANT_INVITE | PERM.KICK_MEMBERS | PERM.BAN_MEMBERS | PERM.VIEW_CHANNEL;
  if (c.discord.memberRoleId) p |= PERM.MANAGE_ROLES;
  return p;
}

/** "Add bot to server" link with the permissions the community needs pre-selected. */
export function botInviteUrl(clientId: string, c: VipConfig) {
  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("scope", "bot");
  url.searchParams.set("permissions", requiredPermissions(c).toString());
  if (c.discord.guildId) {
    url.searchParams.set("guild_id", c.discord.guildId);
    url.searchParams.set("disable_guild_select", "true");
  }
  return url.toString();
}

export const getApplication = async (c: VipConfig) => (await discordFetch<DiscordApplication>(c.discord.botToken, "/applications/@me")).data;

// A good secret check is remembered for 10 minutes so refreshing the Setup page doesn't hit
// Discord's strictly rate-limited token endpoint every time.
const g = globalThis as unknown as { __vipSecretOk?: Map<string, number> };
const secretOk = (g.__vipSecretOk ??= new Map());

/** 'valid' | 'rejected' | any other string = temporary problem (rate limit, outage). */
export async function checkClientSecret(appId: string, clientSecret: string): Promise<string> {
  const key = `${appId}:${clientSecret}`;
  if (Date.now() - (secretOk.get(key) ?? 0) < 10 * 60_000) return "valid";
  try {
    await discordFetch("", "/oauth2/token", {
      method: "POST",
      auth: `Basic ${Buffer.from(key).toString("base64")}`,
      form: { grant_type: "client_credentials", scope: "identify" },
    });
    secretOk.set(key, Date.now());
    return "valid";
  } catch (e) {
    const err = e as DiscordError;
    if (err.status === 401 || /invalid_client/i.test(err.message)) return "rejected";
    if (err.status === 429) return "Discord is rate limiting these checks";
    return err.message.replace(/^Discord POST \/oauth2\/token failed /, "");
  }
}

/** Turns on the (limited) Server Members Intent through the API (bots in < 100 servers). */
export async function enableMembersIntent(c: VipConfig) {
  const app = await getApplication(c);
  if (app.flags & (INTENT_MEMBERS | INTENT_MEMBERS_LIMITED)) return false;
  await discordFetch(c.discord.botToken, "/applications/@me", { method: "PATCH", body: { flags: app.flags | INTENT_MEMBERS_LIMITED } });
  return true;
}
