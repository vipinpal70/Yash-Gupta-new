import "server-only";
import { exec, one, rows, scalar, transaction } from "../db";
import { attachmentsByMessage, claimAttachments, type Attachment } from "./files";

/*
 * Support tickets: a chat between a member, the AI assistant and the team.
 *   status       open (waiting for the team or the AI) | answered (last word from the team or the AI) | closed
 *   needs_human  the AI handed over, the member asked for a person, or the AI failed
 *   ai_paused    the AI no longer replies in this ticket
 */

export type TicketStatus = "open" | "answered" | "closed";
export type AuthorType = "user" | "admin" | "ai" | "system";

export type Ticket = {
  id: string;
  person_id: string;
  subject: string;
  category: string | null;
  status: TicketStatus;
  needs_human: number;
  ai_paused: number;
  ai_pending: number;
  message_count: number;
  last_message_at: string | null;
  last_message_by: AuthorType | null;
  member_seen_at: string | null;
  admin_seen_at: string | null;
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
};

export type Message = {
  id: string;
  ticket_id: string;
  author_type: AuthorType;
  author_name: string | null;
  body: string;
  ai_model: string | null;
  ai_tokens: number | null;
  created_at: string;
  attachments: Attachment[];
};

export const TICKET_STATUS: Record<TicketStatus, string> = { open: "Open", answered: "Answered", closed: "Closed" };

/** What the member sees: "Waiting for reply" while the team owes an answer. */
export function memberStatus(t: Pick<Ticket, "status" | "ai_pending">) {
  if (t.status === "closed") return { label: "Closed", tone: "muted" as const };
  if (t.status === "answered") return { label: "Replied", tone: "good" as const };
  return { label: t.ai_pending ? "Replying…" : "Waiting for reply", tone: "warn" as const };
}

/** "Needs a reply from the team": open, and the AI isn't writing one right now. */
export const NEEDS_TEAM_SQL = "(t.status = 'open' AND t.ai_pending = 0)";

export const isUnreadForMember = (t: Pick<Ticket, "last_message_by" | "last_message_at" | "member_seen_at">) =>
  (t.last_message_by === "admin" || t.last_message_by === "ai") && (!t.member_seen_at || (t.last_message_at ?? "") > t.member_seen_at);

export const getTicket = (id: string | number) => one<Ticket>("SELECT * FROM support_tickets WHERE id = ?", [id]);

export async function getMessages(ticketId: string | number): Promise<Message[]> {
  const list = await rows<Omit<Message, "attachments">>("SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY id", [ticketId]);
  const att = await attachmentsByMessage(list.map((m) => m.id));
  return list.map((m) => ({ ...m, attachments: att.get(String(m.id)) ?? [] }));
}

export const listMemberTickets = (personId: string | number) =>
  rows<Ticket & { preview: string | null }>(
    `SELECT t.*, (SELECT LEFT(m.body, 140) FROM support_messages m WHERE m.ticket_id = t.id AND m.author_type <> 'system' ORDER BY m.id DESC LIMIT 1) AS preview
     FROM support_tickets t WHERE t.person_id = ? ORDER BY t.status = 'closed', COALESCE(t.last_message_at, t.created_at) DESC LIMIT 100`,
    [personId],
  );

export const memberUnread = (personId: string | number) =>
  scalar(
    `SELECT COUNT(*) FROM support_tickets WHERE person_id = ? AND last_message_by IN ('admin', 'ai')
     AND (member_seen_at IS NULL OR member_seen_at < last_message_at)`,
    [personId],
  );

/** Tickets waiting on the team (Spaceship nav badge). */
export const supportAttention = () => scalar(`SELECT COUNT(*) FROM support_tickets t WHERE ${NEEDS_TEAM_SQL}`);

/**
 * Adds a message and moves the ticket along:
 *   user  → open (a closed ticket reopens)
 *   admin → answered; the team has taken over, so the AI stops replying
 *   ai    → answered, or open + needs_human when it hands over
 *   system→ status unchanged
 */
export async function addMessage(
  ticketId: string | number,
  author: { type: AuthorType; name?: string | null; model?: string | null; tokens?: number | null; personId?: string | number; admin?: string },
  body: string,
  attachmentIds: unknown = [],
  opts: { handoff?: boolean } = {},
) {
  const id = await transaction(async (tx) => {
    const r = await tx.exec("INSERT INTO support_messages (ticket_id, author_type, author_name, body, ai_model, ai_tokens) VALUES (?, ?, ?, ?, ?, ?)", [
      ticketId,
      author.type,
      author.name ?? null,
      body,
      author.model ?? null,
      author.tokens ?? null,
    ]);
    const set =
      author.type === "user"
        ? "status = 'open', closed_at = NULL, closed_by = NULL, member_seen_at = UTC_TIMESTAMP()"
        : author.type === "admin"
          ? "status = 'answered', needs_human = 0, ai_paused = 1, admin_seen_at = UTC_TIMESTAMP()"
          : author.type === "ai"
            ? opts.handoff
              ? "status = 'open', needs_human = 1, ai_paused = 1"
              : "status = 'answered'"
            : "";
    await tx.exec(
      `UPDATE support_tickets SET message_count = message_count + 1, last_message_at = UTC_TIMESTAMP(), last_message_by = ?${set ? `, ${set}` : ""} WHERE id = ?`,
      [author.type, ticketId],
    );
    return r.insertId;
  });
  if (author.personId || author.admin) await claimAttachments(attachmentIds, ticketId, id, { personId: author.personId, admin: author.admin });
  return id;
}

export async function createTicket(personId: string | number, input: { subject: string; category: string | null; body: string; attachments?: unknown }, authorName: string) {
  const r = await exec("INSERT INTO support_tickets (person_id, subject, category, status, last_message_at) VALUES (?, ?, ?, 'open', UTC_TIMESTAMP())", [
    personId,
    input.subject,
    input.category,
  ]);
  const ticketId = r.insertId;
  await addMessage(ticketId, { type: "user", name: authorName, personId }, input.body, input.attachments);
  return ticketId;
}

export const setTicket = (id: string | number, fields: string, params: unknown[] = []) => exec(`UPDATE support_tickets SET ${fields} WHERE id = ?`, [...params, id]);
