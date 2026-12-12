import { rows } from "@/lib/db";
import { ok } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";
import { getSupportConfig } from "@/lib/support/config";
import { memberUnread } from "@/lib/support/tickets";

export const dynamic = "force-dynamic";

/** GET: what the support widget needs to start: signed in or not, greeting, subjects, FAQs and unread replies. */
export const GET = handle(async () => {
  const [m, c] = await Promise.all([getMember(), getSupportConfig()]);
  if (!m) return ok({ signedIn: false, enabled: c.enabled, greeting: c.greeting });
  const [faqs, unread] = await Promise.all([
    rows<{ id: number; category: string | null; question: string; answer: string }>(
      "SELECT id, category, question, answer FROM support_faqs WHERE is_published = 1 ORDER BY sort_order, id LIMIT 200",
    ),
    memberUnread(m.person.id),
  ]);
  return ok({
    signedIn: true,
    enabled: c.enabled,
    greeting: c.greeting,
    subjects: c.subjects,
    faqs: faqs.map((f) => ({ ...f, id: String(f.id) })),
    unread,
    name: (m.person.full_name || "").trim().split(/\s+/)[0] || null,
  });
});
