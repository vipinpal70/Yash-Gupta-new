"use server";

import OpenAI from "openai";
import { requireAdminAction } from "@/lib/auth/admin";
import { exec, one } from "@/lib/db";
import { logAdmin } from "@/lib/log";
import { setSettings } from "@/lib/settings";
import { back, intOf, str } from "@/lib/spaceship/actions";
import { getSupportConfig } from "@/lib/support/config";
import { cleanBody } from "@/lib/support/member";
import { addMessage, getTicket, setTicket } from "@/lib/support/tickets";

const ticketPath = (id: string) => `/spaceship/support/tickets/${id}`;

/** Reply to a ticket as the team (images uploaded beforehand, ids in `attachments`). */
export async function supportReply(f: FormData) {
  const id = str(f, "id");
  const a = await requireAdminAction("support.manage");
  const t = await getTicket(id);
  if (!t) back("/spaceship/support", "err", "This ticket no longer exists.");
  const body = cleanBody(f.get("body"));
  const ids = str(f, "attachments").split(",").filter(Boolean);
  if (!body && !ids.length) back(ticketPath(id), "err", "Write a reply or attach an image.");
  if (body.length > 8000) back(ticketPath(id), "err", "The reply is too long.");
  await addMessage(id, { type: "admin", name: a.displayName || a.username, admin: a.username }, body, ids);
  const close = str(f, "close") === "1";
  if (close) {
    await setTicket(id, "status = 'closed', closed_at = UTC_TIMESTAMP(), closed_by = ?", [a.username]);
    await addMessage(id, { type: "system" }, "Ticket closed by the team.");
  }
  await logAdmin(a, "support_reply", `Replied to support ticket #${id}${close ? " and closed it" : ""}`, { source: "support", personId: t.person_id, target: `ticket:${id}` });
  back(ticketPath(id), "ok", close ? "Reply sent and ticket closed." : "Reply sent. The member sees it in the support widget.");
}

/** close | reopen */
export async function supportTicketAction(f: FormData) {
  const id = str(f, "id");
  const a = await requireAdminAction("support.manage");
  const t = await getTicket(id);
  if (!t) back("/spaceship/support", "err", "This ticket no longer exists.");
  const action = str(f, "action");
  const log = (what: string) => logAdmin(a, `support_${action}`, `${what} support ticket #${id}`, { source: "support", personId: t.person_id, target: `ticket:${id}` });

  if (action === "close") {
    await setTicket(id, "status = 'closed', closed_at = UTC_TIMESTAMP(), closed_by = ?, ai_pending = 0", [a.username]);
    await addMessage(id, { type: "system" }, "Ticket closed by the team.");
    await log("Closed");
    back(ticketPath(id), "ok", "Ticket closed.");
  }
  if (action === "reopen") {
    await setTicket(id, "status = 'open', closed_at = NULL, closed_by = NULL");
    await addMessage(id, { type: "system" }, "Ticket reopened by the team.");
    await log("Reopened");
    back(ticketPath(id), "ok", "Ticket reopened.");
  }
  back(ticketPath(id), "err", "Unknown action.");
}

/* ---------------------------------------------------------------- FAQs */

export async function faqSave(f: FormData) {
  const a = await requireAdminAction("support.manage");
  const id = str(f, "id");
  const question = str(f, "question").slice(0, 255);
  const answer = cleanBody(f.get("answer")).slice(0, 5000);
  const category = str(f, "category").slice(0, 64) || null;
  const sort = intOf(f, "sort_order", 0);
  const published = str(f, "is_published") === "1" ? 1 : 0;
  const path = "/spaceship/support/faqs";
  if (!question || !answer) back(path, "err", "A question and an answer are needed.");
  if (id) {
    await exec("UPDATE support_faqs SET category = ?, question = ?, answer = ?, sort_order = ?, is_published = ? WHERE id = ?", [category, question, answer, sort, published, id]);
    await logAdmin(a, "support_faq_saved", `Edited support FAQ “${question}”`, { source: "support", target: `faq:${id}` });
    back(path, "ok", "FAQ saved.");
  }
  const r = await exec("INSERT INTO support_faqs (category, question, answer, sort_order, is_published) VALUES (?, ?, ?, ?, ?)", [category, question, answer, sort, published]);
  await logAdmin(a, "support_faq_added", `Added support FAQ “${question}”`, { source: "support", target: `faq:${r.insertId}` });
  back(path, "ok", "FAQ added.");
}

export async function faqDelete(f: FormData) {
  const a = await requireAdminAction("support.manage");
  const id = str(f, "id");
  const row = await one<{ question: string }>("SELECT question FROM support_faqs WHERE id = ?", [id]);
  if (!row) back("/spaceship/support/faqs", "err", "That FAQ no longer exists.");
  await exec("DELETE FROM support_faqs WHERE id = ?", [id]);
  await logAdmin(a, "support_faq_deleted", `Deleted support FAQ “${row.question}”`, { source: "support", target: `faq:${id}` });
  back("/spaceship/support/faqs", "ok", "FAQ deleted.");
}

/* ---------------------------------------------------------------- AI */

const SETTINGS = "/spaceship/support/settings";

/** Saves the AI's system prompt. "reset" clears it, so the default in support/system-prompt.txt is used. */
export async function savePrompt(f: FormData) {
  const a = await requireAdminAction("support.settings");
  const reset = str(f, "reset") === "1";
  const prompt = reset ? "" : String(f.get("prompt") ?? "").replace(/\r\n/g, "\n").trim();
  if (!reset && prompt.length < 40) back(SETTINGS, "err", "The prompt looks empty. Use “Restore default” to go back to the default prompt.");
  if (prompt.length > 60000) back(SETTINGS, "err", "The prompt is too long (60,000 characters at most).");
  await setSettings({ "support.ai_system_prompt": prompt }, a.username);
  await logAdmin(a, "support_prompt_saved", reset ? "Restored the default support AI prompt" : `Edited the support AI prompt (${prompt.length.toLocaleString("en-US")} characters)`, { source: "support", target: "settings" });
  back(SETTINGS, "ok", reset ? "Restored the default prompt from support/system-prompt.txt." : "Prompt saved. New AI replies use it right away.");
}

/** Sends one tiny request with the saved key and model. */
export async function testAi() {
  await requireAdminAction("support.settings");
  const c = await getSupportConfig();
  if (!c.ai.apiKey) back(SETTINGS, "err", "Add the AIMLAPI key first.");
  try {
    const client = new OpenAI({ apiKey: c.ai.apiKey, baseURL: c.ai.baseUrl, timeout: 30_000, maxRetries: 0 });
    const r = await client.chat.completions.create({ model: c.ai.model, messages: [{ role: "user", content: "Reply with the single word: OK" }], max_tokens: 5 });
    back(SETTINGS, "ok", `Connected: ${r.model || c.ai.model} replied “${(r.choices[0]?.message?.content ?? "").trim().slice(0, 40)}”.`);
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_")) throw e;
    back(SETTINGS, "err", `The AI didn’t answer: ${(e as Error).message.slice(0, 200)}`);
  }
}
