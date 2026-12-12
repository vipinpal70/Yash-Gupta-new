import { logActivity, logUser, recordIncident } from '../log.js';
import * as msg from '../messages.js';
import {
  getAccess, getPersonByTelegram, getSession, isPersonBanned, isVipActive, markChannelMemberBanned, markChannelMemberLeft,
  recordChannelJoin, updateSession, upsertBotChat, upsertPersonByTelegram,
} from '../people.js';
import { channelReady, getConfig } from '../settings.js';
import { HTML } from './common.js';

/*
 * The private Telegram group/channel of the 5X Traders community (settings telegram.channel_id).
 * The bot must be an admin with "Invite users via link" and "Ban users", and join requests must be on.
 *
 * - chat_join_request: approved only for people with active, eligible VIP access who aren't banned or blocked,
 *   whatever invite link they used (the bot's personal links or links created by the website).
 * - chat_member: keeps channel_members in sync (member / left / banned).
 * - my_chat_member: remembers chats the bot was added to (bot_chats), so admins can pick the group in Spaceship.
 */

const isOurChat = (cfg, chatId) => channelReady(cfg) && String(chatId) === String(cfg.channel.channelId);

export async function onJoinRequest(ctx) {
  const req = ctx.chatJoinRequest;
  const cfg = await getConfig();
  if (!isOurChat(cfg, req.chat.id)) return;
  const channelId = String(req.chat.id);

  const person = await upsertPersonByTelegram(req.from);
  const access = await getAccess(person.id, 'vip');
  const banned = await isPersonBanned(person, channelId);
  // Telegram lets the bot message the requester for a few minutes, even if they never started the bot.
  const dm = (text) => ctx.api.sendMessage(req.user_chat_id, text, HTML).catch(() => {});
  const label = req.from.username ? `@${req.from.username}` : req.from.id;

  if (isVipActive(access) && !banned) {
    try {
      await ctx.api.approveChatJoinRequest(req.chat.id, req.from.id);
    } catch (err) {
      const reason = err.description ?? err.message;
      // Already a member / request already handled: nothing to do.
      if (/USER_ALREADY_PARTICIPANT|HIDE_REQUESTER_MISSING/i.test(reason)) return;
      console.error('[telegram-group] approve failed:', reason);
      await recordIncident({ type: 'channel_approve_failed', reason, personId: person.id, telegramId: req.from.id, details: { chat_id: req.chat.id }, error: err });
      return;
    }
    await recordChannelJoin({ telegramId: req.from.id, channelId, personId: person.id, brokerAccountId: access.broker_account_id });
    // Their personal link has done its job.
    const session = await getSession(req.from.id);
    if (session?.channel_invite_link) {
      await ctx.api.revokeChatInviteLink(req.chat.id, session.channel_invite_link).catch(() => {});
      await updateSession(req.from.id, { channel_invite_link: null, channel_invite_expires_at: null });
    }
    await logUser(person, 'vip.channel_joined', 'Joined the Telegram group', {
      target: `channel:${channelId}`,
      details: { invite_link: req.invite_link?.name ?? null },
    });
    console.log(`[telegram-group] approved ${label}`);
    await dm(msg.channelJoined);
  } else {
    await ctx.api.declineChatJoinRequest(req.chat.id, req.from.id).catch(() => {});
    const why = banned ? 'banned' : 'not_verified';
    await recordIncident({
      type: 'channel_join_declined',
      reason: banned ? 'Banned or blocked person asked to join the group' : 'Person without 5X Traders community access asked to join the group',
      personId: person.id,
      telegramId: req.from.id,
      details: { invite_link: req.invite_link?.name ?? null, access_status: access?.status ?? null },
    });
    await logUser(person, 'vip.channel_declined', 'Join request to the Telegram group declined', { target: `channel:${channelId}`, details: { reason: why } });
    console.log(`[telegram-group] declined ${label} (${why})`);
    await dm(banned ? msg.banned : msg.channelJoinDeclined(cfg.botUsername || ctx.me?.username));
  }
}

export async function onChatMember(ctx) {
  const update = ctx.chatMember;
  const cfg = await getConfig();
  if (!isOurChat(cfg, update.chat.id)) return;
  const channelId = String(update.chat.id);
  const user = update.new_chat_member.user;
  if (user.is_bot) return;
  const status = update.new_chat_member.status;
  const inChat = ['member', 'administrator', 'creator'].includes(status) || (status === 'restricted' && update.new_chat_member.is_member);

  if (inChat) {
    const person = await upsertPersonByTelegram(user);
    const access = await getAccess(person.id, 'vip');
    const linked = isVipActive(access);
    await recordChannelJoin({
      telegramId: user.id,
      channelId,
      personId: linked ? person.id : null,
      brokerAccountId: linked ? access.broker_account_id : null,
    });
  } else if (status === 'left' || (status === 'restricted' && !update.new_chat_member.is_member)) {
    if (await markChannelMemberLeft(user.id, channelId)) {
      const person = await getPersonByTelegram(user.id);
      if (person) {
        await logActivity({
          action: 'vip.left',
          actorType: 'system',
          personId: person.id,
          telegramId: user.id,
          target: `channel:${channelId}`,
          summary: 'Left the Telegram group',
          details: { place: 'channel' },
        });
      }
    }
  } else if (status === 'kicked') {
    // A ban made in Telegram itself. Kicks/bans from /spaceship set their own status first.
    if (await markChannelMemberBanned(user.id, channelId)) {
      const person = await getPersonByTelegram(user.id);
      await logActivity({
        action: 'vip.banned_externally',
        actorType: 'system',
        personId: person?.id ?? null,
        telegramId: user.id,
        target: `channel:${channelId}`,
        summary: 'Banned from the Telegram group in Telegram',
        details: { place: 'channel', by: update.from?.id ?? null },
      });
    }
  }
}

export async function onMyChatMember(ctx) {
  const { chat, new_chat_member: me } = ctx.myChatMember;
  if (chat.type === 'private') return;
  await upsertBotChat({ chatId: chat.id, title: chat.title, type: chat.type, username: chat.username, botStatus: me.status });
  console.log(`[bot-chats] ${chat.title ?? chat.id}: ${me.status}`);
}
