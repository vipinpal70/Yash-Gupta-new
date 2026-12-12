import { scalar } from "@/lib/db";
import { badOrigin, fail, ok, readJson } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { getMember, type Member } from "@/lib/member/session";
import { personLabel } from "@/lib/people";
import { cleanBody, messageView, ticketCard } from "@/lib/support/member";
import { addMessage, getMessages, getTicket, setTicket, type Ticket } from "@/lib/support/tickets";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Owned = { error: Response } | { m: Member; t: Ticket };

async function ownTicket(ctx: Ctx): Promise<Owned> {
  const m = await getMember();
  if (!m) return { error: fail("Please log in to use support.", 401, { code: "signed_out" }) };
  const { id } = await ctx.params;
  const t = /^\d+$/.test(id) ? await getTicket(id) : null;
  if (!t || String(t.person_id) !== String(m.person.id)) return { error: fail("Ticket not found.", 404) };
  return { m, t };
}

/** GET: one ticket with its messages. Marks it read. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const r = await ownTicket(ctx);
  if ("error" in r) return r.error;
  await setTicket(r.t.id, "member_seen_at = UTC_TIMESTAMP()");
  const messages = await getMessages(r.t.id);
  return ok({ ticket: { ...ticketCard(r.t), unread: false }, messages: messages.map(messageView) });
});

/**
 * POST { body?, attachments? }  reply in the ticket (reopens a closed one)
 * POST { action: "close" }      close the ticket
 */
export const POST = handle(async (request: Request, ctx: Ctx) => {
  const bad = badOrigin(request);
  if (bad) return bad;
  const r = await ownTicket(ctx);
  if ("error" in r) return r.error;
  const { m, t } = r;
  const b = await readJson<{ action?: unknown; body?: unknown; attachments?: unknown }>(request);

  if (b.action === "close") {
    if (t.status !== "closed") {
      await setTicket(t.id, "status = 'closed', closed_at = UTC_TIMESTAMP(), closed_by = 'member', ai_pending = 0");
      await addMessage(t.id, { type: "system" }, "Ticket closed by the member.");
    }
    return ok({});
  }
  const body = cleanBody(b.body);
  const hasFiles = Array.isArray(b.attachments) && b.attachments.length > 0;
  if (!body && !hasFiles) return fail("Write a message or attach an image.");
  if (body.length > 4000) return fail("Please keep your message under 4,000 characters.");
  const recent = await scalar(
    "SELECT COUNT(*) FROM support_messages s JOIN support_tickets t ON t.id = s.ticket_id WHERE t.person_id = ? AND s.author_type = 'user' AND s.created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR",
    [m.person.id],
  );
  if (recent >= 60) return fail("You’re sending messages too quickly. Please wait a little.", 429);

  await addMessage(t.id, { type: "user", name: personLabel(m.person), personId: m.person.id }, body, b.attachments);
  return ok({});
});
