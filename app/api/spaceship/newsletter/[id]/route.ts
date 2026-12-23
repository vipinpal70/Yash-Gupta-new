import { requireAdmin } from "@/lib/auth/admin";
import { getEditionHtml } from "@/lib/newsletter/admin";
import { HERO_CID } from "@/lib/newsletter/render.mjs";

/* The built HTML of a newsletter edition, for "Preview" in Spaceship → Newsletter (admins only). */

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { response } = await requireAdmin(request);
  if (response) return response;
  const e = await getEditionHtml(Number((await params).id) || 0);
  if (!e?.html) return new Response("This edition hasn’t been built yet.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  const html = e.html
    .replaceAll(`cid:${HERO_CID}`, "/newsletter/hero.png")
    .replaceAll("%%UNSUBSCRIBE_URL%%", "/newsletter/unsubscribe?preview=1")
    .replaceAll("%%REF%%", "preview");
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      // The email's own markup only: no scripts, and links open outside Spaceship.
      "content-security-policy": "default-src 'none'; img-src https: data: 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
      "x-frame-options": "SAMEORIGIN",
    },
  });
}
