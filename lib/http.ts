import { NextResponse } from "next/server";

export function ok<T extends object>(data: T, status = 200) {
  return NextResponse.json({ ok: true, ...data }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function fail(message: string, status = 400, extra: object = {}) {
  return NextResponse.json({ ok: false, message, ...extra }, { status, headers: { "Cache-Control": "private, no-store" } });
}

/** Cookie-authenticated writes must come from this site. */
export function badOrigin(request: Request): NextResponse | null {
  if (["GET", "HEAD"].includes(request.method)) return null;
  const origin = request.headers.get("origin");
  // Allowed: any origin listed in APP_ORIGIN (comma-separated), or the host the request was sent to
  // (works for http://IP:port and for a domain proxied by nginx without extra config).
  const listed = (process.env.APP_ORIGIN || "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const allowed = [...listed, ...(host ? [`https://${host}`, `http://${host}`] : [])];
  const same = origin !== null && allowed.includes(origin);
  if (!same || request.headers.get("sec-fetch-site") === "cross-site") return fail("Invalid request origin", 403);
  return null;
}

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}

export function clientIp(request: Request) {
  const raw = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "unknown";
  return raw.split(",")[0].trim().slice(0, 45);
}

export const isEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
