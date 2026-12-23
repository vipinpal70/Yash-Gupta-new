"use server";

import { requireAdminAction } from "@/lib/auth/admin";
import { buildNext, cancelEdition, NewsletterAdminError, rebuildEdition, sendNow, sendTest } from "@/lib/newsletter/admin";
import { back, intOf, str } from "@/lib/spaceship/actions";

/* Server actions for Spaceship → Newsletter. Permissions are checked here; lib/newsletter/admin logs every change. */

const PATH = "/spaceship/newsletter";

async function run(ok: string | (() => string), fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    back(PATH, "err", e instanceof NewsletterAdminError ? e.message : `Failed: ${(e as Error).message}`.slice(0, 200));
  }
  back(PATH, "ok", typeof ok === "function" ? ok() : ok);
}

export async function cancelAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  await run("Cancelled. Nobody else will get it.", () => cancelEdition(admin, intOf(form, "id")));
}

export async function sendNowAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  await run("The worker will start sending it within a minute", () => sendNow(admin, intOf(form, "id")));
}

export async function rebuildAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  await run("The worker will rebuild it within a minute and email a new preview", () => rebuildEdition(admin, intOf(form, "id")));
}

export async function buildNextAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  await run("The worker will build it within a minute and email the preview. It still goes out at its scheduled time", () => buildNext(admin, str(form, "kind")));
}

export async function sendTestAction(form: FormData) {
  const admin = await requireAdminAction("newsletter.manage");
  let sentTo: string[] = [];
  await run(
    () => `Test sent to ${sentTo.join(", ")}`,
    async () => {
      sentTo = await sendTest(admin, intOf(form, "id"), str(form, "to") || undefined);
    },
  );
}
