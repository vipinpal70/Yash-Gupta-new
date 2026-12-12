# VIP bot rewrite: tg-discord-automation → the unified database

The VIP bot (`tg-discord-automation`: grammY Telegram bot + discord.js gateway + Discord OAuth callback) keeps
running as its own Node process, but it must stop using its own MySQL schema and use the **one shared database**
defined in `website/lib/schema.mjs`. Its admin panel is gone: everything it did now lives in **/spaceship** on the
website (VIP bot → Overview / Members / Inactivity cleanup / Settings / Setup & status, plus People, Incidents,
Activity log and Integrations).

The **same Telegram bot** also serves exclusive videos (`/videos`, `/start video`, video delivery). That part is
documented in [`videos.md`](./videos.md); this file covers the VIP flow only. Both must live in the one process,
with one grammY `Bot` and one long-polling loop (Telegram allows only one `getUpdates` consumer per token).

---

## 0. Ground rules

- **Schema:** import `website/lib/schema.mjs` (copy it into the bot repo as `src/db/schema.mjs` and keep it in sync,
  or reference it by path in a monorepo). Call its `migrate(run)` on start instead of the old `src/db/migrate.js`.
  It only *adds* missing tables/columns/indexes and seed rows, so the website and the bot can both run it safely.
  Delete `src/db/schema.js` and `src/db/migrate.js`.
- **Times:** every DATETIME is UTC, written with `UTC_TIMESTAMP()`. Pool: `timezone: 'Z'`, `dateStrings: true`,
  `supportBigNumbers: true`, `bigNumberStrings: true` (Telegram IDs come back as strings; compare with `String()`).
- **One person, many products:** a Telegram user is a row in `people`. The bot's conversation state is in
  `vip_bot_sessions`. Broker accounts are in `broker_accounts` (one account → one person, ever). VIP access is the
  `product_access` row with `product = 'vip'`. Never silently merge two people: an account or Telegram ID owned by
  someone else is reported as `taken` (`verification_checks.result = 'taken'`, incident `account_taken`).
- **`source`:** everything the bot writes uses `source = 'vip_bot'` (`verification_checks.source`,
  `incidents.source`, `activity_log.source`, `people.first_source` for new people).
- **Settings:** all keys are namespaced now (table in §9). Secrets (`telegram.bot_token`, `discord.bot_token`,
  `discord.client_secret`, `broker.*.api_token`, `telegram.gateway_token`) are edited in /spaceship only.
  Read settings with a short cache (≤ 30 s) so admin changes apply without a restart.
- **The Telegram bot token moves from `.env` to settings** (`telegram.bot_token`, shared with exclusive videos).
- **The bot no longer serves any admin UI.** It keeps only `GET /discord/callback` and `GET /health`.

---

## 1. Files to delete (admin panel moved to /spaceship)

Remove completely, with their dependencies (`next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`,
`postcss`, `server-only`) and the `build` script:

- `app/` (all of `app/admin/**`, `app/api/admin/**`, `app/layout.js`, `app/page.js`, `app/globals.css`)
- `components/` (all)
- `lib/admins.js`, `lib/auth.js`, `lib/permissions.js`, `lib/memberFilters.js`, `lib/chartColors.js`, `lib/format.js`
  (keep a tiny `lib/brokers.js` or fold it into `src/services/brokers.js`; `lib/incidentTypes.js` → see §6)
- `next.config.mjs`, `postcss.config.mjs`, `jsconfig.json`
- `src/db/adminRepo.js`, `src/db/dashboardRepo.js`, `src/db/incidentsRepo.js` (their queries are re-implemented in
  `website/lib/vip/*.ts`; nothing in the bot process needs them)
- `src/services/setupStatus.js` (Setup checks are in `website/lib/vip/setup.ts`; the bot only writes the heartbeat, §7)
- The `admins` table is now the website's (bcrypt, `/spaceship`); the bot never touches it. `ADMIN_SESSION_SECRET` goes.

---

## 2. `server.js`

