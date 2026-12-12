import { badOrigin, fail, ok, readJson } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";
import { askAi, AskError, chatMessages, latestChat } from "@/lib/support/ai";
import { aiReady, getSupportConfig } from "@/lib/support/config";
import { cleanBody } from "@/lib/support/member";

export const dynamic = "force-dynamic";

const iso = (s: string) => `${s.replace(" ", "T")}Z`;

/** GET: whether Ask AI is available, and the member's latest conversation. */
export const GET = handle(async () => {
  const m = await getMember();
  if (!m) return fail("Please log in to use support.", 401, { code: "signed_out" });
  const c = await getSupportConfig();
  if (!aiReady(c)) return ok({ available: false, chatId: null, messages: [] });
  const chat = await latestChat(m.person.id);
  const messages = chat ? await chatMessages(chat.id, 60) : [];
  return ok({
    available: true,
    chatId: chat ? String(chat.id) : null,
    messages: messages.map((x) => ({ id: String(x.id), role: x.role, body: x.body, handoff: !!Number(x.handoff), at: iso(x.created_at), attachments: x.attachments })),
  });
});

/** POST { chatId?, message, attachments? }: ask the AI. No chatId starts a new conversation. Answers in the response. */
export const POST = handle(async (request: Request) => {
  const bad = badOrigin(request);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in to use support.", 401, { code: "signed_out" });
  const b = await readJson<{ chatId?: unknown; message?: unknown; attachments?: unknown }>(request);
  const text = cleanBody(b.message);
  const hasFiles = Array.isArray(b.attachments) && b.attachments.length > 0;
  if (!text && !hasFiles) return fail("Type your question.");
  if (text.length > 2000) return fail("Please keep your question under 2,000 characters.");
  const chatId = typeof b.chatId === "string" && /^\d+$/.test(b.chatId) ? b.chatId : null;
  try {
    return ok(await askAi(String(m.person.id), chatId, text, b.attachments));
  } catch (e) {
    if (e instanceof AskError) return fail(e.message, 503);
    throw e;
  }
});
