import "server-only";
import { testElefin } from "../brokers/elefin";
import { testXm } from "../brokers/xm";
import { scalar } from "../db";
import { ago } from "../format";
import { getSettings } from "../settings";
import { getMe } from "../telegram";
import { addToChannelUrl, addToGroupUrl, inspectChannel } from "./channel";
import { configuredOrigin, discordRedirectUri, getVipConfig, type VipConfig } from "./config";
import {
  botInviteUrl,
  checkClientSecret,
  discordFetch,
  getApplication,
  INTENT_MEMBERS,
  INTENT_MEMBERS_LIMITED,
  PERM,
  requiredPermissions,
  type DiscordError,
} from "./discord";
import { gatewayLabel, getHeartbeat, type Heartbeat } from "./heartbeat";

/*
 * Live configuration checks for 5X Traders community → Setup & status (ported from the old src/services/setupStatus.js).
 *
 * Architecture: the website hosts "Login with Discord" (/api/community/discord/*) and creates personal Telegram
 * group links; the 5X Traders community bot (community.bot_token, its own process with long polling) is the admin
 * of the Telegram group, approves join requests and syncs Discord members over REST (no gateway). Everything that can be checked over
 * HTTP is checked live (Discord REST, Telegram Bot API, broker APIs). The bot process's own runtime state comes
 * from the heartbeat it writes to settings `vip.bot_heartbeat`.
 */

export type CheckStatus = "ok" | "warn" | "error" | "off";
export type Check = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  link?: { href: string; label: string; external?: boolean };
  fix?: { href: string; label: string };
  copy?: string;
  action?: "enable_intent";
  extra?: string;
};
export type CheckGroup = { id: string; title: string; checks: Check[] };

const ok = (id: string, label: string, detail: string, more: Partial<Check> = {}): Check => ({ id, label, status: "ok", detail, ...more });
const warn = (id: string, label: string, detail: string, more: Partial<Check> = {}): Check => ({ id, label, status: "warn", detail, ...more });
const error = (id: string, label: string, detail: string, more: Partial<Check> = {}): Check => ({ id, label, status: "error", detail, ...more });
const off = (id: string, label: string, detail: string, fix?: Check["fix"]): Check => ({ id, label, status: "off", detail, fix });

const FIX = {
  basics: { href: "/spaceship/vip/settings", label: "Settings" },
  requirements: { href: "/spaceship/vip/settings#requirements", label: "Join requirements" },
  discord: { href: "/spaceship/vip/settings#discord", label: "Discord settings" },
  channel: { href: "/spaceship/vip/settings#channel", label: "Channel settings" },
  brokers: { href: "/spaceship/integrations/brokers", label: "Brokers" },
  telegram: { href: "/spaceship/vip/settings", label: "Telegram bot" },
};

const settled = async <T>(fn: () => Promise<T>): Promise<{ value: T; error?: undefined } | { value?: undefined; error: Error & { status?: number; code?: number } }> => {
  try {
    return { value: await fn() };
  } catch (e) {
    return { error: e as Error };
  }
};
const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url);

/* ---------------------------------------------------------------- bot & data */

function botProcessCheck(hb: Heartbeat): Check {
  const label = "Community bot process";
  if (!hb.at) {
    return error("bot_process", label, "No heartbeat yet. The 5X Traders community bot (5x-traders-community-bot/) isn’t running.", {
      extra: "The bot writes settings key vip.bot_heartbeat every minute. See docs/BOT_REWRITE.md.",
      fix: FIX.telegram,
    });
  }
  if (!hb.online) return error("bot_process", label, `Offline. Last seen ${ago(hb.at)}${hb.bot.error ? ` (${hb.bot.error})` : ""}.`);
  if (hb.bot.state === "running") return ok("bot_process", label, `Running${hb.bot.username ? ` as @${hb.bot.username}` : ""} · last seen ${ago(hb.at)}`);
  if (hb.bot.state === "error") return error("bot_process", label, `The process is up but the Telegram bot stopped: ${hb.bot.error ?? "unknown error"}`);
  return warn("bot_process", label, `Telegram bot is ${hb.bot.state} · last seen ${ago(hb.at)}`);
}

