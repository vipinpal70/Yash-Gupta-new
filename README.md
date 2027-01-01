# Yash Gupta: website, Spaceship and the 5X Traders bot

One repository and one database for everything around Yash Gupta's trading business:

| Piece | What it is | Runs as |
| --- | --- | --- |
| **Website** | Public site (home, mentorship, community, exclusive videos, cashback, partners, about, legal pages), member login and **My account**, the support widget, all member APIs and the **video delivery bot** webhook | Next.js app (`next start`) |
| **Spaceship** (`/spaceship`) | The admin panel for everything: people, incidents, activity, 5X Traders, exclusive videos, cashback, MTF indicators, support, website content, brokers, API keys, admins | Part of the website |
| **5X Traders community bot** (`5x-traders-community-bot/`) | Telegram bot: verifies broker clients, hands out Discord and Telegram group join links, approves group join requests, syncs Discord members, confirms **Log in with Telegram** | Separate Node process (long polling) |
| **Cashback worker** (`scripts/cashback-worker.mjs`) | Credits Elefin fee cashback to members' wallets once a day | Separate Node process |
| **Newsletter worker** (`scripts/newsletter-worker.mjs`) | Builds and sends the two weekly member newsletters (Trade results, Week ahead) through the SMTP mailbox | Separate Node process |

**Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, framer-motion, three.js, mysql2 (MariaDB 10.11 / MySQL 8), jose, bcryptjs, OpenAI SDK (Ask AI and newsletter commentary through AIMLAPI), nodemailer (newsletters), qrcode, grammY (bot).

---

