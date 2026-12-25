import "server-only";
import { exec, one, parseJson, rows, scalar } from "../db";
import { logAdmin } from "../log";
import { getSetting, getSettings } from "../settings";
import { buildTimeFor, periodFor } from "./build.mjs";
import { GRACE_HOURS, KINDS, newsletterConfig, parseAddresses } from "./config.mjs";
import { classifyError, createTransport, newRef, sendEmail, withPreviewBanner } from "./mailer.mjs";
import { countRecipientsSql, recipientsSql, requeueStoppedSql, STOPPED } from "./recipients.mjs";
import { tradeWindowFor, weekStartFor } from "./sources.mjs";
import { addDays, currentSlot, dayOfWeek, fmtDay, fmtRange, fmtWhen, fromIst, istDate } from "./time.mjs";

/*
 * Spaceship → Newsletter. The worker (scripts/newsletter-worker.mjs) builds and sends; Spaceship reads its tables
 * and asks it to do things by changing an edition's row (status 'rebuild', send_at = now, status 'cancelled'),
 * which it picks up within a minute.
 */

export type Kind = keyof typeof KINDS;
export const KIND_LABEL: Record<string, string> = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label]));
export { GRACE_HOURS }; // a scheduled edition later than this isn't sent automatically (the worker uses the same)
export const MAX_TEST_ADDRESSES = 5;

export class NewsletterAdminError extends Error {}

export type Edition = {
  id: number;
  kind: Kind;
  scheduled_for: string;
  send_at: string;
  status: string;
  period_start: string | null;
  period_end: string | null;
  subject: string | null;
  notes: string | null;
  error: string | null;
  build_attempts: number;
  next_build_at: string | null;
  built_at: string | null;
  preview_sent_at: string | null;
  recipients: number;
  sent_count: number;
  failed_count: number;
  started_at: string | null;
  finished_at: string | null;
  changed_by: string | null;
  force_send: number;
  stopped_count: number; // members a Stop left without it
};

export const listEditions = (limit = 40) =>
  rows<Edition>(
    `SELECT id, kind, scheduled_for, send_at, status, period_start, period_end, subject, notes, error, build_attempts, next_build_at, built_at,
            preview_sent_at, recipients, sent_count, failed_count, started_at, finished_at, changed_by, force_send,
            (SELECT COUNT(*) FROM newsletter_deliveries d WHERE d.edition_id = newsletter_editions.id AND d.status = 'skipped' AND d.error = ?) AS stopped_count
     FROM newsletter_editions ORDER BY scheduled_for DESC, id DESC LIMIT ?`,
    [STOPPED, limit],
  );

export const getEditionHtml = (id: number) => one<{ id: number; subject: string | null; html: string | null }>("SELECT id, subject, html FROM newsletter_editions WHERE id = ?", [id]);

/** envProblems: SMTP settings in the server's .env files read differently from how they look (from the worker). */
export type WorkerBeat = { at: string | null; online: boolean; state: string; error: string | null; smtpPausedUntil: string | null; sending: { edition: number; subject?: string; waitingFor?: string } | null; envProblems: string[] };

export async function getWorkerBeat(): Promise<WorkerBeat> {
  const raw = parseJson<Partial<WorkerBeat> & { at?: string } | null>(await getSetting("newsletter.worker_heartbeat").catch(() => ""), null);
  const t = raw?.at ? Date.parse(raw.at) : NaN;
  return {
    at: Number.isFinite(t) ? new Date(t).toISOString() : null,
    online: Number.isFinite(t) && Date.now() - t < 3 * 60_000 && raw?.state !== "stopped",
    state: raw?.state ?? "unknown",
    error: raw?.error ?? null,
    smtpPausedUntil: raw?.smtpPausedUntil ?? null,
    sending: raw?.sending ?? null,
    envProblems: Array.isArray(raw?.envProblems) ? raw.envProblems.filter((x): x is string => typeof x === "string").slice(0, 4) : [],
  };
}

