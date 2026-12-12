# Exclusive videos: what the bot process must do

> **Update (new architecture, see [../BOT_REWRITE.md](../BOT_REWRITE.md)):** this behaviour is now implemented by the
> **website** webhook `/api/bot/webhook` (`lib/community/videoBot.ts`) for the video delivery bot (`telegram.bot_token`),
> connected from Spaceship → Settings → Telegram bots. The notes below about long polling inside `tg-discord-automation`
> and "never call setWebhook" are historical. Sections 1–6 remain the behaviour spec. The "not linked" screen now tells
> people to log in at `<site>/login` and connect their Telegram.

The old exclusive-video app ran its own Telegram webhook (`/api/bot/webhook`, `src/lib/bot.ts`). In the unified
setup the website **does not host a webhook**. There is ONE bot (`telegram.bot_token`), and it runs with long
polling inside the `tg-discord-automation` process. That process must add the video features below. It shares the
MariaDB database and `lib/schema.mjs` with the website.

The website still does everything else: verification, "Log in with Telegram" (start link `login_<token>` handled by this bot, Yes / No, the browser polls), the video list with Get / Get all on
`/exclusive`, admin sends and bulk sends. The bot only needs to handle `/start video`, `/videos` and the inline
buttons.

> Never call `setWebhook` for this bot. A webhook would stop long polling (`getUpdates`). If one is set, call
> `deleteWebhook` at start-up.

---

## 1. Data the bot reads and writes

### Who is a "videos member"

```sql
SELECT p.id AS person_id, p.telegram_id, p.telegram_first_name, p.is_blocked AS person_blocked,
       a.status, a.eligible, a.broker, a.pending_video_ids, a.delivery_reset_at,
       b.account_ref
FROM people p
JOIN product_access a ON a.person_id = p.id AND a.product = 'videos'
LEFT JOIN broker_accounts b ON b.id = a.broker_account_id
WHERE p.telegram_id = ?          -- from.id of the Telegram update
```

- No row: the person never verified on the website, or never linked this Telegram account. Show the **not linked** screen.
- **Blocked**: `person_blocked = 1` (blocked everywhere, from People) **or** `a.status = 'banned'` (blocked for videos only).
- **Eligible**: `a.eligible = 1 AND a.status = 'active'` (and not blocked).
- **Member label** (what the old app called `memberLabel`):
  - `broker = 'xm'` → `XM account <account_ref>`
  - `broker = 'coinswitch'` → `CoinSwitch client <account_ref>`
  - otherwise (Elefin) → `account_ref`, which is the lower-cased email

### Tables

| Table | Read | Write |
| --- | --- | --- |
| `people` | `telegram_id`, `telegram_first_name`, `is_blocked` | nothing (the bot only answers `login_<token>` start links with Yes / No; the website links the account) |
| `product_access` (product `'videos'`) | `status`, `eligible`, `pending_video_ids`, `delivery_reset_at` | `pending_video_ids = NULL` once handled; `deliveries_count = deliveries_count + 1, last_delivered_at = UTC_TIMESTAMP()` after a delivery that sent at least one video |
| `broker_accounts` | `account_ref` (label only) | – |
| `videos` | `id, title, from_chat_id, message_id, caption, is_active, sort_order` | – |
| `video_deliveries` | per-video history, for availability | one row per message sent or failed (see below) |
| `activity_log` | – | `videos.delivered` (and optionally `videos.bot_start`) |
| `incidents` | – | `video_delivery_failed`, `video_unavailable`, `bot_error` (source `'videos'`) |
| `settings` | see below | – |

### Settings (key → use)

| Key | Use |
| --- | --- |
| `telegram.bot_token` | the one bot |
| `videos.allow_redelivery` | `'1'` = a video can be requested again after the cooldown; `'0'` = each video once (until an admin reset) |
| `videos.redelivery_cooldown_minutes` | per-video cooldown, minutes (0 = none) |
| `videos.protect_content` | `'1'` → `protect_content: true` on every message |
| `videos.intro_message` | HTML, sent **before** a "Get all" style delivery (see §3) when not empty |
| `videos.outro_message` | HTML, sent **after** it when at least one video was sent and not empty |
| `videos.page_url` | public `/exclusive` address for the "Open the website" button (only used when it starts with `https://`). Not in the schema defaults yet; may be empty |
| `videos.support_url` | "Contact support" button (https only). Falls back to `site.telegram_url`. Not in the schema defaults yet; may be empty |
| `site.name` | the brand name in messages ("Yash Gupta") |

---

## 2. Availability rules (same as the website)

For one member, for each **active** video (`videos.is_active = 1`, ordered by `sort_order ASC, id ASC`):

```sql
SELECT video_id, MAX(created_at) AS last
FROM video_deliveries
WHERE person_id = ? AND status = 'sent' AND video_id IS NOT NULL
  AND (? IS NULL OR created_at > ?)      -- product_access.delivery_reset_at, twice
GROUP BY video_id
```

