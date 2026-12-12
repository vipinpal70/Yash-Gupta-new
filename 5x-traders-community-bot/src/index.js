import { ENV_FILE, env } from './env.js';
import { ALLOWED_UPDATES, createBot, setCommands } from './bot.js';
import { closeDb, migrateDb } from './db.js';
import { startDiscordSync, stopDiscordSync } from './discordSync.js';
import { setBotState, startHeartbeat, stopHeartbeat } from './heartbeat.js';
import { recordIncident } from './log.js';
import { getConfig, setSetting } from './settings.js';

/*
 * 5X Traders community bot: one process, long polling.
 *   npm start              run the bot
 *   node src/index.js --dry       load every module and exit (no database, no Telegram)
 *   node src/index.js --migrate   apply website/lib/schema.mjs to the database and exit
 */

const args = new Set(process.argv.slice(2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (args.has('--dry')) {
  // Every module is imported above; building the bot registers every handler without calling Telegram.
  createBot('0:dry-run');
  console.log(`[dry] modules loaded, handlers registered. Env file: ${ENV_FILE ?? 'none'}; DB ${env.db.host ? `${env.db.user}@${env.db.host}:${env.db.port}/${env.db.database}` : 'not configured'}.`);
  process.exit(0);
}

if (args.has('--migrate')) {
  try {
    const changes = await migrateDb();
    console.log(changes.length ? `[db] ${changes.length} change(s):\n  ${changes.join('\n  ')}` : '[db] schema is up to date');
  } catch (err) {
    console.error('[db] migrate failed:', err.code ?? '', err.message);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
  process.exit();
}

/* ------------------------------------------------------------------ bot lifecycle */

const RETRY_MS = 30_000;
let bot = null;
let runningToken = null;
let stopping = false;
let retryTimer = null;
let watchTimer = null;
let lastProblem = null;

function scheduleRetry() {
  if (stopping) return;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(startBot, RETRY_MS);
}

/** Logs a start problem once (not every 30 s) and puts it in the heartbeat. */
async function startProblem(error, { incident = false } = {}) {
  if (lastProblem !== error) {
    console.error(`[bot] ${error}`);
    if (incident) await recordIncident({ type: 'bot_error', reason: error.slice(0, 255) });
  }
  lastProblem = error;
  await setBotState({ state: 'error', username: null, error });
  scheduleRetry();
}

async function startBot() {
  if (stopping || bot) return;
  let cfg;
  try {
    cfg = await getConfig({ fresh: true });
  } catch (err) {
    return startProblem(`Could not read settings: ${err.message}`);
  }
  const token = cfg.botToken;
  if (!token) return startProblem('Community bot token not set (Spaceship → Settings → Telegram bots, setting community.bot_token)');

  const b = createBot(token);
  try {
    await b.init();
  } catch (err) {
    const reason = err.error_code === 401 || err.error_code === 404 ? 'Telegram rejected the community bot token' : `Could not reach Telegram: ${err.description ?? err.message}`;
    return startProblem(reason, { incident: err.error_code === 401 || err.error_code === 404 });
  }

  bot = b;
  runningToken = token;
  lastProblem = null;
  const username = b.botInfo.username;
  if (cfg.botUsername !== username) await setSetting('community.bot_username', username).catch((e) => console.error('[bot] could not save username:', e.message));
  await setCommands(b).catch((e) => console.warn('[bot] setMyCommands failed:', e.description ?? e.message));

  b.start({
    allowed_updates: ALLOWED_UPDATES,
    onStart: (me) => {
      console.log(`[bot] @${me.username} is running (long polling)`);
      setBotState({ state: 'running', username: me.username, error: null });
    },
  }).catch(async (err) => {
    // Polling stopped by an error (e.g. 409: another process uses the same token).
    const reason = err.error_code === 409 ? 'Another process is already running this bot (Telegram 409 conflict)' : `Polling stopped: ${err.description ?? err.message}`;
    if (bot === b) {
      bot = null;
      runningToken = null;
    }
    await startProblem(reason, { incident: true });
  });
}

/** Restarts the bot when the token in settings changes (or appears / disappears). */
async function watchToken() {
  if (stopping || !bot) return;
  const cfg = await getConfig({ fresh: true }).catch(() => null);
  if (!cfg || cfg.botToken === runningToken) return;
  console.log('[bot] token changed in settings: restarting');
  const old = bot;
  bot = null;
  runningToken = null;
  await old.stop().catch(() => {});
  startBot();
}

/* ------------------------------------------------------------------ main */

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[bot] ${signal}: shutting down`);
  setTimeout(() => process.exit(1), 10_000).unref();
  clearTimeout(retryTimer);
  clearInterval(watchTimer);
  stopDiscordSync();
  await bot?.stop().catch(() => {});
  await stopHeartbeat();
  await closeDb();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => console.error('[bot] unhandled rejection:', err));

console.log(`[bot] 5X Traders community bot starting (env: ${ENV_FILE ?? 'process environment'})`);
if (!env.db.host || !env.db.database) {
  console.error('[db] DB_HOST / DB_NAME are not set. Create .env (see .env.example) or keep the website’s ../.env.local.');
  process.exit(1);
}

// The database must be reachable before anything else; the remote host sometimes refuses connections for a while.
for (let attempt = 1; ; attempt++) {
  try {
    const changes = await migrateDb();
    if (changes.length) console.log(`[db] schema: ${changes.join(', ')}`);
    break;
  } catch (err) {
    console.error(`[db] could not prepare the database (attempt ${attempt}):`, err.code ?? '', err.message);
    if (attempt >= 5) process.exit(1);
    await sleep(15_000 * attempt);
  }
}

startHeartbeat();
startDiscordSync();
await startBot();
watchTimer = setInterval(watchToken, RETRY_MS);
