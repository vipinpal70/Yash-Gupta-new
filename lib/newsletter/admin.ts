import "server-only";
import { exec, one, parseJson, rows, scalar } from "../db";
import { logAdmin } from "../log";
import { getSetting, getSettings } from "../settings";
import { buildTimeFor, periodFor } from "./build.mjs";
import { GRACE_HOURS, KINDS, newsletterConfig, parseAddresses } from "./config.mjs";
import { classifyError, createTransport, newRef, sendEmail, withPreviewBanner } from "./mailer.mjs";
import { countRecipientsSql } from "./recipients.mjs";
import { tradeWindowFor, weekStartFor } from "./sources.mjs";
import { addDays, currentSlot, dayOfWeek, fmtDay, fmtRange, istDate } from "./time.mjs";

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
};

export const listEditions = (limit = 40) =>
  rows<Edition>(
    `SELECT id, kind, scheduled_for, send_at, status, period_start, period_end, subject, notes, error, build_attempts, next_build_at, built_at,
            preview_sent_at, recipients, sent_count, failed_count, started_at, finished_at, changed_by, force_send
     FROM newsletter_editions ORDER BY scheduled_for DESC, id DESC LIMIT ?`,
    [limit],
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
  const [recipients, unsubscribed, sentToday] = await Promise.all([
    scalar(countRecipientsSql(cfg)),
    scalar("SELECT COUNT(*) FROM newsletter_unsubscribes"),
    scalar("SELECT COUNT(*) FROM newsletter_deliveries WHERE status = 'sent' AND sent_at > UTC_TIMESTAMP() - INTERVAL 1 DAY"),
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
  await exec("UPDATE newsletter_editions SET status = 'cancelled', next_build_at = NULL, changed_by = ? WHERE id = ?", [admin.username, id]);
  if (e.status === "sending") await exec("UPDATE newsletter_deliveries SET status = 'skipped', error = 'Cancelled in Spaceship' WHERE edition_id = ? AND status = 'queued'", [id]);
  await logAdmin(admin, "newsletter_cancelled", `Cancelled ${label(e)}${e.status === "sending" ? " part-way through sending" : ""}`, { target: `newsletter:${id}` });
}

/** Sends a built edition now (also when its newsletter is switched off). */
export async function sendNow(admin: { username: string }, id: number) {
  const e = await edition(id);
  if (e.status !== "scheduled") throw new NewsletterAdminError(`Only a built, scheduled edition can be sent now (this one is ${e.status}).`);
  await exec("UPDATE newsletter_editions SET send_at = UTC_TIMESTAMP(), force_send = 1, changed_by = ? WHERE id = ?", [admin.username, id]);
  await logAdmin(admin, "newsletter_send_now", `Sent ${label(e)} now: ${e.subject ?? ""}`, { target: `newsletter:${id}` });
}

const REBUILDABLE = ["scheduled", "failed", "cancelled", "skipped"];
const STATE: Record<string, string> = { rebuild: "queued to build", building: "being built", sending: "being sent", sent: "sent" };
const stateOf = (status: string) => STATE[status] ?? status;
const dbTime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");

/**
 * Asks the worker to build the edition for one send slot (a new row, or the existing one again). A rebuilt edition
 * goes back to its own send time: Send now pressed before doesn't carry over.
 */
async function requestBuild(admin: { username: string }, kind: Kind, slot: string, what: string) {
  const existing = await one<{ id: number; status: string }>("SELECT id, status FROM newsletter_editions WHERE kind = ? AND scheduled_for = ?", [kind, slot]);
  if (existing && !REBUILDABLE.includes(existing.status)) throw new NewsletterAdminError(`${what} is already ${stateOf(existing.status)}.`);
  if (existing)
    await exec(`UPDATE newsletter_editions SET status = 'rebuild', force_send = 0, send_at = scheduled_for, changed_by = ? WHERE id = ? AND status IN (${REBUILDABLE.map(() => "?").join(", ")})`, [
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
 * preview; it's never sent on its own (its send time is long past), only with Send now.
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

/** Builds one of pastOptions() (it isn't sent until someone presses Send now on it). */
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
