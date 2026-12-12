import { randomBytes } from 'node:crypto';
import { InlineKeyboard } from 'grammy';
import { fromSqlDate, sqlDate } from '../db.js';
import { recordIncident } from '../log.js';
import * as msg from '../messages.js';
import { createDiscordState, getAccess, getChannelMember, getDiscordMember, getSession, isPersonBanned, isVipActive, updateSession } from '../people.js';
import { channelReady, discordReady, getConfig } from '../settings.js';
import { addWebsiteButton, createScreen } from './common.js';

/* ------------------------------------------------------------------ Telegram group */

const chatCache = new Map();

/** A link that opens the group for someone who is already a member. */
async function channelOpenUrl(api, channelId) {
  let hit = chatCache.get(channelId);
  if (!hit || Date.now() - hit.at > 10 * 60_000) {
    const chat = await api.getChat(channelId).catch(() => null);
    hit = { at: Date.now(), username: chat?.username ?? null };
    chatCache.set(channelId, hit);
  }
  if (hit.username) return `https://t.me/${hit.username}`;
  return `https://t.me/c/${String(channelId).replace(/^-100/, '')}/999999999`;
}

/**
 * Personal join-request link (creates_join_request, named "p<personId>"), reused until it nearly expires.
 * The bot approves the request only for people with VIP access, so a forwarded link is useless to anyone else.
 */
async function channelInviteLink(api, person, cfg) {
  const session = await getSession(person.telegram_id);
  const expires = fromSqlDate(session?.channel_invite_expires_at);
  if (session?.channel_invite_link && Number.isFinite(expires) && expires - Date.now() > 60_000) return session.channel_invite_link;
  const expire = new Date(Date.now() + cfg.linkTtlMinutes * 60_000);
  const link = await api.createChatInviteLink(cfg.channel.channelId, {
    name: `p${person.id}`.slice(0, 32),
    expire_date: Math.floor(expire.getTime() / 1000),
    creates_join_request: true,
  });
  await updateSession(person.telegram_id, { channel_invite_link: link.invite_link, channel_invite_expires_at: sqlDate(expire) });
  return link.invite_link;
}

/* ------------------------------------------------------------------ join links */

/**
 * Sends the join links of every place that's turned on (Discord server, Telegram group), or "already in"
 * for each, in one message. Only for people with active VIP access who aren't banned.
 */
export async function deliverJoinLinks(ctx, screen = createScreen(ctx), header = '') {
  const withHeader = (text) => (header ? `${header}\n\n${text}` : text);
  const cfg = await getConfig();
  const person = ctx.person;

  if (await isPersonBanned(person, cfg.channel.channelId)) return screen.show(msg.banned, { keyboard: addWebsiteButton(new InlineKeyboard(), cfg) });
  const access = await getAccess(person.id, 'vip');
  if (!isVipActive(access)) {
    return screen.show(withHeader(msg.notEligibleYet), { keyboard: addWebsiteButton(new InlineKeyboard().text('📋 My status', 'status'), cfg) });
  }

  const keyboard = new InlineKeyboard();
  let discord = null;
  let channel = null;

  if (discordReady(cfg)) {
    const member = person.discord_user_id ? await getDiscordMember(person.discord_user_id) : null;
    if (member?.status === 'member') {
      discord = 'member';
      keyboard.url('💬 Open Discord', `https://discord.com/channels/${cfg.discord.guildId}`).row();
    } else if (!cfg.siteUrl) {
      discord = 'unavailable';
      await recordIncident({
        type: 'discord_unavailable',
        reason: cfg.siteUrlRaw ? 'site.public_url is not a public https address, so the Discord join button can’t be sent' : 'site.public_url is not set, so the Discord join button can’t be sent',
      });
    } else {
      try {
        const state = await createDiscordState({
          state: randomBytes(24).toString('base64url'),
          personId: person.id,
          telegramId: person.telegram_id,
          ttlMinutes: cfg.linkTtlMinutes,
        });
        keyboard.url('🚀 Join the Discord server', `${cfg.siteUrl}/api/community/discord/start?state=${encodeURIComponent(state)}`).row();
        discord = 'link';
      } catch (err) {
        console.error('[discord]', err.message);
        await recordIncident({ type: 'discord_unavailable', reason: err.message, personId: person.id, telegramId: person.telegram_id, error: err });
        discord = 'unavailable';
      }
    }
  }

  if (channelReady(cfg)) {
    const member = await getChannelMember(person.telegram_id, cfg.channel.channelId);
    if (member?.status === 'member') {
      channel = 'member';
      keyboard.url('📢 Open the Telegram group', await channelOpenUrl(ctx.api, cfg.channel.channelId)).row();
    } else {
      try {
        keyboard.url('📢 Join the Telegram group', await channelInviteLink(ctx.api, person, cfg)).row();
        channel = 'link';
      } catch (err) {
        console.error('[telegram-group]', err.description ?? err.message);
        await recordIncident({ type: 'channel_unavailable', reason: err.description ?? err.message, personId: person.id, telegramId: person.telegram_id, details: { channel_id: cfg.channel.channelId }, error: err });
        channel = 'unavailable';
      }
    }
  }

  if (!discord && !channel) return screen.show(withHeader(msg.joiningClosed), { keyboard: addWebsiteButton(new InlineKeyboard(), cfg) });
  if (discord === 'unavailable' || channel === 'unavailable') keyboard.text('🔄 Try again', 'join').row();
  keyboard.text('📋 My status', 'status');
  addWebsiteButton(keyboard, cfg);
  await screen.show(withHeader(msg.joinLinks({ discord, channel, minutes: cfg.linkTtlMinutes })), { keyboard });
}
