# 5x Traders community bot

The Telegram bot of the **5x Traders community**. It verifies broker clients (Elefin by email, XM by MT5 account ID) and lets the people who qualify into the private **Discord server** and the private **Telegram group**.

It replaces the old VIP bot (`tg-discord-automation`). It has no admin panel and no database of its own: it runs on the **same database as the website**, and everything is managed in **Spaceship** (the website's admin panel).

- grammY, long polling, one Node.js process (Node 20.11+).
- Database schema: `../lib/schema.mjs` (the website's), applied on every start. It only adds missing tables, columns and seed rows.
- Product key in the database: `vip` (shown as "5x Traders community").

## Works both ways with the website

A member can get in from either side, and both sides share the same records:

| From the website | From this bot |
|---|---|
| Log in with a broker, connect Telegram, click **Join** | `/start`, answer the questionnaire, send an Elefin email or an XM MT5 ID |

- **One person, one record.** The bot finds people by Telegram ID (`people.telegram_id`). Someone who connected Telegram on the website opens the bot and sees their status straight away, without the questionnaire.
- **Same eligibility engine.** A check in the bot saves the account to the person (one broker account belongs to one person only), then re-checks **every** connected account of that person against the rules of **both** products (`vip` and `videos`) from `eligibility_rules`, exactly like `website/lib/member/eligibility.ts`. A failed broker API call never takes access away. A `banned` access row stays banned.
- **CoinSwitch** can't be verified inside Telegram (it needs a CoinSwitch login). The bot sends those people to the website. Accounts connected there count here too.
- **Discord** joining always goes through the website. The bot creates a one-time `discord_oauth_states` row and sends a button to `<site.public_url>/api/community/discord/start?state=…`. The website does "Login with Discord" and adds the person to the server.
- **Telegram group**: the bot creates a personal invite link that makes a *join request*, named `p<personId>`. It then approves join requests from people with active 5x Traders community access, whichever link they used, including links made by the website. Everyone else is declined.

## Setup

### 1. Create the bot

1. In Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot` and follow the steps.
2. Copy the token.
3. Optional, in BotFather: set a description, an about text and a profile picture.

### 2. Put the token in Spaceship

**Spaceship → Settings → Telegram bots → 5x Traders community bot** (setting `community.bot_token`).

The bot reads the token from the database and restarts itself within 30 seconds when it changes. It also fills in `community.bot_username`. To override the database value, set `COMMUNITY_BOT_TOKEN` in `.env`.

### 3. The private Telegram group

1. Make the group or channel **private** (no public @username).
2. Add the bot as an **admin** with these rights:
   - **Invite users via link**
   - **Ban users**
3. Turn on **join requests**. The bot's links create join requests themselves; also make sure no open invite link is shared.
4. In **Spaceship**, pick the group:
   - Turn on `telegram.channel_enabled`.
   - Choose it as `telegram.channel_id`.
   - The list comes from `bot_chats`, which the bot fills when it's added to a chat.

### 4. Everything else lives in Spaceship

| Setting | What it does |
|---|---|
| `site.public_url` | Website address, used in buttons ("Manage on the website", Discord join). Must be a public `https://` address. |
| `broker.elefin.*`, `broker.xm.*`, `broker.coinswitch.*` | Which brokers are on, API access, sign-up links |
| `eligibility_rules` | Requirements per product and broker |
| `vip.questionnaire_enabled` | Ask new people for their name and a phone number confirmed through Telegram Gateway (`telegram.gateway_token`) |
| `vip.join_link_ttl_minutes` | How long Discord and group join links stay valid |
| `vip.max_checks_per_hour` | Broker checks per Telegram user per hour |
| `discord.enabled`, `discord.bot_token`, `discord.guild_id` | Discord server. The Discord bot needs **Server Members Intent** turned on, so the member sync can list the server's members. |

### 5. Run

```bash
npm install
npm start
```

- **Development:** `npm run dev` restarts on file changes.
- **Database:** the bot reads `./.env`. If there is none, it reads the website's `../.env.local`, which has the same `DB_*` variables. See `.env.example`.

| Command | What it does |
|---|---|
| `npm start` | Runs the bot |
| `npm run dev` | Runs the bot with `--watch` |
| `npm run migrate` | Applies `../lib/schema.mjs` and exits |
| `npm run check` | Loads every module and registers the handlers, without the database or Telegram (`--dry`) |

Run **one** instance per token: Telegram allows only one long-polling process per bot. In production, keep it running with a process manager (pm2, systemd, Docker, …). It stops cleanly on `SIGINT` / `SIGTERM`.

## What the bot does

### Commands

| Command | |
|---|---|
| `/start` | Has broker accounts: the status (each account, each rule with the person's own numbers, eligible or not) and the join options. None yet: the questionnaire (if on), then the broker choice. |
| `/status` | Same status, from the last stored check (no broker calls) |
| `/join` | Personal join links (Discord button, Telegram group link), or "you're already in" |
| `/verify` | Re-checks every connected account now |
| `/help` | Help |

A person can also send an Elefin email or an XM MT5 ID at any time to add an account.

### Behind the scenes

- **Every message:**
  - The person is created or updated by Telegram ID (`first_source = 'vip_bot'`).
  - `people.community_bot_started_at` is stamped on their first message.
  - Conversation state is kept in `vip_bot_sessions`.
  - Blocked people (`people.is_blocked`) get "access removed" and nothing else.
- **Checks:** written to `verification_checks` (`source = 'vip_bot'`, one row per product).
- **Rate limit:** `vip.max_checks_per_hour`.
- **Incidents** (`source = 'vip_bot'`):
  - `elefin_api_error`, `xm_api_error`
  - `not_affiliated`, `requirements_failed`, `referral_link_missing`, `account_taken`
  - `phone_verification_failed`
  - `discord_unavailable`, `discord_connection_error`
  - `channel_unavailable`, `channel_join_declined`, `channel_approve_failed`
  - `bot_error`
  - An identical open incident is counted, not duplicated.
- **Activity log:**
  - `vip.started`, `vip.profile_named`, `vip.phone_verified`
  - `vip.verified`, `vip.check_failed`, `member.access_refreshed`
  - `vip.channel_joined`, `vip.channel_declined`
  - `vip.left`, `vip.banned_externally`
- **Telegram group:** joins, leaves and bans made in Telegram update `channel_members`.
- **Discord member sync:** every 10 minutes, over REST: `GET /guilds/{id}/members`, 1000 per page, with the Discord bot token, no discord.js.
  - New people in the server become `member`.
  - `member` rows no longer in the server become `left`.
- **Heartbeat:** every 60 seconds, the bot writes `vip.bot_heartbeat`:

  ```json
  {"at":"…","startedAt":"…","version":"1.0.0",
   "bot":{"state":"running","username":"…","error":null},
   "gateway":{"state":"rest","error":null,"lastSyncAt":"…","members":123}}
  ```

  - `bot.state`: `starting`, `running`, `error` or `stopped`.
  - `gateway.state`: `rest` (sync OK), `disabled` (Discord not configured) or `error`.
  - Spaceship shows the bot as offline when the heartbeat is older than 3 minutes.

## Project layout

```
src/index.js          start, retries, token watcher, graceful shutdown (--dry, --migrate)
src/bot.js            grammY bot, commands, error handler
src/env.js            .env / ../.env.local
src/db.js             small MySQL pool (3 connections, keep-alive, connect retries), migrate
src/settings.js       settings with a 15 s cache
src/people.js         people, sessions, broker accounts, product access, checks, members
src/eligibility.js    the eligibility engine (port of the website's)
src/brokers/          Elefin and XM partner APIs
src/telegramGateway.js  phone codes
src/log.js            incidents + activity log (website format)
src/messages.js       every text the bot sends
src/handlers/         start/status, questionnaire, verification, join links, group events
src/discordSync.js    Discord member sync (REST)
src/heartbeat.js      vip.bot_heartbeat
```
