# Bots: the new architecture

**Status:** the old Telegram/Discord "VIP bot" (`tg-discord-automation`) and the old exclusive-video app
(`exclusive-video`) are **superseded**. Don't change them; they're kept only as references. Everything now runs on
the shared database (`lib/schema.mjs`) and is managed in `/spaceship`.

| Part | Where | Telegram token | How it gets updates |
|---|---|---|---|
| Website + `/spaceship` | this repo (Next.js) | – | – |
| **Video delivery bot** (exclusive videos) | this repo: `app/api/bot/webhook` + `lib/community/videoBot.ts` | `telegram.bot_token` | **webhook** `<site>/api/bot/webhook` |
| **5x Traders community bot** | `5x-traders-community-bot/` (grammY, own process) | `community.bot_token` | long polling |

They must be **two different bots** (a bot can't have a webhook and long polling at the same time).

```
                 ┌──────────────── MySQL / MariaDB (lib/schema.mjs) ────────────────┐
                 │ people · product_access · discord_oauth_states · discord_members │
                 │ channel_members · vip_bot_sessions · video_deliveries · settings │
                 └───────▲──────────────────────────────────────────────▲───────────┘
                         │                                              │
 ┌───────────────────────┴───────────────────────┐   ┌──────────────────┴────────────────────────┐
 │ website (Next.js)                             │   │ 5x-traders-community-bot (Node, grammY)    │
 │ • /login, /account, /community, /exclusive    │   │ • verification on Telegram (questionnaire, │
 │ • Login with Discord: /api/community/discord/*│   │   broker check), join links                │
 │ • personal Telegram group links (community    │   │ • admin of the private Telegram group:     │
 │   bot token): /api/community/telegram/invite  │   │   approves join requests of verified       │
 │ • video bot webhook /api/bot/webhook          │   │   people, tracks joins/leaves              │
 │ • /spaceship: kicks, bans, settings, setup    │   │ • Discord member sync over REST            │
 └───────────────────────────────────────────────┘   │ • heartbeat → settings vip.bot_heartbeat   │
                                                     └────────────────────────────────────────────┘
```

## 5x Traders community (DB product key `vip`)

Members join the private **Discord server** and the private **Telegram group** either on the website or through the
community bot. `product_access` (`product='vip'`, `status='active'`, `eligible=1`, person not blocked) decides who may join.

- **Discord, from the website:** `/api/community/discord/start` (signed-in member) creates a `discord_oauth_states` row
  (`source='website'`, `return_to`) and redirects to Discord. `/api/community/discord/callback` adds the person to the
  server (`guilds.join`, optional `discord.member_role_id`), links `people.discord_user_id`, writes `discord_members`, and
  sends them back to `return_to?community=discord_joined` (or `?community_error=…`).
- **Discord, from the bot:** the bot inserts a `discord_oauth_states` row (`source='bot'`, `telegram_id`, `person_id`,
  `expires_at` = now + `vip.join_link_ttl_minutes`) and sends `<site>/api/community/discord/start?state=<state>`. The
  callback shows a "You're in" page and messages the person with the community bot.
- **Discord redirect URI** to register in the Developer Portal: `<site.public_url>/api/community/discord/callback`.
  (`discord.public_url` is only a fallback when `site.public_url` is empty.)
- **Telegram group:** personal links are made with `createChatInviteLink` (`creates_join_request: true`, name `p<personId>`)
  using the **community bot** token, stored in `vip_bot_sessions.channel_invite_link`. The community bot approves any join
  request from a person with active, eligible `vip` access (so website links work while the bot runs), and records `channel_members`.
- **Kicks / bans** from `/spaceship` use the Discord bot token and the community bot token (`lib/vip/moderation.ts`); the
  "removed" notice is sent by the community bot to people who started it.
- **Heartbeat:** the community bot writes `settings.vip.bot_heartbeat` every 60 s:
  `{"at", "bot": {state: running|error, username, error}, "gateway": {state: rest|disabled|error, error, lastSyncAt, members}}`.
  There is no Discord gateway: members are synced over REST (needs the **Server Members Intent**). `rest` = healthy,
  `disabled` = Discord not configured. `vip.gateway_restart_requested_at` is ignored. The bot also writes
  `community.bot_username` on start. `/spaceship → 5x Traders community → Setup & status` checks everything.

## Video delivery bot

Implements [bot-rewrite/videos.md](bot-rewrite/videos.md) (`/start [video]` delivering `pending_video_ids`, `/videos`
with inline Get buttons, callbacks), served by the website webhook instead of a bot process:

- Connect it in `/spaceship → Exclusive videos → Settings → Video delivery bot → Connect webhook`: `setWebhook(<site>/api/bot/webhook,
  secret_token → telegram.webhook_secret, allowed_updates [message, callback_query])` + `setMyCommands([videos])`.
- Every private message sets `people.video_bot_started_at` (the person is created if new, `first_source='videos'`).
- People who aren't signed up are told to log in at `<site>/login` and connect their Telegram.
- Deliveries go through `lib/videos/delivery.ts` (`video_deliveries.channel='bot'`).

## Rules every part follows

1. One person everywhere (`people`, unique `telegram_id` / `discord_user_id`); never silently merge two people.
2. One broker account → one person (`broker_accounts`); a taken account is refused (`account_taken` incident).
3. `people.is_blocked = 1` → refuse everything; `product_access.status='banned'` → no joining until an admin allows.
4. Every user step → `activity_log` (`source='vip_bot'` for community, `'videos'` for videos), every admin change →
   `activity_log` (`source='spaceship'`), every problem → `incidents` (identical open rows are counted).
5. All times UTC (`UTC_TIMESTAMP()`); BIGINT IDs travel as strings.
