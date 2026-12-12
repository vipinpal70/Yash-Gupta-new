import { getAdmin } from "@/lib/auth/admin";
import { one } from "@/lib/db";
import { getMember } from "@/lib/member/session";
import { getAttachment, readAttachmentFile } from "@/lib/support/files";

export const dynamic = "force-dynamic";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });

/** GET: a support image, for the member whose ticket (or upload) it is, or any Spaceship admin. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const a = await getAttachment(id).catch(() => null);
  if (!a) return notFound();

  let allowed = !!(await getAdmin().catch(() => null));
  if (!allowed) {
    const m = await getMember().catch(() => null);
    if (m) {
      const pid = String(m.person.id);
      if (String(a.person_id ?? "") === pid) allowed = true;
      else if (a.ticket_id) allowed = !!(await one("SELECT 1 FROM support_tickets WHERE id = ? AND person_id = ?", [a.ticket_id, pid]));
    }
  }
  if (!allowed) return notFound();

  try {
    const data = await readAttachmentFile(a);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": a.mime_type,
        "Content-Length": String(data.length),
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": `inline; filename="${a.filename.replace(/"/g, "")}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      },
    });
  } catch {
    return notFound();
  }
}