| Old | New |
|---|---|
| `next({ dev, dir })`, `app.prepare()`, `handle(req, res)` | Remove. Plain `node:http` server only. |
| `/` → 302 `/admin` | 404 (or a one-line text "VIP bot"). |
| `/discord/callback` | Keep → `handleDiscordCallback` (§5). |
| `/health` → `{ ok: true, app: 'tg-discord-automation' }` | Keep exactly (website Setup checks `ok === true`). |
| `await migrate()` (old) | `await migrate(run)` from `schema.mjs`. |
| `createBot()` with `config.telegramToken` | Read `telegram.bot_token` from settings; if empty, log, write heartbeat `bot.state='error', error='Telegram bot token not set'` and retry every 30 s. Register VIP **and** videos handlers on the same `Bot`. `allowed_updates: ['message','callback_query','chat_join_request','chat_member','my_chat_member']`. |
| `runtime.bot`, `runtime.gateway` (in-memory, read by the panel) | Keep in memory, and publish them in the heartbeat every 60 s (§7). |
| `runtime.restartGateway` (called by the panel) | Watch settings key `vip.gateway_restart_requested_at`; when its value changes, `stopDiscordGateway()` + `startDiscordGateway()`. Also restart when `discord.bot_token`, `discord.guild_id` or `discord.enabled` change (poll every 30 s). /spaceship writes `vip.gateway_restart_requested_at` after saving Discord settings and from Setup → "Enable it" / "Reconnect". |
| `bot.api.setMyCommands([...])` in `createBot.js` | Add the videos command (`/videos`), see `videos.md`. Change `/verify` description to "Verify your broker account". |
| `shutdown` | Also write a final heartbeat with `bot.state = 'stopped'`. |

---

## 3. `.env` / `src/config.js`

| Old variable | New |
|---|---|
| `TELEGRAM_BOT_TOKEN` | **Removed** → settings `telegram.bot_token` (one bot for VIP + videos). |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` | Same values as the website's `.env.local`. |
| `DB_PASSWORD` | Rename to `DB_PASS` (same name as the website) or map it in `config.js`. |
| `WEB_PORT` | Keep (Discord callback + `/health`). |
| `ADMIN_SESSION_SECRET` | **Removed** (no admin panel). |
| `PUBLIC_URL`, `DISCORD_*`, `ELEFIN_TOKEN_SEED` (one-time seeds) | **Removed.** Values live in settings (`discord.public_url`, `discord.*`, `broker.elefin.api_token`). Drop `config.discord`, `config.web.publicUrl`, `config.elefinTokenSeed` and the env-seed block of the old `migrate.js`. |

---

## 4. `src/db/repo.js` → new queries

Replace `tg_users` everywhere. Suggested shape: `getPersonByTelegram(id)` returns `people` + `vip_bot_sessions` +
the VIP `product_access` row + its `broker_accounts` row in one query, e.g.

```sql
SELECT p.*, s.state, s.selected_broker, s.last_checked_account, s.pending_phone, s.phone_request_id, s.phone_code_sent_at,
       s.channel_invite_link, s.channel_invite_expires_at,
       a.id AS access_id, a.status AS access_status, a.eligible, a.verified_at, a.broker AS access_broker, a.broker_account_id,
       ba.broker, ba.account_ref, ba.external_client_id