async function coreChecks(c: VipConfig, hb: Heartbeat): Promise<Check[]> {
  const brokerSettings = await getSettings("broker.");
  const [db, tg, elefin, xm, activeRules] = await Promise.all([
    settled(() => scalar("SELECT 1")),
    c.bot.token ? settled(() => getMe(c.bot.token)) : null,
    c.brokers.elefin
      ? settled(async () => {
          if (!brokerSettings["broker.elefin.api_token"]) throw new Error("No API token saved yet.");
          if (!brokerSettings["broker.elefin.api_base"]) throw new Error("API base URL not set yet.");
          return (await testElefin(brokerSettings)).clients;
        })
      : null,
    c.brokers.xm
      ? settled(async () => {
          if (!brokerSettings["broker.xm.api_token"]) throw new Error("No API token saved yet.");
          return testXm(brokerSettings);
        })
      : null,
    scalar("SELECT COUNT(*) FROM eligibility_rules WHERE product = 'vip' AND broker = 'elefin' AND is_active = 1"),
  ]);

  const list: (Check | null)[] = [
    db.error ? error("db", "Database", db.error.message) : ok("db", "Database", `Connected to ${process.env.DB_NAME ?? "the database"}`),
    !tg
      ? error("telegram", "Community bot token", "Not set. The 5X Traders community bot verifies people on Telegram and approves Telegram group join requests.", { fix: FIX.telegram })
      : tg.error
        ? error("telegram", "Community bot token", `Token rejected: ${tg.error.message}`, { fix: FIX.telegram })
        : ok("telegram", "Community bot token", `@${tg.value.username}`, { link: { href: `https://t.me/${tg.value.username}`, label: "Open bot", external: true } }),
    c.bot.token && c.bot.token === c.telegram.videoBotToken
      ? error(
          "bot_tokens",
          "Two different bots",
          "The community bot and the video delivery bot use the same token. They must be two bots: the video bot runs on the website webhook, the community bot with long polling, and one bot can’t do both.",
          { fix: FIX.telegram },
        )
      : null,
    botProcessCheck(hb),
    !elefin && !xm ? error("brokers", "Brokers", "Both Elefin and XM are turned off, so nobody can verify.", { fix: { ...FIX.brokers, label: "Turn one on" } }) : null,
    elefin
      ? elefin.error
        ? error("elefin", "Elefin API", elefin.error.message, { fix: FIX.brokers })
        : ok("elefin", "Elefin API", `Token works · ${Number(elefin.value).toLocaleString("en-US")} clients under your partner link`)
      : off("elefin", "Elefin", "Turned off. Elefin clients can’t verify.", FIX.brokers),
    xm ? (xm.error ? error("xm", "XM API", xm.error.message, { fix: FIX.brokers }) : ok("xm", "XM API", "Token works")) : off("xm", "XM", "Turned off. XM clients can’t verify.", FIX.brokers),
    elefin && !brokerSettings["broker.elefin.signup_url"] ? warn("elefin_signup", "Elefin sign-up link", "Not set. People who aren’t affiliated won’t get a sign-up link.", { fix: FIX.brokers }) : null,
    xm && !brokerSettings["broker.xm.signup_url"] ? warn("xm_signup", "XM sign-up link", "Not set. XM users who aren’t under your link won’t get a sign-up link.", { fix: FIX.brokers }) : null,
    elefin
      ? activeRules > 0
        ? ok("rules", "Elefin join requirements", `${activeRules} active`)
        : warn("rules", "Elefin join requirements", "None active, so every affiliated Elefin client can join.", { fix: FIX.requirements })
      : null,
    !c.discord.enabled && !(c.channel.enabled && c.channel.channelId)
      ? error("destinations", "Where verified people can join", "Both the Discord server and the Telegram group are turned off, so verified people can’t join anything.", { fix: FIX.basics })
      : ok("destinations", "Where verified people can join", [c.discord.enabled && "Discord server", c.channel.enabled && c.channel.channelId && "Telegram group"].filter(Boolean).join(" and ")),
    c.vip.questionnaire
      ? c.telegram.gatewayToken
        ? ok("questionnaire", "Start questionnaire", "On. People confirm their phone with a Telegram Gateway code.")
        : error("questionnaire", "Start questionnaire", "On, but the Telegram Gateway token isn’t set, so people can’t confirm their phone.", { fix: FIX.telegram })
      : off("questionnaire", "Start questionnaire", "Turned off. People aren’t asked for their name and phone.", FIX.basics),
  ];
  return list.filter((x): x is Check => !!x);
}

/* ---------------------------------------------------------------- Discord */

