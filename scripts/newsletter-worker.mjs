// Newsletter worker: builds and sends the two weekly newsletters (Spaceship → Newsletter).
//
//   npm run newsletter:worker                     run forever (pm2: yash-gupta-newsletter-worker)
//   node scripts/newsletter-worker.mjs --once     one pass and exit
//   node scripts/newsletter-worker.mjs --preview=trades|week [--at=2026-12-27T10:00+05:30] [--out=file.html] [--test-to=a@b.com]
//        build one edition from live data without touching the database (settings are read from it when it's
//        reachable); write the HTML to --out and/or email it to --test-to. Sends to nobody else.
//
// Every minute, for each newsletter switched on:
//   1. Work out its next send time (day + time IST from settings). From `newsletter.preview_hours` before it (and
//      once its data is complete) build the edition: trades from verifiedtrades.thetradercircle.com, the calendar
//      from Forex Factory, headlines from news RSS feeds, commentary from the AI. Store it and email the preview.
//      A source that isn't ready is retried every 15 minutes until the send time passes.
//   2. At send time, snapshot the recipients (members with an email, minus unsubscribes) into
//      newsletter_deliveries and send one by one through the SMTP mailbox, at most `newsletter.daily_limit` in any
//      24 hours. Each delivery is marked sent before the next one, so a restart never emails anyone twice.
// Spaceship can cancel an edition, send it now, or ask for a rebuild (status 'rebuild'); the worker picks those up
// within a minute. It writes `newsletter.worker_heartbeat` every minute, logs to activity_log (source
// 'newsletter') and problems to incidents.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { migrate } from '../lib/schema.mjs';
import { buildEdition, buildTimeFor } from '../lib/newsletter/build.mjs';
import { GRACE_HOURS, KINDS, newsletterConfig } from '../lib/newsletter/config.mjs';
import { classifyError, createTransport, HERO_PATH, newRef, sendEmail, smtpEnvProblems, withPreviewBanner } from '../lib/newsletter/mailer.mjs';
import { HERO_CID } from '../lib/newsletter/render.mjs';
import { countRecipientsSql, recipientsSql, requeueStoppedSql, STOPPED } from '../lib/newsletter/recipients.mjs';
import { SourceError } from '../lib/newsletter/sources.mjs';
import { currentSlot, fmtWhen } from '../lib/newsletter/time.mjs';
import { unsubscribeLinks } from '../lib/newsletter/unsubscribe.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['.env.local', '.env']) if (existsSync(resolve(ROOT, f))) dotenv.config({ path: resolve(ROOT, f), quiet: true });
// SMTP settings read differently from how they look (a password with an unquoted #): named in login-failure incidents
// and in the heartbeat, which Spaceship's setup checklist shows.
const ENV_PROBLEMS = smtpEnvProblems(['.env.local', '.env'].filter((f) => existsSync(resolve(ROOT, f))).map((f) => ({ name: f, text: readFileSync(resolve(ROOT, f), 'utf8') })));
// Incident reasons hold 255 characters: with the hint, the error before it is cut to 90.
const withHint = (text, err, max) => (classifyError(err) === 'auth' && ENV_PROBLEMS.length ? `${text.slice(0, 90)}. ${ENV_PROBLEMS[0]}` : text.slice(0, max));

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
const ONCE = !!args.once;
const PREVIEW = typeof args.preview === 'string' ? args.preview : null;

const HEARTBEAT_KEY = 'newsletter.worker_heartbeat';
const RETRY_BUILD_MIN = 15;
const SMTP_PAUSE_MIN = 15;
const SMTP_LIMIT_PAUSE_MIN = 60; // the mailbox's own daily cap was hit: wait longer before trying again

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[${new Date().toISOString()}]`, ...a);
const dbTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const parseTime = (v) => (v ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${String(v).replace(' ', 'T')}Z`) : null);
const errText = (e) => String(e?.message || e).slice(0, 500);

