import "server-only";
import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";

/* Helpers for /spaceship server actions: read form fields and redirect back with a flash message. */

export const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const intOf = (f: FormData, k: string, fallback = 0) => {
  const n = Number(str(f, k));
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};
export const checked = (f: FormData, k: string) => f.get(k) != null && f.get(k) !== "0";

/** Redirects to `path` with ?ok=… or ?err=… (shown by <Flash/>). Never returns. Replaces the history entry, so Back
 *  (and closing a detail modal) skips the form result instead of stepping through it. */
export function back(path: string, kind: "ok" | "err", msg: string): never {
  revalidatePath(path.split("?")[0]);
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(msg)}`, RedirectType.replace);
}