/** Schedules, recipients and sending room for the overview page. */
export async function getOverview() {
  const s = await getSettings();
  const cfg = newsletterConfig(s, process.env);
  const now = new Date();
  const [recipients, unsubscribed, sentToday, failed] = await Promise.all([
    scalar(countRecipientsSql(cfg)),
    scalar("SELECT COUNT(*) FROM newsletter_unsubscribes"),
    scalar("SELECT COUNT(*) FROM newsletter_deliveries WHERE status = 'sent' AND sent_at > UTC_TIMESTAMP() - INTERVAL 1 DAY"),
    scalar("SELECT COUNT(*) FROM newsletter_deliveries WHERE status = 'failed'"),
  ]);
  const kinds = (Object.keys(KINDS) as Kind[]).map((kind) => {
    const k = cfg[kind];
    const at = currentSlot(now, k.day, k.time, GRACE_HOURS);
    const p = periodFor(kind, at);
    return { kind, label: KINDS[kind].label, enabled: k.enabled, nextSend: at.toISOString(), buildAt: buildTimeFor(kind, at, cfg.previewHours).toISOString(), covers: fmtRange(p.start, p.end) };
  });
  return {
    kinds,
    recipients,
    unsubscribed,
    sentToday,
    failed,
    dailyLimit: cfg.dailyLimit,
    previewEmails: cfg.previewEmails,
    smtpReady: cfg.smtp.ready,
    smtpUser: cfg.smtp.user,
    aiReady: !!cfg.ai.apiKey,
    aiModel: cfg.ai.model,
    unsubscribeReady: (process.env.SESSION_SECRET || "").length >= 16,
  };
}

/* ------------------------------------------------------------------ actions (permissions checked in actions.ts) */

async function edition(id: number) {
  const e = await one<Edition>("SELECT id, kind, status, subject, scheduled_for FROM newsletter_editions WHERE id = ?", [id]);
  if (!e) throw new NewsletterAdminError("That edition doesn’t exist.");
  return e;
}

const label = (e: Pick<Edition, "id" | "kind">) => `${KIND_LABEL[e.kind] ?? e.kind} #${e.id}`;

/** Stops an edition: before it's sent, or part-way (whoever hasn't had it yet won't get it). */
export async function cancelEdition(admin: { username: string }, id: number) {
  const e = await edition(id);
  if (!["building", "scheduled", "failed", "rebuild", "sending"].includes(e.status)) throw new NewsletterAdminError(`It can’t be cancelled: it’s ${e.status}.`);
  await exec("UPDATE newsletter_editions SET status = 'cancelled', next_build_at = NULL, force_send = 0, changed_by = ? WHERE id = ?", [admin.username, id]);
  await exec("UPDATE newsletter_deliveries SET status = 'skipped', error = ? WHERE edition_id = ? AND status = 'queued'", [STOPPED, id]);
  await logAdmin(admin, "newsletter_cancelled", `Cancelled ${label(e)}${e.status === "sending" ? " part-way through sending" : ""}`, { target: `newsletter:${id}` });
}

/** Sends a built edition now (also when its newsletter is switched off). */
export async function sendNow(admin: { username: string }, id: number) {
  const e = await edition(id);
  if (e.status !== "scheduled") throw new NewsletterAdminError(`Only a built, scheduled edition can be sent now (this one is ${e.status}).`);
  const r = await exec("UPDATE newsletter_editions SET send_at = UTC_TIMESTAMP(), force_send = 1, changed_by = ? WHERE id = ? AND status = 'scheduled'", [admin.username, id]);
  if (!r.affectedRows) throw new NewsletterAdminError("It has just changed: reload the page and look again.");
  await logAdmin(admin, "newsletter_send_now", `Sent ${label(e)} now: ${e.subject ?? ""}`, { target: `newsletter:${id}` });
}

/**
 * Sends an edition to the members a Stop left out, as it was last built. Those who got it already don't get it again,
 * and those who can't get newsletters any more (unsubscribed, blocked) stay out.
 */