## Contents

 1. [Requirements](#requirements)
 2. [Local setup](#local-setup)
 3. [Environment variables](#environment-variables)
 4. [First run and Spaceship settings](#first-run-and-spaceship-settings)
 5. [How the products work](#how-the-products-work)
 6. [Database](#database)
 7. [Scripts](#scripts)
 8. [Project layout](#project-layout)
 9. [Deploying to the VPS](#deploying-to-the-vps)
10. [Troubleshooting](#troubleshooting)

---

## Requirements

- **Node.js 20.11 or newer** (22 LTS recommended) and npm.
- **MariaDB 10.11+ or MySQL 8**, with a database and a user that can create tables. The app creates and updates its own tables.
- For the live site: a Linux server with **pm2** and a reverse proxy (nginx / aaPanel) for the domain.
- Accounts and keys, all entered later in Spaceship: Resend (sign-in emails), the Telegram bots (from @BotFather), a Discord application and server, the Elefin / XM partner APIs, CoinSwitch partner login, and optionally an AIMLAPI key for Ask AI.

## Local setup

```bash
git clone https://github.com/partnex-in/yash-gupta-site.git
cd yash-gupta-site

cp .env.example .env.local      # fill in DB_* and SESSION_SECRET (see below)
npm install
npm run db:migrate              # creates the tables (the app also does this on its first query)
npm run dev                     # http://localhost:3000, Spaceship at /spaceship
```

Optional processes, each in its own terminal:

```bash
# 5X Traders community bot
cd 5x-traders-community-bot
npm install
npm run check                   # loads everything, connects to nothing
npm start                       # long polling (stop the server copy first, see Troubleshooting)

# Cashback worker
npm run cashback:worker                          # runs forever
node scripts/cashback-worker.mjs --once          # one cycle
node scripts/cashback-worker.mjs --dry --email=someone@example.com   # what would be credited; writes nothing

# Newsletter worker (see docs/newsletters.md before running it against real data)
node scripts/newsletter-worker.mjs --preview=trades --out=preview.html   # build one edition from live data; writes and sends nothing
npm run newsletter:worker                                               # runs forever
```

Run `npm run build` only to check a production build or before deploying; during development `npx tsc --noEmit` and the dev server are enough.

## Environment variables

Put them in `.env.local` at the repository root. The bot and the worker read the same file (the bot can also have its own `.env`).

| Variable | Required | What it is |
| --- | --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` | yes | The shared database |
| `SESSION_SECRET` | yes | 32+ random characters. Signs admin and member sessions and sign-in codes. Changing it signs everyone out. |
| `DEV_EMAIL` | no | `npm run dev` only: every email (sign-in codes included) goes to this inbox instead of the real recipient. On the live site use **dev email mode** in Spaceship instead. |
| `BROKER_PROXY_URL` | no | Dev machines only: `http://user:pass@host:port` of the proxy on the VPS. Elefin, XM and CoinSwitch only answer the server's IP, so locally every broker request goes through it (`lib/brokerFetch.mjs`). Ignored in production; never set it on the VPS. |
| `AIMLAPI_KEY` | no | Key for Ask AI and the newsletter commentary, if it isn't saved in Spaceship → Support → AI & settings |
| `SENDER_EMAIL`, `EMAIL_PASSWORD`, `SMTP_SERVER`, `SMTP_PORT` | for newsletters | The SMTP mailbox the newsletters are sent from (GoDaddy: `smtpout.secureserver.net`, `465`). `SENDER_EMAIL` is also the From address. Put a password with `#` in double quotes |
| `RECIPIENT_EMAIL` | no | Default address for newsletter previews, if none is set in Spaceship → Newsletter → Settings |
| `SUPPORT_STORAGE_DIR` | no | Where support images are saved. Default `./storage/support` |
| `COMMUNITY_BOT_TOKEN` | no | Bot only: overrides the community bot token saved in Spaceship |
| `COOKIE_SECURE` | no | `0` allows logging in over plain `http://` (e.g. testing on `http://IP:port`). Default: secure cookies in production |
| `APP_ORIGIN` | no | Extra allowed origins for form posts, comma-separated. Not needed when the site is served from one domain |

Everything else (API keys, tokens, texts, rules) lives in the `settings` table and is edited in Spaceship.

## First run and Spaceship settings

1. Open `/spaceship/login`. While no admin exists it offers to create the first account, which becomes the **super admin**. Add more admins later in **Admins** (roles: super, read-only, custom with ticked permissions).
2. Fill in the settings:

| Spaceship page | What to set |
| --- | --- |
| Settings → **API keys** | Public website URL, Resend key and sender (sign-in codes), Telegram Gateway (phone codes), **dev email mode** (all emails go to one test inbox, live site included; an orange bar shows while it's on) |
| Settings → **Brokers** | Elefin / XM API access, CoinSwitch partner login and referral codes, sign-up link per broker |
| 5X Traders → **Settings** / **Setup & status** | Discord app and server, community bot token, private Telegram group, questionnaire, join requirements |
| Exclusive videos → **Settings** | Video delivery bot token and webhook, eligibility, delivery messages |
| Cashback → **Settings** / **Commission rules** | On/off, default rate, rate ladder, minimum payout, payout methods, INR rate, worker schedule |
| Support → **AI & settings** / **FAQs** | Support button on/off, greeting, ticket categories, Ask AI (key, model, system prompt), FAQs |
| Newsletter → **Settings** | Send days and times, preview addresses, daily sending limit, Traders Marathon section; switch each newsletter on |
| Website → **Content** / **Partners** | Homepage text and numbers, announcement banner, partner brokers and prop firms |

## How the products work

### Members and login

- **Email + code.** Members log in with their email and a 6-digit code (`/api/member/email/start` → `/verify`). A new email creates an account. No passwords.
- **Log in with Telegram.** The site creates a one-time request, opens `t.me/<community bot>?start=login_<token>`, the bot asks "Log in?" with Yes / No, and the browser that started it is signed in once approved. Needs the community bot running.
- **Broker accounts unlock products.** From **My account** members connect the accounts they opened under Yash Gupta's partner link: Elefin (email + code), XM (MT5 account ID), CoinSwitch (phone + SMS code + app PIN). Eligibility rules (`eligibility_rules`, edited in Spaceship) are checked across all of a member's accounts.
- **Older data connects itself.** An email signs in as the person whose profile (or Elefin account) uses it; connecting a broker account or Telegram that belongs to an older profile merges it in, but only with strong proof (Elefin email code, CoinSwitch SMS + PIN, or Telegram).
- **Name and phone number are required.** A signed-in member without them gets a "Complete your profile" popup on every website page (except the policies and unsubscribe) until both are saved; it can't be closed, only filled in or logged out of. The phone is typed, not verified (`people.contact_phone`); a number already confirmed in the community bot or CoinSwitch (`people.phone`) counts too.
- **My account** shows products, broker accounts, profile (name and phone, editable) and signed-in devices.
- Everything is logged: user steps, system events and admin changes go to `activity_log`; problems go to `incidents` with the real API request and response.
- **Incidents export.** Spaceship → Incidents → Excel / CSV downloads every incident matching the page's filters, with the person's contact details, the reason and the resolve / ignore note (`/api/spaceship/incidents/export`; needs the "Export people" permission).

### 5X Traders community

The private Discord server and Telegram group. Members join from the **Community** page (Login with Discord; personal Telegram join link that the bot approves) or from the bot itself. Both write to the same tables. Inactive or ineligible members can be removed with **Inactivity cleanup** and can rejoin by verifying again.

### Exclusive videos

The mentorship series, delivered privately by the video delivery bot. Members connect an eligible broker account and Telegram, start the video bot once, then tap **Get** on a lesson (or **Get all**) on `/exclusive`.

### MTF indicators

TradingView access is handled by hand. **Request access** (homepage indicators section, My account) opens a modal for the TradingView username (plus name and phone if the profile lacks them). Eligibility is the same as 5X Traders. Requests appear in **Spaceship → MTF indicators** (nav badge) with **Mark granted / Reject / Mark access removed**. When someone loses 5X Traders access, Spaceship flags "remove indicator access" until it's marked removed.

### Cashback (Elefin)

A member joins on `/cashback` with their connected Elefin account(s). From then on a share of the commission Elefin reports on their trades is credited to their wallet once a day, and they request payouts in USDT (TRC20 / BEP20) once they reach the minimum. They can download a cashback certificate (PNG with a QR code to `/cashback`).

- The rate for an account is its custom rate (Participants → ⋯ → Custom rate), else the highest commission rule the person's lifetime cashback has reached, else `cashback.default_rate`. **The rate is never shown to members**, on the site or by Ask AI.
- Payout requests go to **Cashback → Payouts**: mark paid (with a transaction reference) or reject (with or without refund). Members can cancel until it's paid.
- **Worker:** every few minutes it checks the accounts that are due (default every 24 h, or **Sync now**), pulls trades from Elefin for each MT5 login, and credits commission × rate in one transaction while moving the window forward. A failed request leaves the window as it was, so nothing is lost or paid twice. It writes a heartbeat, logs to `activity_log` (source `cashback`) and records failures as incidents.

### Support (widget, tickets, Ask AI)

A self-hosted support system with no outside ticket service.

- A floating blue **support button** sits on every site page. It can be dragged anywhere and snaps to the nearest side; the spot is remembered per browser. It opens a panel (full screen on phones) with **Home**, **Ask AI**, **My Tickets** and **Help**. Members must be logged in; logged-out visitors are sent to log in and come back with the panel open (`?support=1`). Any page can open it with `openSupport()` or `<SupportButton>` (`components/support/`).
- **Tickets** are answered by the team only. Members pick a category, describe the issue and paste, drop or attach images. In **Spaceship → Support → Tickets** (nav badge = tickets waiting) each ticket opens in a modal: reply with text and pasted images, close or reopen. A member's reply reopens a closed ticket.
- **Images** (PNG, JPEG, WebP, GIF, checked by their first bytes, 8 MB max, 6 per message) are saved on the server's disk under `storage/support` (never in `/public`) and served only to their owner and to admins. **Keep the** `storage/` **folder when deploying.**
- **Ask AI** is a separate chat. It uses the OpenAI SDK pointed at AIMLAPI (address, model and key in **Support → AI & settings**, or `AIMLAPI_KEY`). Each request sends the system prompt, live facts from the database (partners and codes, programs, cashback minimum and payout methods), the published FAQs and a short summary of the member's own account; attached images go to the model too. Every question and answer is saved and readable in **Support → AI chats**. When the AI ends a reply with `[HANDOFF]`, the widget offers **Raise a ticket with the team**, prefilled with the question. Limit: `support.ai_max_replies` questions per member per hour.
- **System prompt:** the default is `support/system-prompt.txt` (in the repo, outside `/public`, never served). Edit it live in **AI & settings**; an edited prompt is stored in the database, and **Restore default** goes back to the file. **Test the connection** checks the key and model.
- **FAQs:** **Support → FAQs** (Add FAQ, ⋯ Edit / Delete). Published FAQs show in the widget and are given to the AI.

### Mentorship programs

The `/mentorship` page shows four formats (Marathon, Circle, Villa, 1-on-1 online or offline). All of its text is in `lib/programs.ts`. Set a program's `href` to send its button to a booking or enquiry link; while it is empty, the button opens a support ticket with the subject "Mentorship". `comingSoon: true` disables the button.

### Partners

Partner brokers and prop firms are edited in **Website → Partners**. Their "Open account" links go through `/go/<id>`, so every click is counted.

### Newsletters

Two weekly emails to members: **Trade results** (the previous Monday–Sunday week's verified trades, Tuesday 10:00 IST by default) and **Week ahead** (the current week's US events from Forex Factory, market headlines and AI commentary, Monday 07:00 IST). The newsletter worker builds each edition from live data, emails a preview to the team a few hours before, and sends it at its time unless an admin cancels it in **Spaceship → Newsletter**. It sends through the SMTP mailbox in `.env` within a daily limit (GoDaddy allows 500 a day). Every email has a signed unsubscribe link and one-click unsubscribe. Both newsletters are off until switched on. Full guide: [docs/newsletters.md](docs/newsletters.md).

## Database

`lib/schema.mjs` declares every table. `migrate()` (run by `npm run db:migrate`, by the app on its first query and by the bot on start) creates missing tables, columns and indexes and inserts missing default settings. It never drops or changes existing columns, so the website, the bot and the worker can all run it safely.

| Group | Tables |
| --- | --- |
| Admin | `admins`, `admin_login_attempts`, `settings` |
| People | `people` (one row per human across products), `broker_accounts`, `product_access` (`vip` = 5X Traders, `videos`), `verification_checks`, `eligibility_rules` |
| Members | `member_sessions`, `telegram_logins`, `otp_codes` |
| 5X Traders | `vip_bot_sessions`, `discord_oauth_states`, `discord_members`, `channel_members`, `bot_chats` |
| Broker caches | `elefin_clients`, `cs_leads`, `sync_runs` |
| Exclusive videos | `videos`, `video_deliveries`, `broadcasts`, `email_log` |
| Cashback | `cashback_participants`, `cashback_wallets`, `cashback_transactions`, `cashback_rules`, `cashback_withdrawals` |
| MTF indicators | `indicator_requests` |
| Support | `support_tickets`, `support_messages`, `support_attachments`, `support_faqs`, `support_ai_chats`, `support_ai_messages` |
| Website | `partners`, `partner_clicks` |
| Newsletters | `newsletter_editions`, `newsletter_deliveries`, `newsletter_unsubscribes` |
| Logs | `incidents`, `activity_log` |

All times are stored in UTC.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server (`npm start -- -p 3050` for another port) |
| `npm run db:migrate` | Create or update the tables |
| `npm run db:import-legacy` | Migrates the two older apps (`../tg-discord-automation`, `../exclusive-video`) into the shared database. Preview by default; `-- --apply` writes, \`--only=vip |
| `npm run cashback:worker` | Cashback worker (`--once`, `--dry --email=…`) |
| `npm run newsletter:worker` | Newsletter worker (`--once`; `--preview=trades\|week --out=file.html --test-to=…` builds one edition without touching the database) |
| `cd 5x-traders-community-bot && npm start` | Community bot (`npm run check` = dry run) |

## Project layout

```
app/(site)/                  Public website: home, community, exclusive, cashback, partners, account, legal pages
app/(auth)/login/            Member login (email code, Telegram)
app/spaceship/               Spaceship: login, (panel)/… pages, @modal detail modals, server actions
app/api/member/              Login, broker connect, profile, sessions, indicators, Log in with Telegram
app/api/community/           Discord and Telegram group joining
app/api/videos/              Exclusive videos (list, deliver)
app/api/cashback/            Join, payout request / cancel, certificate
app/api/support/             Support: state, tickets, uploads, files, Ask AI
app/api/bot/webhook/         Video delivery bot webhook
components/site/             Website sections, header, footer, legal page layout, scroll animations (Reveal)
components/member/           Login flow, broker connect, account pieces
components/support/          Support widget, openSupport(), SupportButton
components/spaceship/        Spaceship kit: Nav, PageBar, Modal, DetailModal, RowMenu, EditDeleteMenu, SettingsForm…
lib/schema.mjs               The database schema and migrate()
lib/db.ts                    Connection pool, query helpers, auto-migrate
lib/member/                  Sessions, login, eligibility, Telegram login, merges
lib/brokers/                 Elefin, XM, CoinSwitch clients
lib/community/, lib/vip/     5X Traders logic
lib/videos/                  Exclusive videos and delivery
lib/cashback/                Cashback config, ledger, member and admin actions
lib/support/                 Support: tickets, files, Ask AI, config
lib/newsletter/              Newsletters: data sources, AI commentary, email HTML, SMTP sending, unsubscribe links
lib/programs.ts              Mentorship programs
support/system-prompt.txt    Default Ask AI system prompt (private)
scripts/                     migrate, legacy import, cashback worker, newsletter worker and test sender
newsletters/                 The original hand-made newsletter designs
5x-traders-community-bot/    The community bot (grammY); shares lib/schema.mjs and the database
storage/                     Support uploads (created at runtime, not in git)
docs/                        Notes on the bot rewrite; the newsletters guide (docs/newsletters.md)
```

## Deploying to the VPS

Production runs on the VPS in `/www/wwwroot/under-partnex/yash` with four pm2 processes. The domain (`yash.partnex.in`) is proxied by nginx / aaPanel to port 3050.

| pm2 name | Command |
| --- | --- |
| `yash-gupta-site` | `npm start -- -p 3050` |
| `yash-5x-traders-bot` | `npm start` in `5x-traders-community-bot/` |
| `yash-cashback-worker` | `npm run cashback:worker` |
| `yash-gupta-newsletter-worker` | `npm run newsletter:worker` |

### First time

```bash
git clone https://github.com/partnex-in/yash-gupta-site.git /www/wwwroot/under-partnex/yash
cd /www/wwwroot/under-partnex/yash
cp .env.example .env.local && chmod 600 .env.local     # DB_* and SESSION_SECRET; leave BROKER_PROXY_URL empty
npm ci && npm run build
(cd 5x-traders-community-bot && npm ci)
pm2 start npm --name yash-gupta-site -- start -- -p 3050
pm2 start npm --name yash-5x-traders-bot --cwd 5x-traders-community-bot -- start
pm2 start npm --name yash-cashback-worker -- run cashback:worker
pm2 start npm --name yash-gupta-newsletter-worker -- run newsletter:worker
pm2 save
```

Then in Spaceship:

1. Settings → API keys → **Public website URL** = `https://yash.partnex.in`.
2. Exclusive videos → Settings → video delivery bot → **Connect webhook**.
3. 5X Traders → Settings → Discord: add `https://yash.partnex.in/api/community/discord/callback` to the Discord app's OAuth2 redirects.

### Updates

For the `yash-gupta-new` website (port 4002), run `./deploy.sh` in its folder: it pulls, installs (the bot's packages too), builds, restarts the site and checks it answers, restarts the community bot, the cashback worker and the newsletter worker, and reloads nginx. The bot and the workers are restarted only if pm2 runs them from that folder (pm2 names `5x-traders-community-bot`, `yash-gupta-cashback-worker` and `yash-gupta-newsletter-worker`; others with `BOT_NAME=… WORKER_NAME=… NEWSLETTER_NAME=… ./deploy.sh`). Otherwise the script warns and leaves them alone, and never starts a second copy.

For the setup above, by hand:

```bash
cd /www/wwwroot/under-partnex/yash
git pull                                   # or fetch a git bundle if the server can't reach GitHub
npm ci && npm run build                    # root npm ci first: the bot and the worker use packages from the root
(cd 5x-traders-community-bot && npm ci)
pm2 restart yash-gupta-site yash-5x-traders-bot yash-cashback-worker yash-gupta-newsletter-worker
```

If the server can't pull from GitHub, deploy with a bundle from a machine that can:

```bash
git bundle create update.bundle <server-commit>..main
scp update.bundle server:/tmp/
# on the server, in the app folder:
git fetch /tmp/update.bundle main && git merge --ff-only FETCH_HEAD
```

Never delete `storage/` or `.env.local` on the server.

## Troubleshooting

- **Only one copy of the community bot per token.** Telegram allows a single long-polling client, so stop the server copy (`pm2 stop yash-5x-traders-bot`) before running the bot locally, and start it again afterwards.
- **Broker checks fail locally** (timeouts or "not allowed"): the broker APIs only answer the server's IP. Set `BROKER_PROXY_URL` in your local `.env.local`.
- **No sign-in emails:** check the Resend key and sender in Spaceship → API keys, and whether **dev email mode** is on (it sends every email to the dev inbox).
- **Random "Access denied" or timeouts from the database:** the pool retries; if it persists, check the database server and its connection limits.
- **Dev server shows "… is not a function" after editing a file:** restart `npm run dev` (stale module cache).
- **Ask AI says it's offline:** turn it on and add the key in Support → AI & settings, then use **Test the connection**. Failures are listed in Incidents as "Support AI failed".