FROM people p
LEFT JOIN vip_bot_sessions s ON s.telegram_id = p.telegram_id
LEFT JOIN product_access a ON a.person_id = p.id AND a.product = 'vip'
LEFT JOIN broker_accounts ba ON ba.id = a.broker_account_id
WHERE p.telegram_id = ?
```

| Old function (table.columns) | New implementation |
|---|---|
| `getSetting(key)`, `getSettings(keys)` | Same `settings` table, **new key names** (§9). |
| `getActiveConditions()` (`conditions`) | `SELECT rule_key, label, value, is_active FROM eligibility_rules WHERE product='vip' AND broker='elefin' AND is_active=1 ORDER BY sort_order, id`. `threshold` → `value` (string; `Number()` it). Labels contain `{{value}}`. |
| `upsertUser(from)` (`tg_users`) | `INSERT INTO people (telegram_id, telegram_username, telegram_first_name, telegram_last_name, telegram_linked_at, first_source, last_seen_at) VALUES (?,?,?,?,UTC_TIMESTAMP(),'vip_bot',UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE telegram_username=VALUES(telegram_username), telegram_first_name=VALUES(telegram_first_name), telegram_last_name=VALUES(telegram_last_name), last_seen_at=UTC_TIMESTAMP()` **and** `INSERT INTO vip_bot_sessions (telegram_id, person_id, last_message_at) VALUES (?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE person_id=VALUES(person_id), last_message_at=UTC_TIMESTAMP()`. The first time a session row is created → activity `vip.started` (§8). The Overview's "Started the bot" counts `vip_bot_sessions` rows. |
| `getUser(telegramId)` | The joined query above. |
| `setUserState` (`tg_users.state`) | `UPDATE vip_bot_sessions SET state=? WHERE telegram_id=?` |
| `setLastCheckedEmail` (`last_checked_email`) | `vip_bot_sessions.last_checked_account` (Elefin email or XM MT5 ID). Also store `selected_broker` when the user picks a broker. |
| `findUserByVerifiedEmail(email)` / `findUserByXmLogin(id)` (`tg_users.verified_email` / `xm_login_id` unique) | `SELECT * FROM broker_accounts WHERE broker=? AND account_ref=?` (`account_ref` = lower-cased email for Elefin, MT5 ID for XM). Taken = row exists with `person_id <> me`. |
| `markUserVerified(telegramId, account)` (`broker, verified_email, elefin_client_id, xm_login_id, verified_at`) | 1) upsert `broker_accounts` (same SQL as `saveBrokerAccount` in `website/lib/people.ts`: `external_client_id` = Elefin `client_id`, `email`, `name`, `country`, `affiliated`, `status`, `lots`, `net_deposit`, `balance`, `trades`, `last_trade_at`, `last_check_json`, `last_checked_at`, `verified_at`) — `ER_DUP_ENTRY` on `uq_broker_account` = taken; 2) upsert `product_access` (same SQL as `setAccess` in `lib/people.ts`: `product='vip'`, `status = IF(status='banned','banned','active')`, `eligible=1`, `broker`, `broker_account_id`, `verified_at`); 3) `UPDATE vip_bot_sessions SET state=NULL`. Also save failed checks of affiliated accounts with `eligible=0` → status `ineligible` (optional but keeps People accurate). |
| `isVerified(user)` (`verified_at && broker`) | `access_status === 'active' && eligible == 1`. |
| `memberLink(user)` (`telegram_id, broker, email, elefin_client_id, xm_login_id`) | `{ person_id, telegram_id, broker_account_id }`. Member rows no longer copy broker/email/client IDs; they point at `broker_accounts`. |
| `needsProfile(user)` | `!user.full_name || !user.phone_verified_at` (columns now on `people`). |
| `saveFullName` | `UPDATE people SET full_name=? WHERE telegram_id=?` |
| `savePhoneRequest` / `clearPhoneRequest` | `vip_bot_sessions.pending_phone, phone_request_id, phone_code_sent_at`. |
| `markPhoneVerified` | `UPDATE people SET phone=?, phone_verified_at=UTC_TIMESTAMP()` (value from `vip_bot_sessions.pending_phone`) + clear the three session columns + `state=NULL`. Activity `vip.phone_verified`. |
| `logVerification({telegramId, broker, email, clientId, result, details})` (`verification_logs`) | `INSERT INTO verification_checks (product, source, person_id, telegram_id, broker, account_ref, result, lots, reason, details) VALUES ('vip','vip_bot',?,?,?,?,?,?,?,?)`. `email` → `account_ref` (lower-cased for Elefin); `elefin_client_id` → inside `details`; `lots` = checked lots; `reason` = first failed requirement or error text. Results unchanged: `passed | failed | not_found | taken | error`. |
| `countRecentVerifications(telegramId)` | `SELECT COUNT(*) FROM verification_checks WHERE product='vip' AND telegram_id=? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR`; limit = `vip.max_checks_per_hour`. |
| `createOAuthState(state, telegramId, ttl)` | `discord_oauth_states` gains `person_id`: `INSERT ... (state, person_id, telegram_id, expires_at)`; TTL = `vip.join_link_ttl_minutes`. |
| `getValidOAuthState`, `markOAuthStateUsed` | Unchanged columns. |
| `findUserByDiscordId(id)` (`tg_users.discord_user_id`) | `SELECT * FROM people WHERE discord_user_id=?` |
| `linkDiscordToUser` | `UPDATE people SET discord_user_id=?, discord_username=?, discord_linked_at=UTC_TIMESTAMP() WHERE id=?` (unique `uq_people_discord`). |
| `getMember(discordUserId)` | Same `discord_members` PK. |
| `recordMemberJoin({..., link})` (`discord_members.telegram_id, broker, email, elefin_client_id, xm_login_id`) | `INSERT INTO discord_members (discord_user_id, person_id, telegram_id, broker_account_id, username, display_name, status, joined_at, left_at) VALUES (…,'member',?,NULL) ON DUPLICATE KEY UPDATE username=VALUES(username), display_name=VALUES(display_name), person_id=COALESCE(VALUES(person_id), person_id), telegram_id=COALESCE(VALUES(telegram_id), telegram_id), broker_account_id=IF(VALUES(person_id) IS NULL, broker_account_id, VALUES(broker_account_id)), joined_at=IF(status='member' AND joined_at IS NOT NULL, joined_at, VALUES(joined_at)), status='member', left_at=NULL`. **`person_id` IS NOT NULL means "joined through the bot"** (Overview and Members rely on it). |
| `syncMember`, `getActiveMemberIds`, `markMemberLeft` | Same table/columns. `markMemberLeft` → activity `vip.left` (place `discord`) when the row had a `person_id`. |
| `setMemberStatus(id, status, reason)` | Also set `action_by` (`'discord'` for bans made in Discord itself). |
| `resetVerification(telegramId)` (cleared `tg_users` broker columns) | Only used by kicks, which /spaceship does now. If the bot still needs it (e.g. bans made directly in Discord): `UPDATE product_access SET status='revoked', revoked_at=UTC_TIMESTAMP(), revoked_reason=?, revoked_by='vip_bot' WHERE person_id=? AND product='vip' AND status='active'`, clear `vip_bot_sessions.channel_invite_link/expires_at/state`, expire unused `discord_oauth_states`. Broker accounts stay linked to the person. |
| `getChannelMember(telegramId)` (PK `telegram_id`) | PK is now `(telegram_id, channel_id)`: always filter `AND channel_id = <telegram.channel_id>`. |
| `recordChannelJoin({telegramId, channelId, link})` (`broker, email, elefin_client_id, xm_login_id`) | `INSERT INTO channel_members (telegram_id, channel_id, person_id, broker_account_id, status, joined_at, left_at) VALUES (…,'member',UTC_TIMESTAMP(),NULL) ON DUPLICATE KEY UPDATE person_id=COALESCE(VALUES(person_id),person_id), broker_account_id=COALESCE(VALUES(broker_account_id),broker_account_id), joined_at=IF(status='member' AND joined_at IS NOT NULL, joined_at, VALUES(joined_at)), status='member', left_at=NULL`. Set `person_id`/`broker_account_id` only for verified people (joined through the bot). |
| `markChannelMemberLeft`, `setChannelMemberStatus`, `upsertChannelBan` | Add `AND channel_id=?`; `upsertChannelBan` also sets `person_id`, `action_by`. |
| `isPersonBanned(telegramId)` | `SELECT 1 FROM people p LEFT JOIN product_access a ON a.person_id=p.id AND a.product='vip' LEFT JOIN discord_members d ON d.discord_user_id=p.discord_user_id LEFT JOIN channel_members ch ON ch.telegram_id=p.telegram_id AND ch.channel_id=? WHERE p.telegram_id=? AND (p.is_blocked=1 OR a.status='banned' OR d.status='banned' OR ch.status='banned')`. **`people.is_blocked` (global block from /spaceship → People) also blocks the VIP flow**: refuse with a short "access removed" message. |
| `saveChannelInvite` | `vip_bot_sessions.channel_invite_link, channel_invite_expires_at`. |
| `upsertBotChat`, `listBotChats` | Same `bot_chats` table. Keep writing every `my_chat_member` (the Settings page lists them to pick the channel). |

---

## 5. Other bot files

### `src/bot/handlers.js`
- Every `repo.*` call changes as in §4. `ctx.from.id` vs DB ids: compare with `String()`.
- `verifyEmail` / `verifyXm`: replace `findClientByEmail` + `evaluateConditions` and `checkXmAccount` with the same rules
  as `website/lib/brokers/eligibility.ts` (`checkElefin('vip', email)` / `checkXm('vip', loginId)`): rules come from
  `eligibility_rules` (product `vip`, broker `elefin` / `xm`). Old `xm_min_lots`, `xm_lots_window_days`,
  `xm_reject_archived`, `xm_require_balance` settings are now XM rules `min_lots`, `lots_window_days`,
  `reject_archived`, `require_balance` (value + `is_active`).
- Incident `email_taken` → **`account_taken`** (with `details.broker`). All `recordIncident` calls get `source: 'vip_bot'` and `personId`.
- Sign-up links: `referral_link` → `broker.elefin.signup_url`; `xm_signup_url` → `broker.xm.signup_url`. Incident `referral_link_missing` unchanged.
- Rate limit: `max_verification_attempts_per_hour` → `vip.max_checks_per_hour`.
- Link TTL: `discord_connect_link_ttl_minutes` → `vip.join_link_ttl_minutes`.
- Questionnaire switch: `questionnaire_enabled` → `vip.questionnaire_enabled`.
- `deliverJoinLinks`: `discord_enabled` → `discord.enabled`; banned check uses the new `isPersonBanned` (incl. `people.is_blocked`).
- `chat_join_request`: approve only `isVerified && !banned`; `recordChannelJoin` with `person_id` + `broker_account_id`; activity `vip.channel_joined`. Declines → incident `channel_join_declined` (source `vip_bot`).
- `chat_member`: joins/leaves of the channel → `channel_members` (with `channel_id`); leave of a bot-joined member → activity `vip.left` (`details.place='channel'`). A `kicked` status made in Telegram itself → `banned` (only if status was `member`, as before).
- `my_chat_member` → `bot_chats` (unchanged).
- Route `/videos`, `/start video` and `/start <video payload>` to the videos handlers **before** the VIP questionnaire gate (see `videos.md`). Plain `/start` keeps the VIP flow.

### `src/bot/messages.js`
- Copy is unchanged. `kickedNotice` is also defined in `website/lib/vip/moderation.ts` (the website sends it when an admin kicks someone); keep the two texts in sync.

### `src/bot/createBot.js`
- Token from settings (`telegram.bot_token`). `bot.catch` → `recordIncident({ source:'vip_bot', type:'bot_error', … })`.

### `src/web/discordCallback.js`
- `discord_enabled` → `discord.enabled`.
- `repo.getUser(st.telegram_id)` → person by `st.person_id` (fallback `st.telegram_id`).
- One Discord account per person: compare `people.discord_user_id`; other owner via `people.discord_user_id` (unique).
- Banned check: new `isPersonBanned` (incl. `people.is_blocked`, `product_access.status='banned'`).
- Audit reason: `Verified ${broker === 'xm' ? 'XM MT5 ' + account_ref : 'Elefin client ' + external_client_id} / TG ${telegram_id}`.
- After `addUserToGuild`: `linkDiscordToUser` (people), `recordMemberJoin` with `person_id`, `telegram_id`, `broker_account_id`; activity **`vip.discord_joined`**.
- Incidents `discord_login_rejected`, `discord_join_failed` get `source:'vip_bot'`, `personId`.
- Telegram "You're in" message: send with the bot from §2 (same as before).

### `src/services/*.js`

| File | Changes |
|---|---|
| `discordSettings.js` | Keys `discord_bot_token, discord_guild_id, discord_client_id, discord_client_secret, discord_member_role_id` → `discord.bot_token, discord.guild_id, discord.client_id, discord.client_secret, discord.member_role_id`. Drop the `.env` fallback. |
| `publicUrl.js` | `public_url` → `discord.public_url`. Drop `PUBLIC_URL` fallback. |
| `discord.js` | `discord_connect_link_ttl_minutes` → `vip.join_link_ttl_minutes`; `createOAuthState` with `person_id`. `kickMember`, `banMember`, `allowRejoin` are no longer called by an admin panel (the website calls Discord REST itself, `website/lib/vip/discord.ts`); remove them or keep for internal use with the new tables. |
| `discordGateway.js` | Same events; writes `discord_members` per §4 (`GuildMemberRemove` → `markMemberLeft` + activity `vip.left` if `person_id`; `GuildBanAdd` → status `banned`, `action_by='discord'`). Login failure → incident `discord_connection_error` (source `vip_bot`). Update `runtime.gateway` (state/tag/error) for the heartbeat. Restart on `vip.gateway_restart_requested_at` change (§2). |
| `telegramChannel.js` | `telegram_channel_enabled` → `telegram.channel_enabled`; `telegram_channel_id` → `telegram.channel_id`; TTL key → `vip.join_link_ttl_minutes`; `new Api(config.telegramToken)` → token from settings. Moderation functions are now in the website (`website/lib/vip/channel.ts` + `moderation.ts`); remove or adapt. `getChannelInviteLink` stores links in `vip_bot_sessions`. |
| `telegramNotify.js` | Token from settings; `notify_failed` incident with `source:'vip_bot'`, `personId`. |
| `telegramGateway.js` | `telegram_gateway_token` → `telegram.gateway_token`. Incident `phone_verification_failed` with `source:'vip_bot'`. |
| `elefin.js` | `elefin_token` → `broker.elefin.api_token`; `elefin_api_base` → `broker.elefin.api_base`. Same endpoints as `website/lib/brokers/elefin.ts`. |
| `xm.js` | `xm_api_token` → `broker.xm.api_token`; `xm_api_base` → `broker.xm.api_base`; requirement settings → `eligibility_rules` (product `vip`, broker `xm`). |
| `brokers.js` | `elefin_enabled` → `broker.elefin.enabled`; `xm_enabled` → `broker.xm.enabled`; sign-up keys per §9. |
| `conditions.js` | Evaluate `eligibility_rules` rows (`value` instead of `threshold`); or port `elefinResults` from `website/lib/brokers/eligibility.ts`. |
| `elefinSync.js` | Only Inactivity cleanup used it; that now runs in /spaceship (`website/lib/vip/cleanup.ts`, writes `elefin_clients` + a `sync_runs` row `kind='elefin_clients'`). Remove from the bot. |
| `incidents.js` | `recordIncident` must write `source='vip_bot'` and `person_id`, and dedupe on `source, type, reason, telegram_id, person_id` (same as `website/lib/log.ts`). |
| `setupStatus.js` | Delete (§1). The bot writes the heartbeat instead (§7). |
| `../runtime.js` | Keep; it feeds the heartbeat. |

---

## 6. Incidents (`incidents` table, `source = 'vip_bot'`)

Types the bot writes (labels live in `website/lib/incidentTypes.ts`): `elefin_api_error`, `xm_api_error`,
`not_affiliated`, `requirements_failed`, `referral_link_missing`, **`account_taken`** (was `email_taken`),
`discord_unavailable`, `discord_join_failed`, `discord_login_rejected`, `discord_connection_error`,
`channel_unavailable`, `channel_join_declined`, `channel_approve_failed`, `phone_verification_failed`,
`notify_failed`, `bot_error`. Always set `person_id` when known. (`removal_failed` and `elefin_sync_failed` are now
written by /spaceship.) Delete `lib/incidentTypes.js` from the bot or replace it with the type names above.

---

## 7. Heartbeat (required)

/spaceship cannot see the bot process. Every **60 seconds** (and right after start, after the Telegram bot starts
or fails, after the gateway connects or fails, and on shutdown) the bot upserts:

```sql
INSERT INTO settings (`key`, `value`, is_secret, description, updated_by)
VALUES ('vip.bot_heartbeat', ?, 0, 'Written by the VIP bot every minute (status shown in /spaceship)', 'vip_bot')
ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updated_by = 'vip_bot'
```

with this JSON value:

```json
{
  "at": "2026-11-27T10:30:00.000Z",
  "startedAt": "2026-11-27T08:00:00.000Z",
  "version": "2.0.0",
  "bot": { "state": "running", "username": "YashVipBot", "error": null },
  "gateway": { "state": "running", "tag": "Yash VIP#1234", "error": null }
}
```

- `bot.state`: `starting | running | error | stopped`; `gateway.state`: `starting | running | disconnected | error | disabled`.
- /spaceship treats the bot as **offline when `at` is older than 3 minutes** (Overview banner, Setup & status
  "VIP bot process", "Member tracking (gateway)" and "Join requests" checks).
- The bot also **reads** `vip.gateway_restart_requested_at` (ISO time written by /spaceship) and reconnects the
  gateway whenever it changes (§2).

---

## 8. Activity log the bot must write (`activity_log`)

`source='vip_bot'`, `actor_type='user'`, `actor_id=<telegram id>`, `person_id`, `telegram_id`, short `summary`,
`details` JSON. One row per user event:

| action | When | target / details |
|---|---|---|
| `vip.started` | First `/start` (session row created) | `details.username` |
| `vip.profile_named` | Questionnaire name saved | — |
| `vip.phone_verified` | Gateway code valid | `details.phone` (masked is fine) |
| `vip.check_failed` | Check result `failed` / `not_found` / `taken` | `target: '<broker>:<account_ref>'`, `details.result`, first failure |
| `vip.verified` | Check `passed` and access set active | `target: '<broker>:<account_ref>'`, `details.lots` |
| `vip.discord_joined` | Added to the server by the OAuth callback | `target: 'discord:<id>'` |
| `vip.channel_joined` | Join request approved | `target: 'channel:<channel_id>'` |
| `vip.channel_declined` | Join request declined | `details.reason` (`banned` / `not_verified`) |
| `vip.left` | Left the Discord server or channel (status was `member`, person known) | `details.place` = `discord` / `channel` |
| `vip.banned_externally` | Banned directly in Discord / Telegram (not from /spaceship) | `actor_type='system'`, `details.place` |

Admin actions are logged by /spaceship as `admin.vip.kick`, `admin.vip.ban`, `admin.vip.allow`,
`admin.vip.settings_saved`, `admin.vip.requirements_saved`, `admin.vip.cleanup_search`, `admin.vip.members_exported`,
`admin.vip.gateway_restart_requested`, `admin.vip.discord_intent_enabled`. The bot does not log those.

---

## 9. Settings key map (old → new)

| Old key (tg-discord-automation) | New key / place |
|---|---|
| `elefin_enabled` | `broker.elefin.enabled` |
| `elefin_token` | `broker.elefin.api_token` (secret) |
| `elefin_api_base` | `broker.elefin.api_base` |
| `referral_link` | `broker.elefin.signup_url` |
| `xm_enabled` | `broker.xm.enabled` |
| `xm_api_token` | `broker.xm.api_token` (secret) |
| `xm_api_base` | `broker.xm.api_base` |
| `xm_signup_url` | `broker.xm.signup_url` |
| `xm_min_lots` | `eligibility_rules` (`vip`, `xm`, `min_lots`): `value` + `is_active` |
| `xm_lots_window_days` | `eligibility_rules` (`vip`, `xm`, `lots_window_days`) |
| `xm_reject_archived` | `eligibility_rules` (`vip`, `xm`, `reject_archived`): `is_active` |
| `xm_require_balance` | `eligibility_rules` (`vip`, `xm`, `require_balance`): `is_active` |
| `conditions` table (`condition_key`, `threshold`, `is_active`) | `eligibility_rules` (`vip`, `elefin`, `rule_key`, `value`, `is_active`) |
| `questionnaire_enabled` | `vip.questionnaire_enabled` |
| `telegram_gateway_token` | `telegram.gateway_token` (secret) |
| `discord_enabled` | `discord.enabled` |
| `telegram_channel_enabled` | `telegram.channel_enabled` |
| `telegram_channel_id` | `telegram.channel_id` |
| `public_url` | `discord.public_url` |
| `discord_bot_token` | `discord.bot_token` (secret) |
| `discord_guild_id` | `discord.guild_id` |
| `discord_client_secret` | `discord.client_secret` (secret) |
| `discord_client_id` | `discord.client_id` |
| `discord_member_role_id` | `discord.member_role_id` |
| `discord_connect_link_ttl_minutes` | `vip.join_link_ttl_minutes` |
| `max_verification_attempts_per_hour` | `vip.max_checks_per_hour` |
| `.env TELEGRAM_BOT_TOKEN` | `telegram.bot_token` (secret, shared with exclusive videos); `telegram.bot_username` is filled from `getMe` |
| *(new)* | `vip.bot_heartbeat` — written by the bot (§7) |
| *(new)* | `vip.gateway_restart_requested_at` — written by /spaceship, read by the bot (§2) |
| `discord_invite_max_age_seconds` (obsolete) | gone |

## 10. Table map (old → new)

| Old | New |
|---|---|
| `tg_users` identity (`telegram_id, username, first_name, last_name, full_name, phone, phone_verified_at, discord_user_id`) | `people` (`telegram_id, telegram_username, telegram_first_name, telegram_last_name, full_name, phone, phone_verified_at, discord_user_id, discord_username, discord_linked_at`) |
| `tg_users` bot state (`state, last_checked_email, pending_phone, phone_request_id, phone_code_sent_at, channel_invite_link, channel_invite_expires_at`) | `vip_bot_sessions` (`state, selected_broker, last_checked_account, pending_phone, phone_request_id, phone_code_sent_at, channel_invite_link, channel_invite_expires_at, last_message_at`) |
| `tg_users` verification (`broker, verified_email, elefin_client_id, xm_login_id, verified_at`) | `broker_accounts` (`broker, account_ref, external_client_id, …`) + `product_access` (`product='vip', broker, broker_account_id, status, eligible, verified_at, revoked_*`) |
| `verification_logs` (`telegram_id, broker, email, elefin_client_id, result, details`) | `verification_checks` (`product='vip', source='vip_bot', person_id, telegram_id, broker, account_ref, result, lots, reason, details`) |
| `conditions` | `eligibility_rules` (`product='vip', broker='elefin'`) |
| `discord_members` (`broker, email, elefin_client_id, xm_login_id`) | `discord_members` (`person_id, broker_account_id`, `action_by`) |
| `channel_members` (PK `telegram_id`; `broker, email, elefin_client_id, xm_login_id`) | `channel_members` (PK `telegram_id, channel_id`; `person_id, broker_account_id`, `action_by`) |
| `discord_oauth_states` | same + `person_id` |
| `elefin_clients` | same + `last_deposit_at`; written by /spaceship cleanup with a `sync_runs` row |
| `bot_chats` | same |
| `incidents` | same + `source`, `person_id` |
| `admins`, `settings` | website-owned `admins` (bcrypt); `settings` with namespaced keys |

## 11. Data migration (one-off, before switching the bot over)

Not part of the bot code, but needed once (read the legacy DB read-only, write the new one):
`tg_users` → `people` (+ `vip_bot_sessions` for state, + `broker_accounts` from `verified_email`/`elefin_client_id`
or `xm_login_id`, + `product_access` `vip` `active` when `verified_at` is set); `verification_logs` →
`verification_checks`; `discord_members` / `channel_members` → same tables with `person_id` (by `telegram_id`) and
`broker_account_id`; `conditions` and `xm_*` settings → `eligibility_rules`; settings → new keys (§9);
`incidents` → `incidents` with `source='vip_bot'`; `bot_chats`, `elefin_clients`, `discord_oauth_states` (unused
ones can be dropped) copied as is.

## 12. Checklist

- [ ] Import `schema.mjs`, run its `migrate(run)`; delete `schema.js`/`migrate.js`.
- [ ] Delete the Next admin panel (`app/`, `components/`, admin `lib/`, admin repos, `setupStatus.js`) and its deps.
- [ ] `server.js`: plain http (`/discord/callback`, `/health`), token from settings, one `Bot` with VIP + videos handlers.
- [ ] `.env`: drop `TELEGRAM_BOT_TOKEN`, `ADMIN_SESSION_SECRET`, seeds; `DB_PASS`.
- [ ] Rewrite `repo.js` per §4 (people / vip_bot_sessions / broker_accounts / product_access / verification_checks).
- [ ] New settings keys everywhere (§9); rules from `eligibility_rules`.
- [ ] `people.is_blocked` and `product_access.status='banned'` refuse the VIP flow, Discord login and channel join requests.
- [ ] Incidents with `source='vip_bot'`, `person_id`; `email_taken` → `account_taken`.
- [ ] Activity log rows per §8.
- [ ] Heartbeat every 60 s to `vip.bot_heartbeat`; gateway restart on `vip.gateway_restart_requested_at` / Discord setting changes.
- [ ] `/videos` and `/start video` handled by the same bot (see `videos.md`).
- [ ] Test: start → questionnaire → verify Elefin & XM → Discord login → channel join request → kick/ban/allow from /spaceship → rejoin.