export async function sendToRest(admin: { username: string }, id: number) {
  const e = await edition(id);
  if (!["sent", "cancelled"].includes(e.status) || !e.subject) throw new NewsletterAdminError(`Only an edition that was stopped part-way can be finished (this one is ${stateOf(e.status)}).`);
  // The deliveries first, then the edition: the worker only closes an edition that has nothing queued.
  const queued = (await exec(requeueStoppedSql(newsletterConfig(await getSettings(), process.env)), [STOPPED, id])).affectedRows;
  if (!queued) throw new NewsletterAdminError("Nobody is left to send it to.");
  const r = await exec("UPDATE newsletter_editions SET status = 'sending', send_at = LEAST(send_at, UTC_TIMESTAMP()), finished_at = NULL, changed_by = ? WHERE id = ? AND status IN ('sent', 'cancelled')", [admin.username, id]);
  if (!r.affectedRows) throw new NewsletterAdminError("It has just changed: reload the page and look again.");
  await logAdmin(admin, "newsletter_send_rest", `Sending ${label(e)} to ${queued} member${queued === 1 ? "" : "s"} a stop had left out`, { target: `newsletter:${id}` });
  return queued;
}

export const MAX_SCHEDULE_DAYS = 30;

/** Sets when a built edition goes out ("YYYY-MM-DDTHH:MM", IST), also when its newsletter is switched off or its time has passed. */
export async function scheduleSend(admin: { username: string }, id: number, istTime: string) {
  const m = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(istTime);
  const at = m ? fromIst(m[1], `${m[2]}:${m[3]}`) : null;
  if (!m || !at || !Number.isFinite(at.getTime()) || istDate(at) !== m[1]) throw new NewsletterAdminError("Pick a date and time.");
  if (at.getTime() <= Date.now()) throw new NewsletterAdminError("That time has passed. Pick a later one, or send it now.");
  if (at.getTime() > Date.now() + MAX_SCHEDULE_DAYS * 86_400_000) throw new NewsletterAdminError(`Pick a time within ${MAX_SCHEDULE_DAYS} days.`);
  const e = await edition(id);
  if (e.status !== "scheduled") throw new NewsletterAdminError(`Only a built edition that hasn’t gone out can be scheduled (this one is ${e.status}).`);
  const r = await exec("UPDATE newsletter_editions SET send_at = ?, force_send = 2, changed_by = ? WHERE id = ? AND status = 'scheduled'", [dbTime(at), admin.username, id]);
  if (!r.affectedRows) throw new NewsletterAdminError("It has just changed: reload the page and look again.");
  await logAdmin(admin, "newsletter_scheduled", `Set ${label(e)} to go out ${fmtWhen(at)}: ${e.subject ?? ""}`, { target: `newsletter:${id}` });
  return at;
}

const REBUILDABLE = ["scheduled", "failed", "cancelled", "skipped"];
const STATE: Record<string, string> = { rebuild: "queued to build", building: "being built", sending: "being sent", sent: "sent" };
const stateOf = (status: string) => STATE[status] ?? status;
const dbTime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");

/**
 * Asks the worker to build the edition for one send slot (a new row, or the existing one again). A rebuilt edition
 * goes back to its own send time: Send now pressed before doesn't carry over. A later time picked in the Send dialog does.
 */
async function requestBuild(admin: { username: string }, kind: Kind, slot: string, what: string) {
  const existing = await one<{ id: number; status: string }>("SELECT id, status FROM newsletter_editions WHERE kind = ? AND scheduled_for = ?", [kind, slot]);
  if (existing && !REBUILDABLE.includes(existing.status)) throw new NewsletterAdminError(`${what} is already ${stateOf(existing.status)}.`);
  if (existing)
    await exec(`UPDATE newsletter_editions SET status = 'rebuild', force_send = IF(force_send = 2 AND send_at > UTC_TIMESTAMP(), 2, 0), send_at = IF(force_send = 2, send_at, scheduled_for), changed_by = ? WHERE id = ? AND status IN (${REBUILDABLE.map(() => "?").join(", ")})`, [
      admin.username,
      existing.id,
      ...REBUILDABLE,
    ]);
  else await exec("INSERT IGNORE INTO newsletter_editions (kind, scheduled_for, send_at, status, changed_by) VALUES (?, ?, ?, 'rebuild', ?)", [kind, slot, slot, admin.username]);
}

