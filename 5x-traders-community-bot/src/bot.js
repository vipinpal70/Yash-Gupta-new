import { Bot } from 'grammy';
import { reportError } from './handlers/common.js';
import { COMMANDS, registerHandlers } from './handlers/index.js';

/** Updates the bot asks Telegram for (chat_member is not sent unless asked for explicitly). */
export const ALLOWED_UPDATES = ['message', 'callback_query', 'chat_join_request', 'chat_member', 'my_chat_member'];

/** A configured grammY bot (not started). bot.init() fetches getMe. */
export function createBot(token) {
  const bot = new Bot(token);
  registerHandlers(bot);
  // Errors are caught per update: one failing update never stops the bot.
  bot.catch((err) => reportError(err, err.ctx));
  return bot;
}

export async function setCommands(bot) {
  await bot.api.setMyCommands(COMMANDS);
}
