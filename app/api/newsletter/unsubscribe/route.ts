import { NextResponse } from "next/server";
import { requestOrigin } from "@/lib/community/origin";
import { exec } from "@/lib/db";
import { clientIp } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { verifyUnsubscribe } from "@/lib/newsletter/unsubscribe.mjs";

/*
 * Newsletter unsubscribe, for two callers:
 *   - Mail apps (RFC 8058 one-click): POST with body "List-Unsubscribe=One-Click" from the List-Unsubscribe header.
 *     They post from their own servers, so there is no same-site origin check here; the HMAC in ?e&t is what
 *     makes the request trustworthy, and it only ever unsubscribes the address it was signed for.
 *   - The confirm button on /newsletter/unsubscribe: a normal form POST, answered with a redirect back to the page.
 * GET never unsubscribes (link scanners fetch URLs); it just sends people to the confirm page.
 */

const noStore = { "Cache-Control": "private, no-store" };

function pageUrl(request: Request, params: URLSearchParams) {
  const url = new URL("/newsletter/unsubscribe", requestOrigin(request));
  url.search = params.toString();
  return url;
}

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  return NextResponse.redirect(pageUrl(request, new URLSearchParams({ e: q.get("e") ?? "", t: q.get("t") ?? "" })), { status: 303, headers: noStore });
}

export async function POST(request: Request) {
  const q = new URL(request.url).searchParams;
  const e = q.get("e") ?? "";
  const t = q.get("t") ?? "";
  const body = await request.text().catch(() => "");
  const oneClick = /(^|&)List-Unsubscribe=One-Click(&|$)/i.test(body.trim());
  const email = verifyUnsubscribe(e, t);

  if (!email) {
    if (oneClick) return new NextResponse("Invalid unsubscribe link", { status: 400, headers: noStore });
    return NextResponse.redirect(pageUrl(request, new URLSearchParams({ e, t })), { status: 303, headers: noStore });
  }

  try {
    const res = await exec("INSERT IGNORE INTO newsletter_unsubscribes (email, source) VALUES (?, ?)", [email, oneClick ? "one_click" : "link"]);
    if (res.affectedRows > 0) {
      await logActivity({ source: "newsletter", action: "newsletter.unsubscribe", actorType: "user", target: email, summary: `${email} unsubscribed from the newsletters (${oneClick ? "one-click" : "unsubscribe page"})`, ip: clientIp(request) });
    }
  } catch (err) {
    console.error("[newsletter] unsubscribe failed:", (err as Error).message);
    if (oneClick) return new NextResponse("Could not unsubscribe right now, please try again", { status: 503, headers: noStore });
    return new NextResponse("Something went wrong. Please try the link again in a minute.", { status: 503, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
  }

  if (oneClick) return new NextResponse("Unsubscribed", { status: 200, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
  return NextResponse.redirect(pageUrl(request, new URLSearchParams({ e, t, done: "1" })), { status: 303, headers: noStore });
}