- Never sent (since the reset): **available**
- Sent, and `videos.allow_redelivery = '0'`: **sent** (can't be requested again)
- Sent, re-delivery allowed: if `last + cooldown > now` then **cooldown** (with `availableAt = last + cooldown`), otherwise **available**

All times are UTC. Write `created_at = UTC_TIMESTAMP()` explicitly when inserting `video_deliveries` (the website
does too, so comparisons against `delivery_reset_at` stay consistent).

---

## 3. Delivering videos (`deliverVideos`, used by every bot path)

Input: the member, a list of video ids (or "all available"), and whether it's a "get all" style delivery.

1. **One delivery at a time per person** (in-process lock keyed by `person_id`). If busy, tell them to wait a moment.
2. Compute availability (§2). Keep only the requested ids that are **available**. The rest are **skipped**:
   cooldown → `Available again in <N min / H h M min>`, sent → `Already sent`.
3. Nothing to send:
   - exactly one requested video in cooldown → `You can request "<title>" again in <time>.`
   - exactly one already sent → `"<title>" has already been sent to your Telegram.`
   - otherwise → `There are no videos available to send right now. Check your Telegram chat for the ones already sent.`
4. If it's a "get all" delivery and `videos.intro_message` isn't empty: `sendMessage` (HTML, `protect_content`,
   `disable_web_page_preview`). Write a `video_deliveries` row with `video_id = NULL` (status `sent`).
5. For each video, in list order: `copyMessage`
   ```json
   { "chat_id": <telegram_id>, "from_chat_id": "<videos.from_chat_id>", "message_id": <videos.message_id>,
     "protect_content": <videos.protect_content = '1'>,
     "caption": "<videos.caption>", "parse_mode": "HTML" }    // caption + parse_mode only when caption is not empty
   ```
   - Success: insert `video_deliveries (person_id, video_id, telegram_id, channel='bot', status='sent', telegram_message_id, created_at=UTC_TIMESTAMP())`.
   - Failure: insert the same with `status='failed'`, `error` (≤ 1000 chars), and record an incident:
     - error text matches `message to copy not found | MESSAGE_ID_INVALID | not enough rights | CHAT_ADMIN_REQUIRED | have no rights | CHANNEL_PRIVATE`
       → `video_unavailable` (reason `"<title>" can’t be copied: <error>`, details `{ videoId, link }`)
     - anything else → `video_delivery_failed` (reason = error, `person_id`, `telegram_id`, details `{ videoId, title }`)
   - If the error means the person can't be messaged (HTTP 403, or `chat not found` / `bot can't initiate` /
     `bot was blocked` / `user is deactivated`), stop: nothing more will get through. Don't write an incident for that.
   - Wait about 60 ms between copies (stay under Telegram's per-chat limit). Respect `retry_after` on 429.
6. If it's a "get all" delivery, at least one video was sent and `videos.outro_message` isn't empty: send it the same way as the intro (ignore errors).
7. If at least one video was sent:
   - `UPDATE product_access SET deliveries_count = deliveries_count + 1, last_delivered_at = UTC_TIMESTAMP() WHERE person_id = ? AND product = 'videos'`
   - `activity_log`: `source='videos', action='videos.delivered', actor_type='user', actor_id=<telegram_id>, person_id, telegram_id,
     summary='<n> video(s) sent to <label> (bot)', details={ channel: 'bot', results: [...] }` (`target='video:<id>'` when exactly one video was sent)
8. After the delivery, tell the person about anything skipped or failed, in one message:
   ```
   Some videos weren't sent:
   • <title>: <skip reason>                       (skipped)
   • <title>: couldn't be sent, please try again later   (failed)
   ```
   Errors from step 3 are sent as their own message (HTML-escaped). An unexpected error →
   `Sorry, something went wrong. Please try again in a moment.` and a `bot_error` incident (source `'videos'`).

> **When is it a "get all" delivery?** The old bot passed an explicit id list on every path, so it never sent
> intro/outro. The website sends them for its "Get all" button. Use this rule in the bot: intro/outro for the
> **Get all available** button and for `/start` with **more than one** pending video. A single lesson button, or a
> single pending video, never sends intro/outro.

---

## 4. `/start` and `/start video`

The website sends people to `https://t.me/<telegram.bot_username>?start=video` when it couldn't message them
(they hadn't started the bot, or blocked it). Before redirecting, it saved the requested ids in
`product_access.pending_video_ids` (JSON array of video ids, e.g. `[3,4,7]`).

On a private-chat message whose command is `/start` (any payload, including `video`):

1. Look up the member by `from.id` (§1).
   - **No member** → the **not linked** screen (§6) and stop.
   - If the VIP bot flow also uses `/start`, give videos priority only when the payload is `video`, **or** when
     the person has non-empty `pending_video_ids`. Otherwise keep the VIP bot's normal `/start` behaviour.
2. Parse `pending_video_ids` (ignore anything that isn't an integer). If there are any **and** the member is
   eligible and not blocked:
   - First set `pending_video_ids = NULL` (so a second `/start` can't send twice).
   - Deliver those ids (§3), channel `'bot'`, with the skip/failure report.
3. Then send the **status screen** (§6) with the greeting `👋 Welcome, <first name>!` (just `👋 Welcome!` without a name).

Blocked or ineligible members with pending ids: leave `pending_video_ids` as is, show the status screen.

## 5. `/videos` and the inline buttons

### `/videos`

- No member → not linked screen.
- Blocked or ineligible → status screen.
- Otherwise → the **video list** screen, page 0 (sent as a new message).

Any other private text from a linked member → the status screen (unless the VIP bot handles that text).

### Video list screen

- 10 lesson buttons per page, one per row. Title cut to 40 characters (`…`).
  - available: `▶️ <title>`
  - cooldown: `⏳ <title> · <short wait>` where short wait is `45m`, `2h 5m`, `3d 4h`
  - sent (re-delivery off): `✅ <title>`
  - callback data: `v:<videoId>:<page>`
- More than one page: a row `‹ Prev` (`menu:<page-1>`), `<page+1> / <pages>` (`menu:<page>`), `Next ›` (`menu:<page+1>`).
- More than one available video: `📥 Get all available (<n>)` → `all:<page>`.
- Last row: `« Back` → `home`.
- Text:
  ```
  🎬 <b>Your mentorship videos</b> (page X of Y)      ← "(page …)" only with more than one page

  Tap a lesson to receive it here. <n> available now.   ← or "Nothing new to get right now."
  <i>▶️ available · ⏳ time left until you can get it again</i>   ← when videos.allow_redelivery = '1'
  <i>▶️ available · ✅ already sent</i>                             ← otherwise
  ```
- No active videos: `🎬 <b>Your mentorship videos</b>\n\nNo videos are available yet. Please check back later.` with only `« Back`.

### Callback queries

Always answer the callback (`answerCallbackQuery`). Edit the message the button belongs to (`editMessageText`,
ignore "message is not modified"); if there's no message, send a new one.

1. Look up the member by `callback_query.from.id`.
   - No member → answer with alert `Verify your account on the website first.` and show the not linked screen.
   - Blocked → alert `Your access is blocked.`, show the status screen. Ineligible → alert `Your account isn't eligible right now.`, status screen.
2. `home` → status screen.
3. `menu:<page>` → video list at that page (clamped to the last page).
4. `v:<id>:<page>` (also accept the old `get:<id>`, page 0):
   - Video not active any more → alert `This video is no longer available.`, refresh the list.
   - In cooldown → alert `⏳ You can get "<title (60)>" again in <N min / H h M min>.`, refresh the list (updates the countdowns).
   - Already sent (re-delivery off) → alert `✅ You've already received "<title (60)>". Check this chat for it.`
   - Available → toast (no alert) `Sending "<title (60)>"…`, deliver that one video (§3, no intro/outro), then
     re-read the member and refresh the list at the same page.
5. `all:<page>` (also accept the old `get:all`, page 0):
   - Nothing available → alert `Nothing new to get right now.`, refresh the list.
   - Otherwise toast `Sending <n> video(s)…`, deliver all available (§3, with intro/outro), refresh the list.
6. Anything else → just answer.

## 6. Screens

Escape `& < >` in every value you put into HTML.

**Not linked** (no member for this Telegram account):
```
To get the <site.name> videos, first verify your trading account on our website and connect this Telegram account.
```
Button: `🌐 Open the website` → `videos.page_url` (only if it's an https URL).

**Status screen** for a linked member (optional greeting line + blank line first):

- Blocked:
  ```
  ⛔ <b>Your access is blocked.</b>

  Your Telegram is linked to <b><label></b>, but this account can’t receive the mentorship videos right now. If you think this is a mistake, please contact support.
  ```
  Button: `💬 Contact support` → `videos.support_url` (https only).
- Not eligible:
  ```
  ⚠️ <b>Not eligible right now.</b>

  Your Telegram is linked to <b><label></b>, but the account doesn’t currently meet the requirements for the mentorship videos. Verify again on the website once it does.
  ```
  Buttons: `🌐 Open the website` (`videos.page_url`), `💬 Contact support`.
- Eligible:
  ```
  ✅ <b>You’re already linked</b> as <b><label></b> and eligible for the mentorship videos.

  Tap below to see the lessons and get them here.
  ```
  Button: `🎬 Get videos` → `menu:0`.

## 7. Bot commands

Set (or merge into the VIP bot's list) the command `videos` → "Get the mentorship videos" with `setMyCommands`.
The old app did this when connecting its webhook. The new admin panel no longer does it.

## 8. What the website does (so the bot doesn't need to)

- Verification (Elefin / XM / CoinSwitch), email codes, Log in with Telegram and linking (`people.telegram_id`), blocking,
  admin sends (`channel='admin'`), bulk sends (`channel='broadcast'`, `broadcasts` table), website deliveries
  (`channel='website'`).
- When the website can't message someone it saves `pending_video_ids` and opens `t.me/<bot>?start=video`. Handling
  that `/start` (§4) is the only link between the two.
- An admin "Send videos now" that hits "bot not started" also saves `pending_video_ids`. §4 covers it the same way.
