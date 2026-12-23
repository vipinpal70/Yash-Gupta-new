import "server-only";
import { exec, one, parseJson, rows, scalar } from "../db";
import { logAdmin } from "../log";
import { getSetting, getSettings } from "../settings";
import { buildTimeFor } from "./build.mjs";
import { KINDS, newsletterConfig } from "./config.mjs";
import { createTransport, newRef, sendEmail } from "./mailer.mjs";
import { countRecipientsSql } from "./recipients.mjs";
import { currentSlot } from "./time.mjs";

/*
 * Spaceship → Newsletter. The worker (scripts/newsletter-worker.mjs) builds and sends; Spaceship reads its tables
 * and asks it to do things by changing an edition's row (status 'rebuild', send_at = now, status 'cancelled'),
 * which it picks up within a minute.
 */

export type Kind = keyof typeof KINDS;
export const KIND_LABEL: Record<string, string> = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label]));
export const GRACE_HOURS = 6; // same as the worker: a scheduled edition later than this isn't sent automatically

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

export type WorkerBeat = { at: string | null; online: boolean; state: string; error: string | null; smtpPausedUntil: string | null; sending: { edition: number; subject?: string; waitingFor?: string } | null };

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
    return { kind, label: KINDS[kind].label, enabled: k.enabled, nextSend: at.toISOString(), buildAt: buildTimeFor(kind, at, cfg.previewHours).toISOString() };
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

/** Builds an edition again from fresh data (and emails a new preview). */
export async function rebuildEdition(admin: { username: string }, id: number) {
  const e = await edition(id);
  if (!["scheduled", "failed", "cancelled", "skipped"].includes(e.status)) throw new NewsletterAdminError(`It can’t be rebuilt: it’s ${e.status}.`);
  await exec("UPDATE newsletter_editions SET status = 'rebuild', force_send = 0, changed_by = ? WHERE id = ?", [admin.username, id]);
  await logAdmin(admin, "newsletter_rebuild", `Asked to rebuild ${label(e)}`, { target: `newsletter:${id}` });
}

/** Builds the next edition of a newsletter now, ahead of its usual build time (it still sends at its time). */
export async function buildNext(admin: { username: string }, kind: string) {
  if (!(kind in KINDS)) throw new NewsletterAdminError("Unknown newsletter.");
  const cfg = newsletterConfig(await getSettings(), process.env);
  const k = cfg[kind as Kind];
  const at = currentSlot(new Date(), k.day, k.time, GRACE_HOURS).toISOString().slice(0, 19).replace("T", " ");
  const existing = await one<{ id: number; status: string }>("SELECT id, status FROM newsletter_editions WHERE kind = ? AND scheduled_for = ?", [kind, at]);
  if (existing && !["scheduled", "failed", "cancelled", "skipped"].includes(existing.status)) throw new NewsletterAdminError(`The next edition is already ${existing.status}.`);
  if (existing) await exec("UPDATE newsletter_editions SET status = 'rebuild', force_send = 0, changed_by = ? WHERE id = ?", [admin.username, existing.id]);
  else await exec("INSERT INTO newsletter_editions (kind, scheduled_for, send_at, status, changed_by) VALUES (?, ?, ?, 'rebuild', ?)", [kind, at, at, admin.username]);
  await logAdmin(admin, "newsletter_build", `Asked to build the next ${KIND_LABEL[kind]} edition`, { target: `newsletter:${kind}` });
}

/** Emails a built edition to the preview addresses (or one address) right away, from this server. */
export async function sendTest(admin: { username: string }, id: number, to?: string) {
  const e = await one<{ id: number; kind: Kind; subject: string | null; html: string | null; text_body: string | null }>("SELECT id, kind, subject, html, text_body FROM newsletter_editions WHERE id = ?", [id]);
  if (!e?.html) throw new NewsletterAdminError("That edition hasn’t been built yet.");
  const cfg = newsletterConfig(await getSettings(), process.env);
  const list = to ? [to.trim().toLowerCase()] : cfg.previewEmails;
  if (!list.length || !list.every((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))) throw new NewsletterAdminError("Set a preview address in Newsletter → Settings first.");
  if (!cfg.smtp.ready) throw new NewsletterAdminError("SMTP isn’t set up on the server (SENDER_EMAIL, EMAIL_PASSWORD, SMTP_SERVER, SMTP_PORT).");
  const transport = createTransport(cfg.smtp);
  try {
    for (const addr of list)
      await sendEmail(transport, {
        fromName: cfg.fromName,
        fromEmail: cfg.smtp.user,
        to: addr,
        subject: `[Test] ${e.subject ?? ""}`,
        html: e.html,
        text: e.text_body ?? "",
        unsubscribeUrl: `${cfg.siteUrl}/newsletter/unsubscribe?preview=1`,
        oneClickUrl: null,
        ref: newRef("test"),
      });
  } catch (err) {
    throw new NewsletterAdminError(`Sending failed: ${(err as Error).message}`.slice(0, 200));
  } finally {
    transport.close();
  }
  await logAdmin(admin, "newsletter_test", `Sent a test of ${label(e)} to ${list.join(", ")}`, { target: `newsletter:${id}` });
  return list;
}
