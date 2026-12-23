# Newsletters

Members get two weekly emails, **Trade results** and **Week ahead**. The newsletter worker
(`scripts/newsletter-worker.mjs`) builds them from live data, emails a preview to the team, and sends them through
the SMTP mailbox in `.env`. Admins manage them in **Spaceship → Newsletter**. Both newsletters are switched off until
someone switches them on in Spaceship.

## Contents

1. [The two newsletters](#the-two-newsletters)
2. [How an edition goes out](#how-an-edition-goes-out)
3. [Who gets it, and unsubscribing](#who-gets-it-and-unsubscribing)
4. [Sending limits (GoDaddy)](#sending-limits-godaddy)
5. [Spaceship](#spaceship)
6. [Setup](#setup)
7. [Testing](#testing)
8. [Troubleshooting](#troubleshooting)
9. [Files and tables](#files-and-tables)

---

## The two newsletters

| | Trade results | Week ahead |
| --- | --- | --- |
| Default send time | Saturday 10:00 IST | Monday 07:00 IST |
| Covers | The 7 days before the send day | The Monday–Sunday week that starts on the send day or the next Monday |
| Data | The verified trade record at `verifiedtrades.thetradercircle.com/api/data` | Forex Factory's weekly calendar, market news feeds and AI commentary |
| Example subject | *Proof over promises: 24 verified trades, 15–21 Dec* | *The week ahead: Core PCE Price Index, Final GDP and more* |
| Skipped when | No verified trades that week | Never (it goes out without the news section if the feeds fail) |

Both end with the **Traders Marathon** section (next batch date, fee and a button), a risk disclaimer and an
unsubscribe link. The Marathon batch date is hidden once it has passed.

### Trade results

- Trades, wins, losses, break-evens, win rate and profit in US dollars, with a bar chart and a short takeaway.
- **Outcome:** `TP` is a win, `SL` a loss, `BE` break-even. Without a result, the sign of the pips (or R) decides.
- **Win rate** = wins / (wins + losses). Break-evens are left out.
- **Profit** = pips × the channel's pip value per lot × `newsletter.lot_size` (default 1 lot).
- It includes every channel in the verified record. A channel that reports a sync error, or hasn't synced for 6 hours,
  gets a note on the edition (in the preview banner and in Spaceship). The email is still built.

### Week ahead

- **Calendar:** US (USD) events from Forex Factory, in IST. It lists every high-impact event and bank holiday first,
  then medium-impact ones, up to 10 rows. If that gives fewer than 7 rows, it adds selected low-impact releases
  (Durable Goods, Unemployment Claims, Retail Sales, PPI, ISM, JOLTS and the like). It also adds the Deribit
  Bitcoin options expiry (the last Friday of each month at 08:00 UTC, 13:30 IST; quarterly in March, June,
  September and December).
- **In the news:** headlines from the last 4 days from FXStreet, FXEmpire, Investing.com (forex, commodities,
  crypto) and Cointelegraph, kept only when they mention gold, the dollar, Bitcoin, the Fed, inflation, jobs and
  similar topics. Three are picked, usually one each about gold, Bitcoin and the economy.
- **Commentary:** the AI writes the subject, the introduction and two "what to watch" cards, and picks the
  headlines. It uses the support assistant's AIMLAPI key (`support.ai_api_key`, else the `AIMLAPI_KEY` variable)
  and its model, unless `newsletter.ai_model` names another.
- **The AI can't invent numbers.** Each field is checked for plain text, length, and any number that isn't in the
  calendar or the headlines. A field that fails is replaced by standard text. With no key, or if the AI doesn't
  answer, the whole email uses standard text. The edition's notes say what happened.

## How an edition goes out

1. **Build.** `newsletter.preview_hours` (default 3) before the send time, the worker builds the edition, but not
   before its data is complete:
   - Trade results: once the 7-day window has ended (00:20 IST on the send day).
   - Week ahead: once Forex Factory has switched to the new week (Sunday 11:00 IST).

   The worker then emails a **preview** to the preview addresses. A yellow banner says how many members it goes to,
   when, and any notes.
2. **Retry.** If the data isn't ready or a source is down, the edition is marked **Failed** and rebuilt every 15
   minutes until 6 hours after its send time. Each failure raises a *Newsletter build failed* incident.
3. **Send.** At the send time the worker:
   - takes a snapshot of the recipients, in random order;
   - emails them one at a time, `newsletter.send_interval_seconds` apart (default 3);
   - sends at most `newsletter.daily_limit` emails in any 24 hours; the rest wait (see
     [Sending limits](#sending-limits-godaddy)).
4. **Done.** The edition shows **Sent** with how many were sent and how many failed.

Safety rules:

- Each email is marked sent before the next one goes, so restarting the worker never emails anyone twice.
- A newsletter that is switched off is never built or sent automatically. **Build next edition now** and **Send now**
  still work for it.
- If the worker was stopped and an edition is more than 6 hours past its send time, it is not sent automatically, so a
  stale week ahead never arrives days late. Spaceship marks it *Missed its send time*: press **Send now** or **Cancel**.
- Members who unsubscribe after the snapshot are skipped. **Cancel** during a send skips everyone who hasn't had it yet.

Edition statuses in Spaceship:

| Status | Meaning |
| --- | --- |
| Building / Rebuild queued | The worker is building it, or will within a minute |
| Scheduled | Built and previewed, waiting for its send time |
| Sending | Going out (it may be waiting for the daily limit) |
| Sent | Finished. Shows how many were sent and failed |
| Failed | The build failed. Shows the error and the next retry |
| Skipped | Nothing to send (for example no trades that week) |
| Cancelled | Stopped by an admin |

## Who gets it, and unsubscribing

**Recipients** are people in the `people` table whose email:

- looks valid,
- isn't blocked,
- isn't unsubscribed,
- and is verified, while `newsletter.verified_only` is on (the default).

If two profiles share one email, that address gets one copy. Spaceship → Newsletter shows the current count.

**Unsubscribing:**

- **Footer link.** Every email has a personal unsubscribe link in its footer,
  `/newsletter/unsubscribe?e=…&t=…`. It opens a page with an **Unsubscribe** button. Opening the link alone does
  nothing, because mail scanners open links.
- **Mail app button.** Mail apps such as Gmail and Apple Mail may show their own Unsubscribe button. It uses
  one-click unsubscribe (RFC 8058) through `POST /api/newsletter/unsubscribe`.
- **Signed links.** The links are signed with `SESSION_SECRET`, so they can't be edited to unsubscribe someone else.
  **Changing `SESSION_SECRET` breaks the unsubscribe links in emails already sent.**
- **Where it's stored.** Unsubscribed addresses go into `newsletter_unsubscribes` and are never emailed a newsletter
  again. There's no resubscribe button: to add someone back, delete their row.
- **Account emails aren't affected.** Sign-in codes and other account emails still arrive.

## Sending limits (GoDaddy)

The newsletters are sent from a GoDaddy Professional Email mailbox (`smtpout.secureserver.net`).

- **GoDaddy's cap is 500 emails a day per mailbox over SMTP.** Previews, test sends and any mail sent from that
  mailbox through an email app all count toward it.
- **`newsletter.daily_limit` defaults to 480** to leave room for those. The worker counts newsletter emails over a
  rolling 24 hours.
- **Members over the limit get the newsletter the next day.** The order is random each time, so it isn't always the
  same people.
- **What that means with about 500 members:**
  - About 20 get Trade results on Sunday instead of Saturday.
  - For Week ahead, about 40 are late: some around 10:00 on Monday, some on Tuesday morning, because Sunday's
    leftovers still count in the 24-hour window.
  - If fewer than 480 members have a verified email, nobody is late.

When sending fails:

| What happens | What the worker does |
| --- | --- |
| The mailbox refuses for its sending limit ("limit", "quota", "too many", "exceeded") | Pauses an hour. The member stays queued and is retried hourly for up to 30 hours. Raises a warning incident |
| Login fails, or another SMTP or network error | Pauses 15 minutes and tries again, up to 5 times per member. Raises a *Newsletter send failed* incident |
| Bad address, or the recipient's mailbox is full | Marks that member failed and carries on |

If the list grows well past 480, use an email service built for bulk sending. For example, at the time of writing
Resend Pro costs $20 a month and has no daily limit. The worker sends over plain SMTP, so switching needs only a
small change: an SMTP username separate from the From address.

## Spaceship

### Newsletter → Editions (`/spaceship/newsletter`)

- **Tiles:** recipients, newsletter emails sent in the last 24 hours against the daily limit, unsubscribed, editions.
- **Schedule:** per newsletter, whether it's on, the next send and when it will be built, and **Build next edition
  now**. That button builds it right away and emails the preview; it still sends at its usual time.
- **Worker:** online or offline (offline after 3 minutes without a heartbeat), and what it is doing.
- **Setup checklist:** SMTP mailbox, signed unsubscribe links, preview addresses, AI key, and whether the recipients
  fit in the daily limit.
- **Editions,** newest first, with these actions:

| Action | When | What it does |
| --- | --- | --- |
| Preview | Built | Opens the email as members will see it |
| Send test | Scheduled, sending or sent | Emails it now to the preview addresses |
| Send now | Scheduled | Sends it now, even if the newsletter is switched off or missed its time |
| Rebuild | Scheduled, failed, cancelled or skipped | Builds it again from fresh data and emails a new preview |
| Cancel / Stop | Before or during sending | Nobody else gets it |

### Newsletter → Settings (`/spaceship/newsletter/settings`)

| Setting | Default | What it does |
| --- | --- | --- |
| `newsletter.trades_enabled` / `week_enabled` | off | Send each newsletter automatically |
| `newsletter.trades_day` / `trades_time` | `sat` / `10:00` | Trade results send day and time (24-hour IST) |
| `newsletter.week_day` / `week_time` | `mon` / `07:00` | Week ahead send day and time. Forex Factory switches weeks on Sunday at about 10:30 IST, so send after that |
| `newsletter.lot_size` | `1` | Lot size used for the profit figure |
| `newsletter.ai_model` | empty | Model for the commentary. Empty means the support assistant's model |
| `newsletter.marathon_enabled` | on | Show the Traders Marathon section |
| `newsletter.marathon_next_batch` / `marathon_fee` / `marathon_url` | `2027-01-18` / `₹1,00,000 + GST` / Marathon site | Marathon details. An empty fee is hidden |
| `newsletter.preview_hours` | `3` | Build and preview this many hours before sending |
| `newsletter.preview_emails` | empty | Preview addresses, comma-separated. Empty means `RECIPIENT_EMAIL` from `.env` |
| `newsletter.daily_limit` | `480` | Most newsletter emails in any 24 hours |
| `newsletter.send_interval_seconds` | `3` | Pause between two emails |
| `newsletter.verified_only` | on | Only send to verified emails |
| `newsletter.from_name` | `The Trader Circle` | Sender name. The address is `SENDER_EMAIL` |
| `newsletter.site_url` | empty | Website address for links and unsubscribe pages. Empty means `site.public_url`, else `https://thetradercircle.com` |

**Permissions:** `newsletter.manage` (Editions actions) and `newsletter.settings` (Settings). Super admins have both.

## Setup

**1. Server `.env.local`**

| Variable | Value |
| --- | --- |
| `SENDER_EMAIL` | The mailbox address. It is also the From address |
| `EMAIL_PASSWORD` | The mailbox password |
| `SMTP_SERVER` | `smtpout.secureserver.net` |
| `SMTP_PORT` | `465` (SSL) |
| `RECIPIENT_EMAIL` | Default preview address (optional once `newsletter.preview_emails` is set) |
| `SESSION_SECRET` | Already required by the site. It also signs the unsubscribe links |

**2. Spaceship**

1. Set **Settings → API keys → Public website URL** to the live domain. Unsubscribe links and website links in the
   emails are built from it. Alternatively, set `newsletter.site_url`.
2. Optionally, add the AIMLAPI key in **Support → AI & settings** for the AI commentary.
3. In **Newsletter → Settings**, set the preview addresses, check the days, times and Marathon details, and switch
   each newsletter on.

**3. Start the worker (first time only), in the app folder:**

```bash
pm2 start npm --name yash-gupta-newsletter-worker -- run newsletter:worker
pm2 save
```

After that, `./deploy.sh` restarts it. Use `NEWSLETTER_NAME=<pm2 name> ./deploy.sh` if it has another pm2 name.
Run only one copy: two workers would both send the same edition. Spaceship → Newsletter should show the worker as
**Online**. Its log is in `pm2 logs yash-gupta-newsletter-worker`.

## Testing

```bash
# Build one edition from live data and save it as HTML. Writes nothing to the database and emails nobody.
node scripts/newsletter-worker.mjs --preview=trades --out=preview.html
node scripts/newsletter-worker.mjs --preview=week --at=2026-12-21T07:00+05:30 --out=week.html   # a given send time

# Same, and email it to one address (subject starts with [Test])
node scripts/newsletter-worker.mjs --preview=trades --test-to=you@example.com

# One worker pass, then exit
node scripts/newsletter-worker.mjs --once
```

- **On the live site:** press **Build next edition now**, check the preview email, then press **Send test**.
- **Hand-made designs:** the original designs are in `newsletters/2026-12-21-weekly-edge/`.
  `python scripts/newsletter_test.py FILE.html` checks and test-sends one. `--dry-run` writes a cleaned preview and
  sends nothing; `--check-login` only tests the SMTP login.
- **Never run the worker locally against a copy of the live database with the real SMTP settings and a newsletter
  switched on: it would email real members.** To test sending locally, point `SMTP_SERVER` / `SMTP_PORT` at a local
  test SMTP server and use fake addresses (for example `@example.test`).
- **Local dev server returns 500 on every page.** If the logs show a crash in the PostCSS loader (seen with Node 26 on
  Windows), run `npx next dev --webpack` instead of `npm run dev`.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| No preview email | No preview address (`newsletter.preview_emails` or `RECIPIENT_EMAIL`), SMTP not set, or the worker is offline. Check Spaceship → Incidents |
| Week ahead **Failed** with a Forex Factory error | The calendar hasn't switched to the new week yet (Sunday about 10:30 IST), or the feed is rate-limiting. It retries every 15 minutes. Don't fetch the feed repeatedly by hand |
| Notes such as *"GOLD Indicator: the trade record reports a sync error (…)"* | That channel's Google Sheet couldn't sync, so its newer trades are missing from the record and from the email. Fix the sheet |
| Trade results **Skipped** | No verified trades in that 7-day window |
| *"AI commentary is off …"* or *"AI … mentioned numbers not in the sources"* | No AI key, or the AI made up a figure. Standard text was used for that part |
| Stuck on **Sending** | It is waiting for the daily limit, or SMTP is paused after an error. The worker panel and Incidents say which |
| *Missed its send time* | The worker wasn't running at the send time. Press **Send now** or **Cancel** |
| Worker **Offline** | Not running in pm2. Start it as in [Setup](#setup) |

Every email gets a unique Message-ID and a hidden reference, so Gmail doesn't fold repeated parts behind "…".
The emails are about 17–20 KB, well under Gmail's 102 KB clipping limit.

## Files and tables

```
scripts/newsletter-worker.mjs        The worker (pm2), plus --once and --preview for testing
lib/newsletter/config.mjs            Settings and SMTP config, the two newsletters' defaults
lib/newsletter/sources.mjs           Verified trades, Forex Factory calendar, news feeds, BTC expiry dates
lib/newsletter/ai.mjs                Week-ahead commentary and its checks
lib/newsletter/render.mjs            The email HTML (table-based, inline styles) and plain text
lib/newsletter/build.mjs             Builds one edition; when an edition can be built
lib/newsletter/mailer.mjs            SMTP sending (nodemailer), headers, error types
lib/newsletter/recipients.mjs        Who gets it
lib/newsletter/unsubscribe.mjs       Signed unsubscribe links
lib/newsletter/time.mjs              IST dates and schedule maths
lib/newsletter/admin.ts              Spaceship data and actions
app/spaceship/(panel)/newsletter/    Spaceship pages (Editions, Settings) and their server actions
app/api/spaceship/newsletter/[id]/   Admin-only email preview
app/(site)/newsletter/unsubscribe/   Public unsubscribe page
app/api/newsletter/unsubscribe/      Unsubscribe endpoint (page button and one-click)
public/newsletter/hero.png           Week-ahead header image (attached to each week-ahead email)
newsletters/                         The original hand-made designs
scripts/newsletter_test.py           Test sender for a newsletter HTML file
```

| Table | What it holds |
| --- | --- |
| `newsletter_editions` | One row per newsletter per send time: status, subject, the built HTML and text, notes, errors, counts |
| `newsletter_deliveries` | One row per member per edition: queued, sent, failed or skipped, with the error |
| `newsletter_unsubscribes` | Addresses that unsubscribed, and how (`link` or `one_click`) |

The worker logs to `activity_log` (source `newsletter`). Problems become incidents of type
`newsletter_build_failed`, `newsletter_send_failed` or `newsletter_worker_error`.
