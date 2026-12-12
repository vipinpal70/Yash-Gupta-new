import "server-only";
import { tg } from "../telegram";
import type { VipConfig } from "./config";

/*
 * The private Telegram group/channel of the 5X Traders community, through the Bot API with the COMMUNITY
 * bot (community.bot_token), which must be an admin there. The community bot process approves join requests
 * and tracks joins/leaves; the website creates personal invite links, and /spaceship kicks, bans, lifts bans
 * and inspects the bot's rights for the Setup page.
 */

// Telegram user IDs fit in 52 bits, so Number() is exact; we keep them as strings everywhere else.
const uid = (telegramId: string) => Number(telegramId);

/** Kick = ban + immediate unban: removed now, can rejoin after verifying again. Needs "Ban users". */
export async function kickFromChannel(c: VipConfig, telegramId: string) {
  await tg(c.bot.token, "banChatMember", { chat_id: c.channel.channelId, user_id: uid(telegramId) });
  await tg(c.bot.token, "unbanChatMember", { chat_id: c.channel.channelId, user_id: uid(telegramId), only_if_banned: true });
}

/** Removed until "Allow rejoin". Works even if they never joined, so a later join request is declined. */
export async function banFromChannel(c: VipConfig, telegramId: string) {
  await tg(c.bot.token, "banChatMember", { chat_id: c.channel.channelId, user_id: uid(telegramId) });
}

export async function unbanFromChannel(c: VipConfig, telegramId: string) {
  await tg(c.bot.token, "unbanChatMember", { chat_id: c.channel.channelId, user_id: uid(telegramId), only_if_banned: true });
}

/** Telegram link that opens "add bot as admin to a channel" with the rights we need pre-ticked. */
export const addToChannelUrl = (botUsername: string) => (botUsername ? `https://t.me/${botUsername}?startchannel&admin=invite_users+restrict_members` : null);
/** Same for a group / supergroup. */
export const addToGroupUrl = (botUsername: string) => (botUsername ? `https://t.me/${botUsername}?startgroup&admin=invite_users+restrict_members` : null);

export type ChatInfo = { id: number; title?: string; type: string; username?: string };
export type ChatMemberInfo = { status: string; can_invite_users?: boolean; can_restrict_members?: boolean };

/** The channel and the bot's membership in it (for the Setup page). */
export async function inspectChannel(c: VipConfig) {
  const me = await tg<{ id: number; username: string }>(c.bot.token, "getMe");
  const chat = await tg<ChatInfo>(c.bot.token, "getChat", { chat_id: c.channel.channelId });
  const member = await tg<ChatMemberInfo>(c.bot.token, "getChatMember", { chat_id: c.channel.channelId, user_id: me.id });
  return { me, chat, member };
}