/** Builds an edition again from fresh data (and emails a new preview). */
export async function rebuildEdition(admin: { username: string }, id: number) {
  const e = await edition(id);
  if (!REBUILDABLE.includes(e.status)) throw new NewsletterAdminError(`It can’t be rebuilt: it’s ${e.status}.`);
  await requestBuild(admin, e.kind, e.scheduled_for, "It");
  await logAdmin(admin, "newsletter_rebuild", `Asked to rebuild ${label(e)}`, { target: `newsletter:${id}` });
}

/** Builds the next edition of a newsletter now, ahead of its usual build time (it still sends at its time). */
export async function buildNext(admin: { username: string }, kind: string) {
  if (!(kind in KINDS)) throw new NewsletterAdminError("Unknown newsletter.");
  const cfg = newsletterConfig(await getSettings(), process.env);
  const k = cfg[kind as Kind];
  await requestBuild(admin, kind as Kind, dbTime(currentSlot(new Date(), k.day, k.time, GRACE_HOURS)), "The next edition");
  await logAdmin(admin, "newsletter_build", `Asked to build the next ${KIND_LABEL[kind]} edition`, { target: `newsletter:${kind}` });
}

/* ------------------------------------------------------------------ earlier editions */

export type PastOption = { value: string; kind: Kind; slot: string; label: string; status: string | null; disabled: boolean };

const PAST_TRADE_WEEKS = 12;
const BUSY = ["building", "rebuild", "sending", "sent"];

/** The Monday of the week in Forex Factory's feed: it holds one New York Sunday–Saturday week. */
function forexFactoryWeek(now: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map((x) => [x.type, x.value]));
  const ny = `${p.year}-${p.month}-${p.day}`;
  return addDays(ny, 1 - dayOfWeek(ny));
}

/**
 * Editions that can still be built for an earlier slot than the next one: trade results for the last
 * PAST_TRADE_WEEKS weeks (the trade record keeps its history), and the week ahead only for the week now under way,
 * since Forex Factory's feed only holds the current week. Each is built from that week's data and emailed as a
 * preview; it's never sent on its own (its send time is long past), only with Send.
 */
export async function pastOptions(): Promise<PastOption[]> {
  const cfg = newsletterConfig(await getSettings(), process.env);
  const now = new Date();
  const slots: { kind: Kind; at: Date; period: string; suffix?: string }[] = [];

  const w = cfg.week;
  const lastWeek = new Date(currentSlot(now, w.day, w.time, GRACE_HOURS).getTime() - 7 * 86_400_000);
  const ws = weekStartFor(lastWeek);
  if (ws === forexFactoryWeek(now)) slots.push({ kind: "week", at: lastWeek, period: fmtRange(ws, addDays(ws, 6)), suffix: "this week" });

  const t = cfg.trades;
  const next = currentSlot(now, t.day, t.time, GRACE_HOURS);
  for (let i = 1; i <= PAST_TRADE_WEEKS; i++) {
    const at = new Date(next.getTime() - i * 7 * 86_400_000);
    const tw = tradeWindowFor(at);
    slots.push({ kind: "trades", at, period: fmtRange(tw.from, tw.to), suffix: `for ${fmtDay(istDate(at))}` });
  }

  const keys = slots.map((x) => dbTime(x.at));
  const have = await rows<{ kind: Kind; scheduled_for: string; status: string }>(
    `SELECT kind, scheduled_for, status FROM newsletter_editions WHERE scheduled_for IN (${keys.map(() => "?").join(", ")})`,
    keys,
  );
  return slots.map((x) => {
    const slot = dbTime(x.at);
    const status = have.find((h) => h.kind === x.kind && h.scheduled_for.slice(0, 19) === slot)?.status ?? null;
    const state = !status ? "" : status === "sent" ? "already sent" : status === "scheduled" ? "built already" : BUSY.includes(status) ? `${status === "rebuild" ? "building" : status} now` : status;
    return {
      value: `${x.kind}@${x.at.toISOString()}`,
      kind: x.kind,
      slot,
      label: `${KIND_LABEL[x.kind]} · ${x.period}${x.suffix ? ` (${x.suffix})` : ""}${state ? ` · ${state}` : ""}`,
      status,
      disabled: !!status && BUSY.includes(status),
    };
  });
}