/* ------------------------------------------------------------------ database */

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASS ?? process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 2,
  waitForConnections: true,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
  maxIdle: 2,
  idleTimeout: 10 * 60_000,
  connectTimeout: 10_000,
  dateStrings: true,
  timezone: 'Z',
  decimalNumbers: true,
  supportBigNumbers: true,
  bigNumberStrings: true,
});

// The remote database host sometimes refuses new connections (see lib/db.ts), so connects are retried.
const RETRYABLE = new Set(['ER_ACCESS_DENIED_ERROR', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST', 'EPIPE']);

async function q(sql, params = []) {
  for (let attempt = 1; ; attempt++) {
    let c;
    try {
      c = await pool.getConnection();
    } catch (e) {
      if (attempt >= 5 || !RETRYABLE.has(e.code)) throw e;
      await sleep(600 * attempt);
      continue;
    }
    try {
      return (await c.query(sql, params))[0];
    } finally {
      c.release();
    }
  }
}

async function getSettings() {
  const list = await q("SELECT `key`, `value` FROM settings WHERE `key` LIKE 'newsletter.%' OR `key` LIKE 'site.%' OR `key` LIKE 'support.ai_%'");
  return Object.fromEntries(list.map((r) => [r.key, r.value ?? '']));
}

const setSetting = (key, value) =>
  q('INSERT INTO settings (`key`, `value`, is_secret, updated_by) VALUES (?, ?, 0, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updated_by = VALUES(updated_by)', [key, value, 'newsletter-worker']);

async function activity(action, summary, details = null, target = null) {
  try {
    await q(`INSERT INTO activity_log (source, action, actor_type, actor_id, target, summary, details) VALUES ('newsletter', ?, 'system', 'newsletter-worker', ?, ?, ?)`, [
      action,
      target,
      String(summary).slice(0, 500),
      details == null ? null : JSON.stringify(details).slice(0, 60_000),
    ]);
  } catch (e) {
    console.error('[activity] could not log:', e.message);
  }
}

/** Same rules as lib/log.ts recordIncident: an identical open incident is counted, not duplicated. */
async function incident({ type, severity = 'error', reason, details = null }) {
  try {
    const d = details == null ? null : JSON.stringify(details).slice(0, 60_000);
    const why = reason ? String(reason).slice(0, 255) : null;
    const bumped = await q(
      `UPDATE incidents SET occurrences = occurrences + 1, last_seen_at = UTC_TIMESTAMP(), details = COALESCE(?, details)
       WHERE status = 'open' AND source = 'newsletter' AND type = ? AND reason <=> ? ORDER BY id DESC LIMIT 1`,
      [d, type, why],
    );
    if (bumped.affectedRows) return;
    await q(`INSERT INTO incidents (source, type, severity, reason, details, last_seen_at) VALUES ('newsletter', ?, ?, ?, ?, UTC_TIMESTAMP())`, [type, severity, why, d]);
  } catch (e) {
    console.error('[incidents] could not record:', e.message);
  }
}

/* ------------------------------------------------------------------ heartbeat */

const beat = { startedAt: new Date().toISOString(), state: 'starting', sending: null, error: null, smtpPausedUntil: null, envProblems: ENV_PROBLEMS };
let beatWriting = Promise.resolve();

function writeBeat(patch = {}) {
  Object.assign(beat, patch);
  beatWriting = beatWriting.then(async () => {
    try {
      await setSetting(HEARTBEAT_KEY, JSON.stringify({ at: new Date().toISOString(), ...beat }));
    } catch (e) {
      console.error('[heartbeat] could not write:', e.message);
    }
  });
  return beatWriting;
}

/* ------------------------------------------------------------------ recipients */

async function countRecipients(cfg) {
  const [r] = await q(countRecipientsSql(cfg));
  return Number(r.n);
}

/* ------------------------------------------------------------------ build */

async function build(kind, at, cfg, s, reason) {
  const slot = dbTime(at);
  await q(
    `INSERT INTO newsletter_editions (kind, scheduled_for, send_at, status, build_attempts) VALUES (?, ?, ?, 'building', 1)
     ON DUPLICATE KEY UPDATE status = 'building', build_attempts = build_attempts + 1, error = NULL`,
    [kind, slot, slot],
  );
  const [row] = await q('SELECT id, send_at FROM newsletter_editions WHERE kind = ? AND scheduled_for = ?', [kind, slot]);
  const label = `${KINDS[kind].label} for ${fmtWhen(at)}`;
  log(`Building ${label} (${reason})`);

  let r;
  try {
    r = await buildEdition(kind, at, cfg);
  } catch (e) {
    const retry = !(e instanceof SourceError) || e.retry;
    const giveUp = !retry || Date.now() > at.getTime() + GRACE_HOURS * 3_600_000;
    await q("UPDATE newsletter_editions SET status = 'failed', error = ?, next_build_at = ? WHERE id = ?", [
      errText(e),
      giveUp ? null : dbTime(new Date(Date.now() + RETRY_BUILD_MIN * 60_000)),
      row.id,
    ]);
    log(`Build failed: ${errText(e)}${giveUp ? '' : ` (retrying in ${RETRY_BUILD_MIN} min)`}`);
    await incident({ type: 'newsletter_build_failed', severity: giveUp ? 'error' : 'warning', reason: `${KINDS[kind].label}: ${errText(e).slice(0, 200)}`, details: { edition: row.id, scheduledFor: at.toISOString(), error: errText(e), source: e.details ?? null } });
    return;
  }

  const notes = r.notes.length ? r.notes.join('\n').slice(0, 2000) : null;
  if (r.skip) {
    await q("UPDATE newsletter_editions SET status = 'skipped', error = ?, notes = ?, data = ?, period_start = ?, period_end = ?, built_at = UTC_TIMESTAMP(), next_build_at = NULL WHERE id = ?", [
      r.skip,
      notes,
      JSON.stringify(r.data),
      r.period.start,
      r.period.end,
      row.id,
    ]);
    log(`Skipped: ${r.skip}`);
    await activity('newsletter.skipped', `${label} skipped: ${r.skip}`, null, `newsletter:${row.id}`);
    return;
  }

  await q(
    `UPDATE newsletter_editions SET status = 'scheduled', subject = ?, preheader = ?, html = ?, text_body = ?, data = ?, notes = ?, error = NULL,
       period_start = ?, period_end = ?, built_at = UTC_TIMESTAMP(), next_build_at = NULL, preview_sent_at = NULL WHERE id = ?`,
    [r.subject.slice(0, 255), r.preheader.slice(0, 255), r.html, r.text, JSON.stringify(r.data), notes, r.period.start, r.period.end, row.id],
  );
  log(`Built: "${r.subject}"${notes ? ` (notes: ${notes.replace(/\n/g, ' | ')})` : ''}`);
  await activity('newsletter.built', `${label} built: ${r.subject}`, { notes: r.notes }, `newsletter:${row.id}`);
  await sendPreview(row.id, cfg);
}

/** Emails the built edition to the preview addresses, with a banner saying when it goes out and to how many. */
async function sendPreview(id, cfg) {
  const [e] = await q('SELECT id, kind, subject, html, text_body, send_at, force_send, notes FROM newsletter_editions WHERE id = ?', [id]);
  if (!e?.html) return;
  if (!cfg.previewEmails.length) {
    log('No preview address set (newsletter.preview_emails or RECIPIENT_EMAIL), preview not sent');
    return;
  }
  const { html, text } = withPreviewBanner({ ...e, send_at: parseTime(e.send_at) }, { cfg, recipients: await countRecipients(cfg) });
  try {
    const transport = getTransport(cfg);
    for (const to of cfg.previewEmails) {
      await sendEmail(transport, { fromName: cfg.fromName, fromEmail: cfg.smtp.user, to, subject: `[Preview] ${e.subject}`, html, text, unsubscribeUrl: `${cfg.siteUrl}/newsletter/unsubscribe?preview=1`, oneClickUrl: null, ref: newRef('preview') });
    }
    await q('UPDATE newsletter_editions SET preview_sent_at = UTC_TIMESTAMP() WHERE id = ?', [id]);
    log(`Preview sent to ${cfg.previewEmails.join(', ')}`);
  } catch (err) {
    log(`Preview failed: ${errText(err)}`);
    await incident({ type: 'newsletter_send_failed', severity: 'warning', reason: `Preview email failed: ${withHint(errText(err), err, 180)}`, details: { edition: id } });
  }
}

/* ------------------------------------------------------------------ send */

let transport = null;
let transportKey = '';
function getTransport(cfg) {
  const key = `${cfg.smtp.host}:${cfg.smtp.port}:${cfg.smtp.user}`;
  if (!transport || key !== transportKey) {
    transport?.close();
    transport = createTransport(cfg.smtp);
    transportKey = key;
  }
  return transport;
}

function resetTransport() {
  transport?.close();
  transport = null;
}

const SESSION_WAIT_MS = 5000;

/** Sends one email; if the server refuses more in this SMTP session, reconnects and tries it once more. */
async function sendReconnecting(cfg, m) {
  try {
    return await sendEmail(getTransport(cfg), m);
  } catch (err) {
    if (classifyError(err) !== 'session') throw err;
    log(`SMTP session limit, reconnecting: ${errText(err)}`);
    resetTransport();
    await sleep(SESSION_WAIT_MS);
    return await sendEmail(getTransport(cfg), m);
  }
}

let smtpPausedUntil = 0;

async function sendDue(e, cfg) {
  if (Date.now() < smtpPausedUntil) return;
  const label = `${KINDS[e.kind]?.label ?? e.kind} #${e.id}`;

  if (e.status === 'scheduled') {
    // Random order: when the daily limit holds some members back to the next day, it isn't always the same ones.
    // An edition stopped part-way and built again: those the Stop left out are queued again.
    const again = await q(requeueStoppedSql(cfg), [STOPPED, e.id]);
    const snap = await q(`INSERT IGNORE INTO newsletter_deliveries (edition_id, person_id, email) SELECT ?, x.person_id, x.email FROM (${recipientsSql(cfg)}) x ORDER BY RAND()`, [e.id]);
    const [{ n }] = await q('SELECT COUNT(*) AS n FROM newsletter_deliveries WHERE edition_id = ?', [e.id]);
    await q("UPDATE newsletter_editions SET status = 'sending', started_at = UTC_TIMESTAMP(), recipients = ? WHERE id = ? AND status = 'scheduled'", [n, e.id]);
    log(`Sending ${label} "${e.subject}" to ${n} recipients (${snap.affectedRows + again.affectedRows} queued)`);
    await activity('newsletter.sending', `${label} started sending to ${n} members`, null, `newsletter:${e.id}`);
  }

  // Anyone who unsubscribed since the snapshot is skipped.
  await q("UPDATE newsletter_deliveries d JOIN newsletter_unsubscribes u ON u.email = d.email SET d.status = 'skipped' WHERE d.edition_id = ? AND d.status = 'queued'", [e.id]);

  const [{ used }] = await q("SELECT COUNT(*) AS used FROM newsletter_deliveries WHERE status = 'sent' AND sent_at > UTC_TIMESTAMP() - INTERVAL 1 DAY");
  const room = cfg.dailyLimit - Number(used);
  const batch = room > 0 ? await q("SELECT id, email FROM newsletter_deliveries WHERE edition_id = ? AND status = 'queued' ORDER BY id LIMIT ?", [e.id, Math.min(room, 500)]) : [];

  if (batch.length) {
    const [full] = await q('SELECT html, text_body, subject FROM newsletter_editions WHERE id = ?', [e.id]);
    const deadline = Date.now() + 50_000;
    for (const d of batch) {
      if (stopping || Date.now() > deadline) break;
      // Cancelled in Spaceship (or unsubscribed) since the batch was read: skip it.
      const [cur] = await q('SELECT d.status, e.status AS edition FROM newsletter_deliveries d JOIN newsletter_editions e ON e.id = d.edition_id WHERE d.id = ?', [d.id]);
      if (cur?.edition !== 'sending') break;
      if (cur.status !== 'queued') continue;
      const links = unsubscribeLinks(cfg.siteUrl, d.email);
      const ref = newRef(`nl${e.id}`);
      try {
        const info = await sendReconnecting(cfg, { fromName: cfg.fromName, fromEmail: cfg.smtp.user, to: d.email, subject: full.subject, html: full.html, text: full.text_body, unsubscribeUrl: links.page, oneClickUrl: links.oneClick, ref });
        await q("UPDATE newsletter_deliveries SET status = 'sent', sent_at = UTC_TIMESTAMP(), attempts = attempts + 1, message_id = ?, error = NULL WHERE id = ?", [info.messageId?.slice(0, 191) ?? null, d.id]);
      } catch (err) {
        // Refused again straight after reconnecting: treated as the mailbox's limit.
        const kind = classifyError(err) === 'session' ? 'limit' : classifyError(err);
        if (kind === 'limit') resetTransport();
        const msg = (err.response || `${err.responseCode ?? err.code ?? ''} ${err.message}`).trim().slice(0, 500); // an SMTP response already starts with its code
        if (kind === 'recipient') {
          await q("UPDATE newsletter_deliveries SET status = 'failed', attempts = attempts + 1, error = ? WHERE id = ?", [msg, d.id]);
        } else {
          // The mailbox's daily cap (other mail from it counts too) resets within a day, so a limit error gets hourly
          // retries for 30 hours before the member is marked failed; other errors get 5 tries. A failed login is the
          // mailbox's problem, not the member's: it doesn't count, and everyone stays queued until it's fixed.
          const maxTries = kind === 'limit' ? 30 : 5;
          const step = kind === 'auth' ? 0 : 1;
          await q("UPDATE newsletter_deliveries SET status = IF(attempts + ? >= ?, 'failed', 'queued'), attempts = attempts + ?, error = ? WHERE id = ?", [step, maxTries, step, msg, d.id]);
          const pauseMin = kind === 'limit' ? SMTP_LIMIT_PAUSE_MIN : SMTP_PAUSE_MIN;
          smtpPausedUntil = Date.now() + pauseMin * 60_000;
          await writeBeat({ smtpPausedUntil: new Date(smtpPausedUntil).toISOString(), error: `SMTP ${kind}: ${msg.slice(0, 200)}` });
          log(`SMTP ${kind} error, pausing sends for ${pauseMin} min: ${msg}`);
          await incident({
            type: 'newsletter_send_failed',
            severity: kind === 'limit' ? 'warning' : 'error',
            reason: `SMTP ${kind === 'auth' ? 'login failed' : kind === 'limit' ? 'daily sending limit reached, retrying hourly' : 'error'}: ${withHint(msg, err, 160)}`,
            details: { edition: e.id, error: msg },
          });
          break;
        }
      }
      await writeBeat({ state: 'sending', sending: { edition: e.id, subject: full.subject } });
      await sleep(cfg.intervalSeconds * 1000);
    }
  }

  const [c] = await q(
    `SELECT SUM(status = 'queued') AS queued, SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed, SUM(status = 'skipped') AS skipped FROM newsletter_deliveries WHERE edition_id = ?`,
    [e.id],
  );
  await q('UPDATE newsletter_editions SET sent_count = ?, failed_count = ? WHERE id = ?', [Number(c.sent || 0), Number(c.failed || 0), e.id]);
  if (Number(c.queued || 0) === 0) {
    // Checked again in the update: failed emails may have been queued again in Spaceship since the count.
    const done = await q(
      `UPDATE newsletter_editions SET status = 'sent', finished_at = UTC_TIMESTAMP()
       WHERE id = ? AND status = 'sending' AND NOT EXISTS (SELECT 1 FROM newsletter_deliveries d WHERE d.edition_id = ? AND d.status = 'queued')`,
      [e.id, e.id],
    );
    if (!done.affectedRows) {
      await writeBeat({ state: 'idle', sending: null });
      return; // cancelled, or more queued, meanwhile
    }
    log(`Finished ${label}: ${c.sent || 0} sent, ${c.failed || 0} failed, ${c.skipped || 0} skipped`);
    await activity('newsletter.sent', `${label} sent to ${c.sent || 0} members (${c.failed || 0} failed, ${c.skipped || 0} skipped)`, null, `newsletter:${e.id}`);
    await writeBeat({ state: 'idle', sending: null, error: null });
  } else if (room <= 0) {
    await writeBeat({ state: 'waiting', sending: { edition: e.id, waitingFor: 'daily limit' } });
  }
}

/* ------------------------------------------------------------------ main loop */

/** One pass: build what's due (or asked for), then send what's due. Returns true while a send is in progress. */
async function pass() {
  const s = await getSettings();
  const cfg = newsletterConfig(s, process.env);
  const now = new Date();

  for (const kind of Object.keys(KINDS)) {
    const k = cfg[kind];
    if (!k.enabled) continue;
    const at = currentSlot(now, k.day, k.time, GRACE_HOURS);
    const [row] = await q('SELECT id, status, next_build_at FROM newsletter_editions WHERE kind = ? AND scheduled_for = ?', [kind, dbTime(at)]);
    if (!row) {
      if (now >= buildTimeFor(kind, at, cfg.previewHours)) await build(kind, at, cfg, s, 'scheduled');
    } else if (row.status === 'failed' && row.next_build_at && now >= parseTime(row.next_build_at)) {
      await build(kind, at, cfg, s, 'retry');
    }
  }

  // Rebuilds asked for in Spaceship (any slot, even if that newsletter is switched off).
  for (const r of await q("SELECT kind, scheduled_for FROM newsletter_editions WHERE status = 'rebuild' ORDER BY id LIMIT 5")) {
    if (KINDS[r.kind]) await build(r.kind, parseTime(r.scheduled_for), cfg, s, 'requested in Spaceship');
  }

  // Only newsletters switched on are sent, unless an admin sent them: "Send now" (force_send 1) or a time picked in
  // Spaceship (force_send 2). An edition already
  // sending finishes even if its newsletter is switched off meanwhile (Cancel stops it). An edition more than
  // GRACE_HOURS past its send time (the worker was stopped) isn't sent on its own, so a stale week ahead never goes
  // out days late: Spaceship shows it as missed, and Send still sends it.
  const on = Object.keys(KINDS).filter((k) => cfg[k].enabled);
  const [due] = await q(
    `SELECT id, kind, status, subject FROM newsletter_editions
     WHERE send_at <= UTC_TIMESTAMP() AND (status = 'sending' OR (status = 'scheduled' AND (force_send = 1 OR ((force_send = 2 OR kind IN (?)) AND send_at > UTC_TIMESTAMP() - INTERVAL ? HOUR))))
     ORDER BY send_at, id LIMIT 1`,
    [on.length ? on : ['-'], GRACE_HOURS],
  );
  if (!due) return false;
  await sendDue(due, cfg);
  const [still] = await q("SELECT COUNT(*) AS n FROM newsletter_deliveries d JOIN newsletter_editions e ON e.id = d.edition_id WHERE e.status = 'sending' AND d.status = 'queued'");
  return Number(still.n) > 0 && Date.now() >= smtpPausedUntil && beat.state !== 'waiting';
}

let stopping = false;

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log(`${signal}: stopping`);
  await writeBeat({ state: 'stopped', sending: null });
  transport?.close();
  await pool.end().catch(() => undefined);
  process.exit(0);
}

async function main() {
  const changes = await migrate(async (sql, params) => await q(sql, params));
  if (changes.length) log(`Database updated: ${changes.join(', ')}`);
  log('Newsletter worker started.');
  for (const p of ENV_PROBLEMS) log(`Warning: ${p}`);
  await writeBeat({ state: 'idle' });
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  for (;;) {
    let busy = false;
    try {
      busy = await pass();
      if (beat.state === 'error' || beat.state === 'starting') await writeBeat({ state: 'idle', error: null });
    } catch (err) {
      console.error('Pass failed:', err);
      await writeBeat({ state: 'error', error: errText(err).slice(0, 300) });
      await incident({ type: 'newsletter_worker_error', reason: errText(err).slice(0, 200), details: { error: String(err.stack || err).slice(0, 4000) } });
      if (ONCE) process.exitCode = 1;
    }
    if (ONCE || stopping) break;
    await sleep(busy ? 1000 : 60_000);
    await writeBeat();
  }
  await writeBeat({ state: 'stopped', sending: null });
  await beatWriting;
  transport?.close();
  await pool.end();
}

/* ------------------------------------------------------------------ --preview (no database writes) */

async function preview() {
  if (!KINDS[PREVIEW]) throw new Error(`--preview must be one of: ${Object.keys(KINDS).join(', ')}`);
  let s = {};
  try {
    s = await getSettings();
  } catch (e) {
    log(`Database not reachable (${e.code || e.message}); using default settings.`);
  }
  const cfg = newsletterConfig(s, process.env);
  const at = typeof args.at === 'string' ? new Date(args.at) : currentSlot(new Date(), cfg[PREVIEW].day, cfg[PREVIEW].time, GRACE_HOURS);
  if (!Number.isFinite(at.getTime())) throw new Error('--at must be a date and time, e.g. 2026-12-27T10:00+05:30');
  log(`Building ${KINDS[PREVIEW].label} for ${fmtWhen(at)}…`);
  const r = await buildEdition(PREVIEW, at, cfg);
  for (const n of r.notes) log(`note: ${n}`);
  if (r.skip) {
    log(`Skipped: ${r.skip}`);
    return;
  }
  log(`Subject:   ${r.subject}`);
  log(`Preheader: ${r.preheader}`);
  log(`HTML ${(Buffer.byteLength(r.html) / 1024).toFixed(1)} KB, text ${r.text.length} chars, period ${r.period.start} → ${r.period.end}`);
  if (typeof args.out === 'string') {
    const file = resolve(args.out);
    writeFileSync(file, r.html.replaceAll(`cid:${HERO_CID}`, pathToFileURL(HERO_PATH).href).replaceAll('%%UNSUBSCRIBE_URL%%', '#unsubscribe').replaceAll('%%REF%%', 'preview'), 'utf8');
    writeFileSync(file.replace(/\.html?$/i, '') + '.txt', r.text, 'utf8');
    log(`Wrote ${file} (+ .txt)`);
  }
  if (typeof args['test-to'] === 'string') {
    const t = createTransport(cfg.smtp);
    const ref = newRef('test');
    const info = await sendEmail(t, { fromName: cfg.fromName, fromEmail: cfg.smtp.user, to: args['test-to'], subject: `[Test] ${r.subject}`, html: r.html, text: r.text, unsubscribeUrl: `${cfg.siteUrl}/newsletter/unsubscribe?preview=1`, oneClickUrl: null, ref });
    t.close();
    log(`Test email sent to ${args['test-to']} (${info.messageId})`);
  }
}

(PREVIEW ? preview() : main())
  .then(async () => {
    if (PREVIEW) await pool.end().catch(() => undefined);
  })
  .catch(async (err) => {
    console.error('Fatal:', err);
    await pool.end().catch(() => undefined);
    process.exit(1);
  });