type Guild = { id: string; name: string; owner_id: string; roles?: { id: string; name: string; position: number; permissions: string; managed?: boolean }[] };
type Member = { roles: string[]; user: { id: string } };

async function discordChecks(c: VipConfig, hb: Heartbeat): Promise<{ server: Check[]; login: Check[] }> {
  const d = c.discord;
  if (!d.botToken) {
    return { server: [error("discord_token", "Discord bot token", "Not set yet. Developer Portal → your app → Bot → Reset Token.", { fix: FIX.discord })], login: [] };
  }
  const app = await settled(() => getApplication(c));
  if (app.error) return { server: [error("discord_token", "Discord bot token", `Token rejected: ${app.error.message}`, { fix: FIX.discord })], login: [] };
  const application = app.value;
  const portal = `https://discord.com/developers/applications/${application.id}`;
  const server: Check[] = [ok("discord_token", "Discord bot token", `Application “${application.name}” (${application.id})`)];

  const intentOn = (application.flags & (INTENT_MEMBERS | INTENT_MEMBERS_LIMITED)) !== 0;
  server.push(
    intentOn
      ? ok("intent", "Server Members Intent", "Enabled")
      : error("intent", "Server Members Intent", "Disabled. The community bot needs it to list server members (REST member sync), so it can’t see who joins or leaves.", {
          action: "enable_intent",
          link: { href: `${portal}/bot`, label: "Bot settings", external: true },
        }),
  );

  // The community bot syncs server members over REST; its state comes from the heartbeat.
  const gw = hb.gateway;
  const label = "Member sync";
  server.push(
    !hb.online
      ? warn("gateway", label, hb.at ? `Unknown: the community bot was last seen ${ago(hb.at)}.` : "Unknown: no heartbeat from the community bot yet.")
      : gw.healthy
        ? ok("gateway", label, `${gatewayLabel(gw)}${gw.lastSyncAt ? ` · last sync ${ago(gw.lastSyncAt)}` : ""}`)
        : gw.state === "disabled"
          ? warn("gateway", label, "The community bot reports Discord as not configured. Check the Discord settings, then restart the bot if it doesn’t pick them up.", { fix: FIX.discord })
          : error("gateway", label, gw.error ?? `State: ${gw.state}`, { extra: "Usually the Server Members Intent is off or the bot isn’t in the server. Restart the community bot after fixing it." }),
  );

  if (!d.guildId) {
    server.push(error("guild", "Discord server", "Server ID not set. In Discord, right-click your server → Copy Server ID (needs Developer Mode).", { fix: FIX.discord }));
  } else {
    const guild = await settled(async () => (await discordFetch<Guild>(d.botToken, `/guilds/${d.guildId}`)).data);
    if (guild.error) {
      const st = (guild.error as unknown as DiscordError).status;
      server.push(
        error("guild", "Bot is in the server", st === 404 || st === 403 ? "The bot is not in this server yet (or the server ID is wrong)." : guild.error.message, {
          link: { href: botInviteUrl(application.id, c), label: "Add bot to server", external: true },
          fix: FIX.discord,
        }),
      );
    } else {
      server.push(ok("guild", "Bot is in the server", `“${guild.value.name}”`));
      const member = await settled(async () => (await discordFetch<Member>(d.botToken, `/guilds/${d.guildId}/members/${application.bot?.id ?? application.id}`)).data);
      const roles = guild.value.roles ?? [];
      if (!member.error) {
        const byId = new Map(roles.map((r) => [r.id, r]));
        const everyone = byId.get(d.guildId);
        const botRoles = member.value.roles.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
        let perms = BigInt(everyone?.permissions ?? 0);
        for (const r of botRoles) perms |= BigInt(r.permissions);
        const zero = BigInt(0);
        const isAdmin = guild.value.owner_id === member.value.user.id || (perms & PERM.ADMINISTRATOR) !== zero;
        const need = requiredPermissions(c);
        const missing = Object.entries(PERM)
          .filter(([, bit]) => (need & bit) !== zero && (perms & bit) === zero)
          .map(([name]) => name.toLowerCase().replace(/_/g, " "));
        server.push(
          isAdmin || !missing.length
            ? ok("permissions", "Bot permissions", isAdmin ? "Administrator" : "All required permissions granted")
            : error("permissions", "Bot permissions", `Missing: ${missing.join(", ")}`, { link: { href: botInviteUrl(application.id, c), label: "Grant permissions", external: true } }),
        );
        const botTop = Math.max(0, ...botRoles.map((r) => r.position));
        const highestMember = Math.max(0, ...roles.filter((r) => r.id !== d.guildId && !r.managed).map((r) => r.position));
        if (d.memberRoleId) {
          const role = byId.get(d.memberRoleId);
          server.push(
            !role
              ? error("member_role", "Member role", `Role ${d.memberRoleId} doesn’t exist in this server`, { fix: FIX.discord })
              : role.position < botTop
                ? ok("member_role", "Member role", `“${role.name}” will be given to new members`)
                : error("member_role", "Member role", `Drag the bot’s role above “${role.name}” in Server Settings → Roles`),
          );
        }
        server.push(
          botTop >= highestMember
            ? ok("hierarchy", "Bot role position", "The bot’s role is above all member roles, so it can kick and ban anyone")
            : warn("hierarchy", "Bot role position", "Some roles are above the bot’s role. The bot can’t kick or ban members who have them. Drag the bot’s role up in Server Settings → Roles."),
        );
      } else {
        server.push(warn("permissions", "Bot permissions", `Couldn’t read the bot’s roles: ${member.error.message}`));
      }
    }
  }

  // Login with Discord (OAuth2), handled by the website at <site origin>/api/community/discord/callback.
  const login: Check[] = [];
  const url = configuredOrigin(c);
  const siteFix = { href: "/spaceship/integrations/keys", label: "Website address" };
  if (!url) {
    login.push(
      warn("public_url", "Website address", "site.public_url isn’t set, so the Discord redirect uses whatever address people open the website on. Set it so the redirect URL always matches the one registered on Discord.", { fix: siteFix }),
    );
  } else if (isLocalUrl(url)) {
    login.push(warn("public_url", "Website address", `${url} only works on this computer. Set the public HTTPS address of the website so people can log in with Discord from their phones.`, { fix: siteFix }));
  } else {
    login.push(
      url.startsWith("https://")
        ? ok("public_url", "Website address", c.site.publicUrl ? url : `${url} (from the old discord.public_url; set site.public_url instead)`)
        : warn("public_url", "Website address", `${url} isn’t HTTPS. Discord and browsers expect HTTPS for logins.`, { fix: siteFix }),
    );
  }
  if (c.site.publicUrl && c.discord.publicUrl && c.discord.publicUrl !== c.site.publicUrl) {
    login.push(
      warn("legacy_public_url", "Old bot server address", `discord.public_url is still ${c.discord.publicUrl} (the old bot server). It’s ignored now: Discord comes back to the website. Clear it in Discord settings.`, { fix: FIX.discord }),
    );
  }

  if (d.clientId && d.clientId !== application.id) {
    login.push(error("client_id", "Client ID", `The saved Client ID (${d.clientId}) doesn’t match this bot’s application (${application.id}). Clear it; it’s detected automatically.`, { fix: FIX.discord }));
  }
  if (!d.clientSecret) {
    login.push(error("client_secret", "Client secret", "Not set yet. Developer Portal → OAuth2 → Client Secret (Reset Secret).", { link: { href: `${portal}/oauth2`, label: "OAuth2 settings", external: true }, fix: FIX.discord }));
  } else {
    const r = await checkClientSecret(application.id, d.clientSecret);
    login.push(
      r === "valid"
        ? ok("client_secret", "Client secret", "Valid")
        : r === "rejected"
          ? error("client_secret", "Client secret", "Discord says this secret is wrong. Reset it in OAuth2 settings and save the new one.", {
              link: { href: `${portal}/oauth2`, label: "OAuth2 settings", external: true },
              fix: FIX.discord,
            })
          : warn("client_secret", "Client secret", `Couldn’t check it right now (${r}). This is usually temporary; refresh in a minute.`),
    );
  }
  const redirect = discordRedirectUri(c);
  if (!redirect) {
    login.push(warn("redirect", "Redirect URL", "Set the website address first; the redirect URL is <website>/api/community/discord/callback.", { fix: siteFix }));
  } else {
    const registered = (application.redirect_uris ?? []).includes(redirect);
    login.push(
      registered
        ? ok("redirect", "Redirect URL", redirect, { copy: redirect })
        : error("redirect", "Redirect URL", "Not registered on Discord yet. Copy it, open OAuth2 settings, click “Add Redirect”, paste and save.", {
            copy: redirect,
            link: { href: `${portal}/oauth2`, label: "OAuth2 settings", external: true },
            extra: application.redirect_uris?.length ? `Currently registered: ${application.redirect_uris.join(", ")}` : undefined,
          }),
    );
  }
  return { server, login };
}

