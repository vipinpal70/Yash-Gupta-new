import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

/*
 * Environment: ./.env (next to package.json) when it exists, otherwise the website's ../.env.local
 * (same DB_* variables, so the bot and the website always talk to the same database).
 * Variables already set in the process environment win over both files.
 */

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const own = resolve(ROOT, '.env');
const website = resolve(ROOT, '..', '.env.local');
export const ENV_FILE = existsSync(own) ? own : existsSync(website) ? website : null;

if (ENV_FILE) dotenv.config({ path: ENV_FILE, quiet: true });

export const env = {
  db: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    // DB_PASS is the website's name; DB_PASSWORD (the old bot's) is accepted too.
    password: process.env.DB_PASS ?? process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  },
  /** Optional: overrides settings `community.bot_token` (Spaceship → Settings → Telegram bots). */
  botToken: (process.env.COMMUNITY_BOT_TOKEN || '').trim(),
};
