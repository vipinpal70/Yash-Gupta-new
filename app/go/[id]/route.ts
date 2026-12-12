import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { exec, one } from "@/lib/db";
import { clientIp } from "@/lib/http";

/** /go/<partner id>: counts the click, then redirects to the partner's sign-up link. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await one<{ id: number; url: string }>("SELECT id, url FROM partners WHERE id = ? AND is_active = 1", [Number(id) || 0]);
  if (!p) return NextResponse.redirect(new URL("/partners", request.url));
  try {
    const ipHash = createHash("sha256").update(`${clientIp(request)}|${process.env.SESSION_SECRET ?? ""}`).digest("hex");
    await exec("INSERT INTO partner_clicks (partner_id, referrer, ip_hash) VALUES (?, ?, ?)", [p.id, request.headers.get("referer")?.slice(0, 255) ?? null, ipHash]);
    await exec("UPDATE partners SET clicks = clicks + 1 WHERE id = ?", [p.id]);
  } catch {
    /* never block the redirect */
  }
  return NextResponse.redirect(p.url, 302);
}
