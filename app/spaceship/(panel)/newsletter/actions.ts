"use server";

import { revalidatePath } from "next/cache";
import { requireAdminAction } from "@/lib/auth/admin";
import { buildNext, buildPast, cancelEdition, getWorkerBeat, NewsletterAdminError, rebuildEdition, retryFailed, scheduleSend, sendNow, sendPreviewToSaved, sendTest, sendToRest } from "@/lib/newsletter/admin";
import { fmtWhen } from "@/lib/newsletter/time.mjs";
import { back, intOf, str } from "@/lib/spaceship/actions";

/* Server actions for Spaceship → Newsletter. Permissions are checked here; lib/newsletter/admin logs every change. */

const PATH = "/spaceship/newsletter";

const errText = (e: unknown) => (e instanceof NewsletterAdminError ? e.message : `Failed: ${(e as Error).message}`.slice(0, 200));

async function run(ok: string | (() => string), fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    back(PATH, "err", errText(e));
  }
  back(PATH, "ok", typeof ok === "function" ? ok() : ok);
}

/** For the dialogs (useActionState): the result comes back to the open dialog instead of a redirect. */
export type DialogResult = { ok?: string; err?: string; at?: number };

async function result(fn: () => Promise<string>): Promise<DialogResult> {
  try {
    const ok = await fn();
    revalidatePath(PATH);
    return { ok, at: Date.now() };
  } catch (e) {
    return { err: errText(e), at: Date.now() };
  }
}

export async function cancelAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  await run("Cancelled. Nobody else will get it.", () => cancelEdition(admin, intOf(form, "id")));
}

export async function rebuildAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  await run("The worker will rebuild it within a minute and email a new preview", () => rebuildEdition(admin, intOf(form, "id")));
}

export async function buildNextAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  await run("The worker will build it within a minute and email the preview. It still goes out at its scheduled time", () => buildNext(admin, str(form, "kind")));
}

export async function buildPastAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  await run("The worker will build it within a minute and email the preview. It isn’t sent to members unless you press Send on it", () => buildPast(admin, str(form, "slot")));
}

/** when "now", or "at" with a date and time in IST. */
export async function sendDialogAction(_prev: DialogResult, form: FormData): Promise<DialogResult> {
  const admin = await requireAdminAction("newsletter.manage");
  return result(async () => {
    if (str(form, "when") === "at") return `Scheduled: it goes out ${fmtWhen(await scheduleSend(admin, intOf(form, "id"), str(form, "at")))}.`;
    if (str(form, "when") !== "now") throw new NewsletterAdminError("Choose when to send it.");
    await sendNow(admin, intOf(form, "id"));
    return "Sending started: the worker picks it up within a minute.";
  });
}

/** To the members a Stop left out. Success shows on the page: the button, and its dialog, are gone by then. */
export async function sendRestAction(_prev: DialogResult, form: FormData): Promise<DialogResult> {
  const admin = await requireAdminAction("newsletter.manage");
  let queued = 0;
  try {
    queued = await sendToRest(admin, intOf(form, "id"));
  } catch (e) {
    return { err: errText(e), at: Date.now() };
  }
  back(PATH, "ok", `${queued} queued: the worker picks them up within a minute.`);
}

/** mode "to": the typed addresses, exactly as members get it. mode "saved": the saved preview addresses. */
export async function sendTestDialogAction(_prev: DialogResult, form: FormData): Promise<DialogResult> {
  const admin = await requireAdminAction("newsletter.manage");
  const id = intOf(form, "id");
  return result(async () => {
    if (str(form, "mode") === "saved") {
      const r = await sendPreviewToSaved(admin, id);
      return `${r.banner ? "Preview" : "Copy"} sent to ${r.sentTo.join(", ")}`;
    }
    return `Test sent to ${(await sendTest(admin, id, str(form, "to"))).join(", ")}`;
  });
}

/** The Failed emails page: the button pressed says what to send again: "all" (of one edition), "selected" or one id. */
export async function retryFailedAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  const what = str(form, "retry");
  const edition = intOf(form, "edition");
  const path = `${PATH}/failed?edition=${edition || "all"}`;
  let msg = "";
  try {
    if (what === "all" && !edition) throw new NewsletterAdminError("Pick an edition first.");
    const ids = (what === "selected" ? form.getAll("id") : [what]).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    const r = await retryFailed(admin, what === "all" ? { edition } : { ids });
    const beat = await getWorkerBeat();
    const paused = beat.smtpPausedUntil && Date.parse(beat.smtpPausedUntil) > Date.now() ? beat.smtpPausedUntil : null;
    const start = !beat.online ? "The worker is offline: they go out once it runs" : paused ? `Sending is paused until ${fmtWhen(new Date(paused))}, then they go out` : "The worker starts within a minute";
    msg = `${r.queued} queued to send again. ${start}.${r.left ? ` ${r.left} can’t be sent again: see the list.` : ""}`;
  } catch (e) {
    back(path, "err", errText(e));
  }
  back(path, "ok", msg);
}
