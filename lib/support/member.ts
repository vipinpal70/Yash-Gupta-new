import "server-only";
import { isUnreadForMember, memberStatus, type Message, type Ticket } from "./tickets";

/* What the support widget receives: no internal fields (AI model, tokens, admin flags). */

/** Message text: control characters removed (newlines kept), trimmed. */
export const cleanBody = (v: unknown) =>
  String(v ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();

const iso = (s: string | null) => (s ? `${s.replace(" ", "T")}Z` : null);

export function ticketCard(t: Ticket & { preview?: string | null }) {
  const st = memberStatus(t);
  return {
    id: String(t.id),
    subject: t.subject,
    status: t.status,
    statusLabel: st.label,
    tone: st.tone,
    unread: isUnreadForMember(t),
    preview: t.preview ?? null,
    updatedAt: iso(t.last_message_at ?? t.created_at),
    createdAt: iso(t.created_at),
  };
}

export function messageView(m: Message) {
  return {
    id: String(m.id),
    from: m.author_type,
    name: m.author_type === "admin" ? m.author_name || "Support team" : m.author_type === "ai" ? "Support assistant" : m.author_type === "system" ? null : "You",
    body: m.body,
    at: iso(m.created_at),
    attachments: m.attachments,
  };
}

export type TicketCard = ReturnType<typeof ticketCard>;
export type MessageView = ReturnType<typeof messageView>;