/** Builds one of pastOptions() (it isn't sent until someone presses Send on it). */
export async function buildPast(admin: { username: string }, value: string) {
  const opt = (await pastOptions()).find((o) => o.value === value);
  if (!opt) throw new NewsletterAdminError("That week can’t be built any more. Pick one from the list.");
  if (opt.disabled) throw new NewsletterAdminError(`That edition is already ${stateOf(opt.status!)}.`);
  await requestBuild(admin, opt.kind, opt.slot, "That edition");
  await logAdmin(admin, "newsletter_build", `Asked to build an earlier edition: ${opt.label}`, { target: `newsletter:${opt.kind}` });
  return opt;
}

/* ------------------------------------------------------------------ test emails */

type Built = { id: number; kind: Kind; status: string; subject: string | null; html: string | null; text_body: string | null; send_at: string; force_send: number; notes: string | null };

async function built(id: number) {
  const e = await one<Built>("SELECT id, kind, status, subject, html, text_body, send_at, force_send, notes FROM newsletter_editions WHERE id = ?", [id]);
  if (!e?.html) throw new NewsletterAdminError("That edition hasn’t been built yet.");
  return e;
}

async function deliver(cfg: ReturnType<typeof newsletterConfig>, list: string[], subject: string, html: string, text: string, prefix: string) {
  if (!cfg.smtp.ready) throw new NewsletterAdminError("SMTP isn’t set up on the server (SENDER_EMAIL, EMAIL_PASSWORD, SMTP_SERVER, SMTP_PORT).");
  const transport = createTransport(cfg.smtp);
  const sent: string[] = [];
  try {
    for (const to of list) {
      await sendEmail(transport, { fromName: cfg.fromName, fromEmail: cfg.smtp.user, to, subject, html, text, unsubscribeUrl: `${cfg.siteUrl}/newsletter/unsubscribe?preview=1`, oneClickUrl: null, ref: newRef(prefix) });
      sent.push(to);
    }
  } catch (err) {
    const hint = classifyError(err) === "auth" ? (await getWorkerBeat()).envProblems[0] : undefined;
    const why = `${`${(err as { response?: string }).response || (err as Error).message}`.slice(0, 200)}${hint ? `. ${hint}` : ""}`;
    throw new NewsletterAdminError(sent.length ? `Sent to ${sent.join(", ")}, then failed: ${why}` : `Sending failed: ${why}`);
  } finally {
    transport.close();
  }
}

/** Emails a built edition exactly as members get it ("[Test]" in the subject) to up to MAX_TEST_ADDRESSES addresses. */
export async function sendTest(admin: { username: string }, id: number, to: string) {
  const e = await built(id);
  const { valid, invalid } = parseAddresses(to);
  if (invalid.length) throw new NewsletterAdminError(`“${invalid[0].slice(0, 80)}” isn’t an email address.`);
  if (!valid.length) throw new NewsletterAdminError("Enter an email address to send the test to.");
  if (valid.length > MAX_TEST_ADDRESSES) throw new NewsletterAdminError(`Up to ${MAX_TEST_ADDRESSES} addresses at a time.`);
  const cfg = newsletterConfig(await getSettings(), process.env);
  await deliver(cfg, valid, `[Test] ${e.subject ?? ""}`, e.html!, e.text_body ?? "", "test");
  await logAdmin(admin, "newsletter_test", `Sent a test of ${label(e)} to ${valid.join(", ")}`, { target: `newsletter:${id}` });
  return valid;
}