/* ---------------------------------------------------------------- Telegram channel */

async function channelChecks(c: VipConfig, hb: Heartbeat): Promise<Check[]> {
  if (!c.channel.enabled) return [off("channel", "Telegram group", "Turned off. Verified people won’t get a Telegram group link.", FIX.channel)];
  const groupUrl = addToGroupUrl(c.bot.username);
  const addLink = groupUrl ? { href: groupUrl, label: "Add community bot to group", external: true } : undefined;
  if (!c.bot.token) return [error("channel", "Group", "The community bot token isn’t set. The community bot must be an admin of the group.", { fix: FIX.telegram })];
  if (!c.channel.channelId) return [error("channel", "Group", "No group picked yet. Add the community bot to your group as an admin, then pick it in Settings.", { fix: FIX.channel, link: addLink })];

  const info = await settled(() => inspectChannel(c));
  if (info.error) {
    return [error("channel", "Group", `The community bot can’t open this group (${info.error.message}). Make sure it’s still an admin there, or pick the group again.`, { fix: FIX.channel, link: addLink })];
  }
  const { chat, member } = info.value;
  const channelUrl = addToChannelUrl(c.bot.username);
  const adminLink = chat.type === "channel" && channelUrl ? { href: channelUrl, label: "Add community bot to channel", external: true } : addLink;
  const creator = member.status === "creator";
  const isAdmin = member.status === "administrator" || creator;
  const checks: Check[] = [
    ok("channel", "Group", `“${chat.title ?? chat.id}” (${chat.type})`),
    chat.username
      ? error("channel_private", "Private", `It’s public (@${chat.username}), so anyone can join without verifying. Make it private in the group settings.`)
      : ok("channel_private", "Private", "Only people with a link can join, and the community bot approves each request"),
    isAdmin
      ? ok("channel_admin", "Community bot is an admin", "Yes")
      : error("channel_admin", "Community bot is an admin", `@${c.bot.username || "the community bot"} isn’t an admin in this group.`, { link: adminLink }),
  ];
  if (isAdmin) {
    checks.push(
      creator || member.can_invite_users
        ? ok("channel_invite", "Permission: invite users", "Personal join links can be created")
        : error("channel_invite", "Permission: invite users", "Missing “Invite users via link”. Without it the website and the bot can’t create join links.", { link: adminLink }),
      creator || member.can_restrict_members
        ? ok("channel_ban", "Permission: remove members", "Kick and ban from Spaceship will work")
        : warn("channel_ban", "Permission: remove members", "Missing “Ban users”. Joining works, but kicking and banning from Spaceship won’t.", { link: adminLink }),
    );
  }
  checks.push(
    hb.online && hb.bot.state === "running"
      ? ok("channel_requests", "Join requests", "The community bot is running and approves verified people instantly")
      : error("channel_requests", "Join requests", "The community bot isn’t running, so join requests wait unanswered."),
  );
  return checks;
}

/* ---------------------------------------------------------------- all */

export async function getSetupStatus() {
  const [c, hb] = await Promise.all([getVipConfig(), getHeartbeat()]);
  const [core, discord, channel] = await Promise.all([coreChecks(c, hb), c.discord.enabled ? discordChecks(c, hb) : null, channelChecks(c, hb)]);
  const groups: CheckGroup[] = [
    { id: "core", title: "Community bot & data", checks: core },
    discord
      ? { id: "discord", title: "Discord server", checks: discord.server }
      : { id: "discord", title: "Discord server", checks: [off("discord", "Discord server", "Turned off. Verified people won’t get a Discord button.", FIX.discord)] },
    ...(discord && discord.login.length ? [{ id: "oauth", title: "Discord login", checks: discord.login }] : []),
    { id: "channel", title: "Telegram group", checks: channel },
  ];
  const all = groups.flatMap((g) => g.checks);
  const count = (s: CheckStatus) => all.filter((x) => x.status === s).length;
  return { checkedAt: new Date().toISOString(), heartbeat: hb, summary: { ok: count("ok"), warn: count("warn"), error: count("error") }, groups };
}
