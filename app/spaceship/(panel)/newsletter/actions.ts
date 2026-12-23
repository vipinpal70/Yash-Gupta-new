"use server";

import { revalidatePath } from "next/cache";
import { requireAdminAction } from "@/lib/auth/admin";
import { buildNext, buildPast, cancelEdition, NewsletterAdminError, rebuildEdition, sendNow, sendPreviewToSaved, sendTest } from "@/lib/newsletter/admin";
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
  await run("The worker will build it within a minute and email the preview. It isn’t sent to members unless you press Send now on it", () => buildPast(admin, str(form, "slot")));
}

export async function sendNowDialogAction(_prev: DialogResult, form: FormData): Promise<DialogResult> {
  const admin = await requireAdminAction("newsletter.manage");
  return result(async () => {
    await sendNow(admin, intOf(form, "id"));
    return "Sending started: the worker picks it up within a minute.";
  });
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