/**
 * Emails a built edition to the saved preview addresses (Newsletter → Settings). An edition still to be sent gets
 * the preview banner (who gets it and when) like the worker's own preview; a sent or cancelled one goes as a plain
 * "[Test]" copy.
 */
export async function sendPreviewToSaved(admin: { username: string }, id: number) {
  const e = await built(id);
  const cfg = newsletterConfig(await getSettings(), process.env);
  if (!cfg.previewEmails.length) throw new NewsletterAdminError("No preview addresses are saved: add them in Newsletter → Settings.");
  const banner = e.status === "scheduled";
  if (banner) {
    const b = withPreviewBanner({ ...e, send_at: new Date(`${e.send_at.slice(0, 19).replace(" ", "T")}Z`) }, { cfg, recipients: await scalar(countRecipientsSql(cfg)) });
    await deliver(cfg, cfg.previewEmails, `[Preview] ${e.subject ?? ""}`, b.html, b.text, "preview");
    await exec("UPDATE newsletter_editions SET preview_sent_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
  } else {
    await deliver(cfg, cfg.previewEmails, `[Test] ${e.subject ?? ""}`, e.html!, e.text_body ?? "", "test");
  }
  await logAdmin(admin, "newsletter_test", `Sent ${banner ? "the preview" : "a copy"} of ${label(e)} to the preview addresses (${cfg.previewEmails.join(", ")})`, { target: `newsletter:${id}` });
  return { sentTo: cfg.previewEmails, banner };
}

/* ------------------------------------------------------------------ failed emails */

/** blocked: why it can't be sent again (null = it can). now_email: the member's address today, if it has changed. */
export type FailedEmail = {
  id: string;
  edition_id: string;
  kind: Kind;
  period_start: string | null;
  period_end: string | null;
  person_id: string | null;
  name: string | null;
  email: string;
  now_email: string | null;
  status: "failed" | "queued";
  attempts: number;
  error: string | null;
  reason: string;
  blocked: string | null;
};

// Failed for good, or still queued after an error (the worker tries those again by itself).
const PROBLEM = "(d.status = 'failed' OR (d.status = 'queued' AND d.error IS NOT NULL AND e.status = 'sending'))";

function reasonOf(error: string | null) {
  const kind = classifyError({ response: error ?? "", responseCode: Number(/^\d{3}/.exec(error ?? "")?.[0]) || undefined });
  if (kind === "recipient") return /full|\b[45]\.2\.2\b|^552/i.test(error ?? "") ? "Mailbox full" : "Address rejected";
  return kind === "limit" || kind === "session" ? "Sending limit" : kind === "auth" ? "Login failed" : "Connection or server error";
}

/** Editions with failed emails, newest first, for the filter. */
export const failedEditions = () =>
  rows<{ id: string; kind: Kind; period_start: string | null; period_end: string | null; failed: number; retrying: number }>(
    `SELECT e.id, e.kind, e.period_start, e.period_end, SUM(d.status = 'failed') AS failed, SUM(d.status = 'queued') AS retrying
     FROM newsletter_deliveries d JOIN newsletter_editions e ON e.id = d.edition_id
     WHERE ${PROBLEM} GROUP BY e.id, e.kind, e.period_start, e.period_end, e.scheduled_for ORDER BY e.scheduled_for DESC, e.id DESC`,
  );

/** Failed emails with what a retry would do now: the member's current address, or why it can't go. */
async function readFailed(where: string, params: unknown[], tail = "", tailParams: unknown[] = []): Promise<FailedEmail[]> {
  const cfg = newsletterConfig(await getSettings(), process.env);
  const list = await rows<Omit<FailedEmail, "reason" | "blocked"> & { edition_status: string; send_to: string | null; other: string | null }>(
    `SELECT d.id, d.edition_id, e.kind, e.period_start, e.period_end, e.status AS edition_status, d.person_id, d.email, d.status, d.attempts, d.error,
            COALESCE(p.full_name, p.telegram_first_name, p.telegram_username) AS name, x.email AS send_to, o.id AS other
     FROM newsletter_deliveries d
     JOIN newsletter_editions e ON e.id = d.edition_id
     LEFT JOIN people p ON p.id = d.person_id
     LEFT JOIN (${recipientsSql(cfg)}) x ON x.email = COALESCE(NULLIF(LOWER(TRIM(p.email)), ''), d.email)
     LEFT JOIN newsletter_deliveries o ON o.edition_id = d.edition_id AND o.email = x.email AND o.id <> d.id
     WHERE ${where} ORDER BY d.status = 'failed' DESC, e.scheduled_for DESC, d.id ${tail}`,
    [...params, ...tailParams],
  );
  return list.map(({ edition_status, send_to, other, ...d }) => ({
    ...d,
    now_email: send_to && send_to !== d.email ? send_to : null,
    reason: reasonOf(d.error),
    blocked: !["sent", "sending"].includes(edition_status)
      ? "This edition was stopped"
      : !send_to
        ? "No longer gets newsletters (unsubscribed, blocked, unverified or removed)"
        : other
          ? "Their new address is already on this edition’s list"
          : null,
  }));
}

/** One page of the list; editionId null = every edition. */
export async function listFailed(editionId: number | null, limit: number, offset: number) {
  const where = editionId ? `${PROBLEM} AND d.edition_id = ?` : PROBLEM;
  const params = editionId ? [editionId] : [];
  const [total, list] = await Promise.all([
    scalar(`SELECT COUNT(*) FROM newsletter_deliveries d JOIN newsletter_editions e ON e.id = d.edition_id WHERE ${where}`, params),
    readFailed(where, params, "LIMIT ? OFFSET ?", [limit, offset]),
  ]);
  return { total, list };
}

/**
 * Queues failed emails again, with a fresh set of tries, to each member's current address; the worker sends them
 * within a minute, under the daily limit. Only failed ones are touched, so nobody who got it gets it twice.
 */
export async function retryFailed(admin: { username: string }, target: { edition: number } | { ids: number[] }) {
  if ("ids" in target && !target.ids.length) throw new NewsletterAdminError("Tick the emails to send again first.");
  const found = await ("ids" in target ? readFailed("d.status = 'failed' AND d.id IN (?)", [target.ids]) : readFailed("d.status = 'failed' AND d.edition_id = ?", [target.edition]));
  const ok = found.filter((d) => !d.blocked);
  if (!ok.length) throw new NewsletterAdminError(found.length ? `Nothing to send again: ${found[0].blocked!.toLowerCase()}.` : "Nothing to send again: these are no longer marked failed.");

  // The deliveries first, then the edition: the worker only closes an edition that has nothing queued.
  const RESET = "status = 'queued', attempts = 0, error = NULL";
  let queued = 0;
  const same = ok.filter((d) => !d.now_email).map((d) => d.id);
  if (same.length) queued += (await exec(`UPDATE newsletter_deliveries SET ${RESET} WHERE status = 'failed' AND id IN (?)`, [same])).affectedRows;
  // IGNORE: two members may have changed to the same address; the second stays failed.
  for (const d of ok.filter((x) => x.now_email)) queued += (await exec(`UPDATE IGNORE newsletter_deliveries SET ${RESET}, email = ? WHERE status = 'failed' AND id = ?`, [d.now_email, d.id])).affectedRows;

  const editions = [...new Set(ok.map((d) => d.edition_id))];
  await exec(
    `UPDATE newsletter_editions e SET e.status = 'sending', e.finished_at = NULL, e.changed_by = ?,
       e.failed_count = (SELECT COUNT(*) FROM newsletter_deliveries d WHERE d.edition_id = e.id AND d.status = 'failed')
     WHERE e.id IN (?) AND e.status IN ('sent', 'sending')`,
    [admin.username, editions],
  );
  await logAdmin(admin, "newsletter_retry", `Queued ${queued} failed newsletter email${queued === 1 ? "" : "s"} again (edition ${editions.map((x) => `#${x}`).join(", ")})`, { target: `newsletter:${editions[0]}` });
  return { queued, left: found.length - queued };
}
