/*
 * `?next=` after login must be a path on this site: "/account", "/exclusive?x=1". Anything else
 * (absolute URLs, protocol-relative "//evil.com", backslashes, API routes) falls back to the default.
 */
export function safeNext(v: unknown, fallback = "/account"): string {
  if (typeof v !== "string") return fallback;
  const s = v.trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\") || s.length > 300) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(s)) return fallback;
  if (s.startsWith("/api/") || s === "/login" || s.startsWith("/login?") || s.startsWith("/spaceship")) return fallback;
  return s;
}

/** Adds query parameters to a local path that may already have some. */
export function withQuery(path: string, params: Record<string, string | null | undefined>) {
  const [base, hash = ""] = path.split("#");
  const [p, q = ""] = base.split("?");
  const sp = new URLSearchParams(q);
  for (const [k, v] of Object.entries(params)) if (v != null) sp.set(k, v);
  const qs = sp.toString();
  return `${p}${qs ? `?${qs}` : ""}${hash ? `#${hash}` : ""}`;
}
