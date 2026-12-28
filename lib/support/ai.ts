import "server-only";
import OpenAI from "openai";
import type { ChatCompletionContentPart, ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { getCashbackConfig } from "../cashback/config";
import { METHODS } from "../cashback/format";
import { exec, one, rows, scalar } from "../db";
import { logActivity, recordIncident } from "../log";
import { personLabel, profilePhone, type Person } from "../people";
import { MENTORSHIP_URL } from "../links";
import { getPartners } from "../site";
import { aiReady, getSupportConfig, systemPrompt, type SupportConfig } from "./config";
import { attachmentsByAiMessage, claimAiAttachments, readAttachmentFile, toAttachment, type Attachment, type AttachmentRow } from "./files";

/*
 * Ask AI: the support widget's AI assistant (any OpenAI-compatible API; AIMLAPI by default, through the OpenAI SDK).
 * It's a chat of its own; tickets are answered only by the team. Every question and reply is saved
 * (support_ai_chats / support_ai_messages, with the model and token use). When the member needs a person, the model
 * ends its reply with [HANDOFF] and the widget offers to raise a ticket.
 *
 * Context sent with every request: the system prompt (Spaceship → Support → AI & settings, or support/system-prompt.txt),
 * LIVE FACTS (partners and cashback minimum / payout methods from the database, the mentorship link; never the cashback rate), the published FAQs and a short summary of
 * the member's own account.
 */

const HANDOFF = /\[\s*HANDOFF\s*\]/gi;
const MAX_IMAGES = 4;
const HISTORY = 24;

const usd = (n: unknown) => `$${Number(n ?? 0).toFixed(2)}`;

export async function liveFacts() {
  const [partners, cb] = await Promise.all([getPartners(), getCashbackConfig()]);
  const lines = [
    `Today (UTC): ${new Date().toISOString().slice(0, 10)}`,
    "Partners (name, type, partner code):",
    ...partners.map((p) => `- ${p.name}, ${p.kind === "prop" ? "prop firm" : "broker"}, ${p.code ? `code ${p.code}` : "no code needed"}${p.description ? `. ${p.description}` : ""}`),
    `Mentorship: Yash's mentorship formats (Marathon, Circle, Villa, 1-on-1 online or offline) are on this website's Mentorship page: ${MENTORSHIP_URL}`,
    // Never the cashback rate or the commission ladder: the rate isn't disclosed to members.
    `Cashback: ${cb.enabled ? "open for new members" : "closed to new members right now"}. Minimum payout: ${usd(cb.minWithdrawal)}. Payout methods: ${cb.methods.length ? cb.methods.map((m) => METHODS[m].label).join(", ") : "paused right now"}. INR shown at ₹${cb.inrRate} per USD.`,
  ];
  return lines.join("\n");
}

async function faqsText() {
  const list = await rows<{ category: string | null; question: string; answer: string }>(
    "SELECT category, question, answer FROM support_faqs WHERE is_published = 1 ORDER BY sort_order, id LIMIT 80",
  );
  return list.map((f) => `Q: ${f.question}${f.category ? ` (${f.category})` : ""}\nA: ${f.answer}`).join("\n\n");
}

async function memberText(personId: string) {
  const p = await one<Person & { contact_phone: string | null }>("SELECT * FROM people WHERE id = ?", [personId]);
  if (!p) return "Unknown member.";
  const [access, brokers, wallet, joined, payout, indicator] = await Promise.all([
    rows<{ product: string; status: string; eligible: number; broker: string | null; revoked_reason: string | null }>(
      "SELECT product, status, eligible, broker, revoked_reason FROM product_access WHERE person_id = ?",
      [personId],
    ),
    rows<{ broker: string; affiliated: number | null; status: string | null; lots: number | null; last_checked_at: string | null }>(
      "SELECT broker, affiliated, status, lots, last_checked_at FROM broker_accounts WHERE person_id = ? ORDER BY id",
      [personId],
    ),
    one<{ balance: number; earned_total: number; withdrawn_total: number }>("SELECT balance, earned_total, withdrawn_total FROM cashback_wallets WHERE person_id = ?", [personId]),
    scalar("SELECT COUNT(*) FROM cashback_participants WHERE person_id = ? AND status = 'active'", [personId]),
    one<{ amount: number; status: string; created_at: string; reject_message: string | null }>(
      "SELECT amount, status, created_at, reject_message FROM cashback_withdrawals WHERE person_id = ? ORDER BY id DESC LIMIT 1",
      [personId],
    ),
    one<{ status: string; tradingview_username: string; reject_reason: string | null }>("SELECT status, tradingview_username, reject_reason FROM indicator_requests WHERE person_id = ?", [personId]),
  ]);
  const name = { vip: "5X Traders community", videos: "Exclusive videos" } as Record<string, string>;
  return [
    `Name: ${p.full_name || personLabel(p)}`,
    `Email: ${p.email || "not set"}. Profile phone: ${profilePhone(p) ? "set" : "not set"}.`,
    p.is_blocked ? `Blocked by the team${p.blocked_reason ? `: ${p.blocked_reason}` : ""}.` : null,
    `Telegram: ${p.telegram_id ? `connected${p.telegram_username ? ` (@${p.telegram_username})` : ""}` : "not connected"}. Video bot started: ${p.video_bot_started_at ? "yes" : "no"}. Discord: ${p.discord_user_id ? "connected" : "not connected"}.`,
    `Broker accounts: ${
      brokers.length
        ? brokers.map((b) => `${b.broker} (${b.affiliated === 0 ? "not under the partner link" : "under the partner link"}${b.status ? `, ${b.status}` : ""}${b.lots != null ? `, ${Number(b.lots)} lots` : ""})`).join("; ")
        : "none connected"
    }.`,
    `Products: ${
      access.length
        ? access.map((a) => `${name[a.product] ?? a.product}: ${a.status}${Number(a.eligible) ? ", eligible" : ", not eligible"}${a.revoked_reason ? ` (${a.revoked_reason})` : ""}`).join("; ")
        : "nothing unlocked yet"
    }.`,
    `Cashback: ${joined ? "joined" : "not joined"}${wallet ? `, balance ${usd(wallet.balance)}, total earned ${usd(wallet.earned_total)}, paid out ${usd(wallet.withdrawn_total)}` : ""}.` +
      (payout ? ` Latest payout request: ${usd(payout.amount)}, ${payout.status}, ${payout.created_at.slice(0, 10)}${payout.reject_message ? ` (${payout.reject_message})` : ""}.` : ""),
    `MTF indicators: ${indicator ? `${indicator.status} for TradingView @${indicator.tradingview_username}${indicator.reject_reason ? ` (${indicator.reject_reason})` : ""}` : "not requested"}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The full system message for one member. */
export async function buildSystem(c: SupportConfig, personId: string) {
  const [prompt, facts, faqs, member] = await Promise.all([systemPrompt(c), liveFacts(), faqsText(), memberText(personId)]);
  return `${prompt}\n\n# LIVE FACTS\n${facts}\n\n# FAQS\n${faqs || "(none)"}\n\n# MEMBER\n${member}`;
}

export type AiChat = { id: string; person_id: string; title: string | null; message_count: number; handoff: number; created_at: string; updated_at: string };
export type AiMessage = {
  id: string;
  chat_id: string;
  role: "user" | "assistant";
  body: string;
  handoff: number;
  ai_model: string | null;
  ai_tokens: number | null;
  created_at: string;
  attachments: Attachment[];
  files: AttachmentRow[];
};

export const latestChat = (personId: string | number) => one<AiChat>("SELECT * FROM support_ai_chats WHERE person_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1", [personId]);

/** The last `limit` messages of a chat, oldest first, with their images. */
export async function chatMessages(chatId: string | number, limit = 200): Promise<AiMessage[]> {
  const list = (await rows<Omit<AiMessage, "attachments" | "files">>("SELECT * FROM support_ai_messages WHERE chat_id = ? ORDER BY id DESC LIMIT ?", [chatId, limit])).reverse();
  const att = await attachmentsByAiMessage(list.map((m) => m.id));
  return list.map((m) => {
    const files = att.get(String(m.id)) ?? [];
    return { ...m, files, attachments: files.map(toAttachment) };
  });
}

export class AskError extends Error {}

/**
 * One Ask AI turn: saves the member's message (and images), asks the model, saves and returns the reply.
 * chatId null starts a new chat. Throws AskError with a message for the member.
 */
export async function askAi(personId: string, chatId: string | null, text: string, attachmentIds: unknown) {
  const c = await getSupportConfig();
  if (!aiReady(c)) throw new AskError("The assistant is offline right now. Please raise a ticket instead.");
  const recent = await scalar(
    "SELECT COUNT(*) FROM support_ai_messages m JOIN support_ai_chats c ON c.id = m.chat_id WHERE c.person_id = ? AND m.role = 'user' AND m.created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR",
    [personId],
  );
  if (recent >= c.ai.maxReplies) throw new AskError("You’ve asked a lot of questions this hour. Please wait a little, or raise a ticket.");

  let chat = chatId ? await one<AiChat>("SELECT * FROM support_ai_chats WHERE id = ? AND person_id = ?", [chatId, personId]) : null;
  if (!chat) {
    const r = await exec("INSERT INTO support_ai_chats (person_id, title) VALUES (?, ?)", [personId, (text || "Image").replace(/\s+/g, " ").slice(0, 120)]);
    chat = { id: String(r.insertId) } as AiChat;
  }
  const userMsg = await exec("INSERT INTO support_ai_messages (chat_id, role, body) VALUES (?, 'user', ?)", [chat.id, text]);
  await claimAiAttachments(attachmentIds, userMsg.insertId, personId);
  await exec("UPDATE support_ai_chats SET message_count = message_count + 1 WHERE id = ?", [chat.id]);

  try {
    const [system, history] = await Promise.all([buildSystem(c, personId), chatMessages(chat.id, HISTORY)]);
    const imageIds = new Set(c.ai.vision ? history.filter((m) => m.role === "user").flatMap((m) => m.files.map((f) => f.id)).slice(-MAX_IMAGES) : []);
    const convo: ChatCompletionMessageParam[] = [];
    for (const m of history) {
      if (m.role === "assistant") {
        convo.push({ role: "assistant", content: m.body });
        continue;
      }
      const parts: ChatCompletionContentPart[] = [{ type: "text", text: m.body || "(image)" }];
      for (const f of m.files) {
        let part: ChatCompletionContentPart = { type: "text", text: `[Attached image: ${f.filename}]` };
        if (imageIds.has(f.id)) {
          try {
            const data = await readAttachmentFile(f);
            part = { type: "image_url", image_url: { url: `data:${f.mime_type};base64,${data.toString("base64")}`, detail: "low" } };
          } catch {
            /* keep the text placeholder */
          }
        }
        parts.push(part);
      }
      const only = parts.length === 1 && parts[0].type === "text" ? parts[0].text : null;
      convo.push({ role: "user", content: only ?? parts });
    }

    const client = new OpenAI({ apiKey: c.ai.apiKey, baseURL: c.ai.baseUrl, timeout: 60_000, maxRetries: 1 });
    const res = await client.chat.completions.create({ model: c.ai.model, messages: [{ role: "system", content: system }, ...convo], temperature: 0.3, max_tokens: 700 });
    const raw = res.choices[0]?.message?.content?.trim() ?? "";
    const handoff = /\[\s*HANDOFF\s*\]/i.test(raw);
    const reply = raw.replace(HANDOFF, "").trim();
    if (!reply) throw new Error("The model returned an empty reply");

    const r = await exec("INSERT INTO support_ai_messages (chat_id, role, body, handoff, ai_model, ai_tokens) VALUES (?, 'assistant', ?, ?, ?, ?)", [
      chat.id,
      reply,
      handoff ? 1 : 0,
      res.model || c.ai.model,
      res.usage?.total_tokens ?? null,
    ]);
    await exec("UPDATE support_ai_chats SET message_count = message_count + 1, handoff = GREATEST(handoff, ?) WHERE id = ?", [handoff ? 1 : 0, chat.id]);
    await logActivity({ source: "support", action: "support.ai_answer", actorType: "system", personId, target: `ai_chat:${chat.id}`, summary: `Ask AI answered${handoff ? " and suggested a ticket" : ""}` });
    return { chatId: String(chat.id), reply: { id: String(r.insertId), body: reply, handoff } };
  } catch (err) {
    await recordIncident({ source: "support", type: "support_ai_error", reason: `Ask AI chat #${chat.id}: ${(err as Error).message}`.slice(0, 250), personId, error: err });
    throw new AskError("The assistant couldn’t answer right now. Please try again, or raise a ticket.");
  }
}
