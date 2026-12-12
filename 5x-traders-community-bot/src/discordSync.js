import { exec, rows, sqlDate } from './db.js';
import { logActivity, recordIncident } from './log.js';
import { markDiscordMemberLeft } from './people.js';
import { getConfig } from './settings.js';
import { runtime, setGatewayState } from './heartbeat.js';

/*
 * Discord membership sync over REST (no discord.js, no gateway connection).
 * Every 10 minutes, when a Discord bot token and server ID are set:
 *   GET /guilds/{id}/members?limit=1000&after=…   (needs "Server Members Intent" on the Discord bot)
 *   - people in the server who aren't in discord_members (or aren't 'member') → 'member'
 *   - discord_members rows with status 'member' who aren't in the server any more → 'left' (+ activity vip.left)
 * Joining the server itself ("Login with Discord" + add to the server) is done by the WEBSITE.
 */

const API = 'https://discord.com/api/v10';
const EVERY_MS = 10 * 60_000;
const FIRST_RUN_MS = 20_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let timer = null;
let firstTimer = null;
let running = false;

async function discordGet(token, path) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(`${API}${path}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new Error(`Could not reach Discord: ${e?.message ?? e}`);
    }
    const data = await res.json().catch(() => null);
    if (res.status === 429 && attempt < 5) {
      await sleep(Math.ceil(Number(data?.retry_after ?? res.headers.get('retry-after') ?? 1) * 1000) + 250);
      continue;
    }
    if (!res.ok) {
      const hint = res.status === 403 ? ' (turn on "Server Members Intent" for the Discord bot and make sure it is in the server)' : res.status === 401 ? ' (invalid Discord bot token)' : '';
      const err = new Error(`Discord GET ${path.split('?')[0]} failed (HTTP ${res.status}): ${data?.message ?? 'unknown error'}${hint}`);
      err.api = { api: 'discord', request: `GET ${API}${path}`, status: res.status, response: data };
      throw err;
    }
    return data;
  }
}

/** Every member of the server, 1000 per page. */
async function listGuildMembers(token, guildId) {
  const all = [];
  let after = '0';
  for (;;) {
    const page = await discordGet(token, `/guilds/${encodeURIComponent(guildId)}/members?limit=1000&after=${after}`);
    if (!Array.isArray(page)) throw new Error('Discord returned an unexpected member list');
    all.push(...page);
    if (page.length < 1000) break;
    after = page.at(-1).user.id;
  }
  return all;
}

export async function syncDiscordMembers() {
  if (running) return;
  running = true;
  try {
    const cfg = await getConfig({ fresh: true });
    const { botToken, guildId } = cfg.discord;
    if (!botToken || !guildId) {
      if (runtime.gateway.state !== 'disabled') await setGatewayState({ state: 'disabled', error: null });
      return;
    }

    const members = (await listGuildMembers(botToken, guildId)).filter((m) => m.user && !m.user.bot);
    const known = new Map((await rows('SELECT discord_user_id, person_id, telegram_id, status, username, display_name FROM discord_members')).map((r) => [String(r.discord_user_id), r]));
    const present = new Set();
    let added = 0;
    for (const m of members) {
      const id = String(m.user.id);
      present.add(id);
      const username = m.user.username ?? null;
      const displayName = m.nick ?? m.user.global_name ?? m.user.username ?? null;
      const row = known.get(id);
      if (row && row.status === 'member' && row.username === username && row.display_name === displayName) continue;
      await exec(
        `INSERT INTO discord_members (discord_user_id, username, display_name, status, joined_at)
         VALUES (?, ?, ?, 'member', ?)
         ON DUPLICATE KEY UPDATE username = VALUES(username), display_name = VALUES(display_name),
           joined_at = IF(status = 'member', COALESCE(joined_at, VALUES(joined_at)), VALUES(joined_at)),
           status = 'member', left_at = NULL`,
        [id, username, displayName, sqlDate(m.joined_at) ?? sqlDate(new Date())],
      );
      if (!row || row.status !== 'member') added++;
    }

    const active = [...known.values()].filter((r) => r.status === 'member');
    let left = 0;
    // Safety net: an empty list while many people are recorded as members is more likely a Discord problem.
    if (present.size === 0 && active.length > 5) throw new Error('Discord returned an empty member list; nothing was marked as left');
    for (const r of active) {
      if (present.has(String(r.discord_user_id))) continue;
      if (await markDiscordMemberLeft(r.discord_user_id)) {
        left++;
        if (r.person_id) {
          await logActivity({
            action: 'vip.left',
            actorType: 'system',
            personId: r.person_id,
            telegramId: r.telegram_id,
            target: `discord:${r.discord_user_id}`,
            summary: 'Left the Discord server',
            details: { place: 'discord' },
          });
        }
      }
    }

    if (added || left) console.log(`[discord-sync] ${members.length} members: ${added} joined, ${left} left`);
    await setGatewayState({ state: 'rest', error: null, lastSyncAt: new Date().toISOString(), members: members.length });
  } catch (err) {
    console.error('[discord-sync]', err.message);
    await recordIncident({ type: 'discord_connection_error', reason: `Discord member sync failed: ${err.message}`.slice(0, 255), error: err });
    await setGatewayState({ state: 'error', error: err.message.slice(0, 500) });
  } finally {
    running = false;
  }
}

export function startDiscordSync() {
  firstTimer ??= setTimeout(syncDiscordMembers, FIRST_RUN_MS);
  timer ??= setInterval(syncDiscordMembers, EVERY_MS);
}

export function stopDiscordSync() {
  if (firstTimer) clearTimeout(firstTimer);
  if (timer) clearInterval(timer);
  firstTimer = timer = null;
}
