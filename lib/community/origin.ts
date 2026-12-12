import "server-only";
import { headers } from "next/headers";
import { getSettings } from "../settings";
import { normalizeUrl } from "../vip/config";

/*
 * The public address of the website, used to build links that leave the site and come back
 * (Discord redirect URI, the video bot webhook, links in bot messages).
 *   1. site.public_url (set in Spaceship → Settings → Telegram bots)
 *   2. the legacy discord.public_url (only if site.public_url is empty)
 *   3. the address this request came in on (reverse-proxy headers respected)
 */

const firstHeader = (v: string | null) => v?.split(",")[0].trim() || null;

/** Origin of an incoming request, respecting x-forwarded-* headers. */
export function requestOrigin(req: Request) {
  const url = new URL(req.url);
  const host = firstHeader(req.headers.get("x-forwarded-host")) || req.headers.get("host") || url.host;
  const proto = firstHeader(req.headers.get("x-forwarded-proto")) || url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

/** Same, for server components and server actions. */
export async function headersOrigin() {
  const h = await headers();
  const host = firstHeader(h.get("x-forwarded-host")) || h.get("host") || "localhost:3000";
  const proto = firstHeader(h.get("x-forwarded-proto")) || (/^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

/** The configured public origin ("" when neither setting is set). */
export async function configuredSiteOrigin() {
  const s = await getSettings();
  return normalizeUrl(s["site.public_url"] || "") || normalizeUrl(s["discord.public_url"] || "");
}

/** The public origin: configured, else from the request (or the current request's headers). */
export async function siteOrigin(req?: Request) {
  return (await configuredSiteOrigin()) || (req ? requestOrigin(req) : await headersOrigin());
}

/** Only same-site paths are allowed as "come back here" targets. */
export function safeReturnPath(v: string | null | undefined, fallback = "/account") {
  const p = String(v ?? "").trim();
  if (!p.startsWith("/") || p.startsWith("//") || p.startsWith("/\\") || p.length > 200 || /[\s<>"']/.test(p)) return fallback;
  return p;
}
