import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './env.js';
import { setSetting } from './settings.js';

/*
 * /spaceship can't see this process, so every 60 seconds (and on every state change and on shutdown) the bot
 * writes settings `vip.bot_heartbeat` (read by website/lib/vip/heartbeat.ts; offline when older than 3 minutes):
 *   {"at":"…","startedAt":"…","version":"1.0.0",
 *    "bot":{"state":"starting|running|error|stopped","username":"…","error":null},
 *    "gateway":{"state":"rest|disabled|error","tag":null,"error":null,"lastSyncAt":"…","members":123}}
 * There is no Discord gateway connection any more: Discord membership is synced over REST (discordSync.js),
 * so gateway.state is 'rest' (configured), 'disabled' (not configured) or 'error' (last sync failed).
 */

const HEARTBEAT_KEY = 'vip.bot_heartbeat';
const EVERY_MS = 60_000;

let version = '1.0.0';
try {
  version = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version ?? version;
} catch {
  // keep the default
}

export const runtime = {
  startedAt: new Date().toISOString(),
  bot: { state: 'starting', username: null, error: null },
  gateway: { state: 'disabled', tag: null, error: null, lastSyncAt: null, members: null },
};

let timer = null;
let writing = Promise.resolve();

/** Writes the heartbeat now (serialized; never throws). */
export function writeHeartbeat() {
  writing = writing.then(async () => {
    try {
      await setSetting(
        HEARTBEAT_KEY,
        JSON.stringify({ at: new Date().toISOString(), startedAt: runtime.startedAt, version, bot: runtime.bot, gateway: runtime.gateway }),
      );
    } catch (err) {
      console.error('[heartbeat] could not write:', err.message);
    }
  });
  return writing;
}

/** Updates part of the runtime state and writes the heartbeat right away. */
export function setBotState(patch) {
  Object.assign(runtime.bot, patch);
  return writeHeartbeat();
}

export function setGatewayState(patch) {
  Object.assign(runtime.gateway, patch);
  return writeHeartbeat();
}

export function startHeartbeat() {
  writeHeartbeat();
  timer ??= setInterval(writeHeartbeat, EVERY_MS);
}

export async function stopHeartbeat() {
  if (timer) clearInterval(timer);
  timer = null;
  runtime.bot.state = 'stopped';
  await writeHeartbeat();
}
