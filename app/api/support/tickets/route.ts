import { scalar } from "@/lib/db";
import { badOrigin, fail, ok, readJson } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";
import { personLabel } from "@/lib/people";
import { getSupportConfig } from "@/lib/support/config";
import { cleanBody, ticketCard } from "@/lib/support/member";
import { createTicket, listMemberTickets } from "@/lib/support/tickets";

export const dynamic = "force-dynamic";

/** GET: the member's tickets (newest activity first, closed last). */
export const GET = handle(async () => {
  const m = await getMember();
  if (!m) return fail("Please log in to use support.", 401, { code: "signed_out" });
  const list = await listMemberTickets(m.person.id);
  return ok({ tickets: list.map(ticketCard) });
});

/** POST { subject, body, attachments? }: raise a ticket. Tickets are answered by the team (the AI lives in Ask AI). */
export const POST = handle(async (request: Request) => {
  const bad = badOrigin(request);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in to use support.", 401, { code: "signed_out" });
  const c = await getSupportConfig();
  if (!c.enabled) return fail("Support is closed right now. Please try again later.", 503);

  const b = await readJson<{ subject?: unknown; body?: unknown; attachments?: unknown }>(request);
  const subject = String(b.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const body = cleanBody(b.body);
  const hasFiles = Array.isArray(b.attachments) && b.attachments.length > 0;
  if (!subject) return fail("Pick what your question is about.");
  if (!body && !hasFiles) return fail("Describe what you need help with.");
  if (body.length > 4000) return fail("Please keep your message under 4,000 characters.");

  const today = await scalar("SELECT COUNT(*) FROM support_tickets WHERE person_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY", [m.person.id]);
  if (today >= 10) return fail("You’ve raised a lot of tickets today. Please reply in an existing one instead.", 429);

  const category = c.subjects.includes(subject) ? subject : null;
  const id = await createTicket(m.person.id, { subject, category, body, attachments: b.attachments }, personLabel(m.person));
  await logActivity({ source: "support", action: "support.ticket_created", actorType: "user", personId: m.person.id, target: `ticket:${id}`, summary: `Raised support ticket #${id}: ${subject}` });
  return ok({ id: String(id) });
});
