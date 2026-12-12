"use client";

export type VipAction = "kick" | "ban" | "allow";
export type PersonResult = { personId: string; label: string; done: string[]; failed: { where: string; error: string }[]; skipped: boolean };
export type RunSummary = { results: PersonResult[]; stopped?: string };

const CHUNK = 5;

/**
 * Sends kick / ban / allow for many people in small chunks so large selections show progress
 * and no single request runs too long.
 */
export async function runVipAction(opts: {
  action: VipAction;
  personIds: string[];
  reason?: string;
  source?: "members" | "cleanup";
  onProgress?: (done: number, total: number) => void;
}): Promise<RunSummary> {
  const results: PersonResult[] = [];
  const total = opts.personIds.length;
  opts.onProgress?.(0, total);
  for (let i = 0; i < total; i += CHUNK) {
    const chunk = opts.personIds.slice(i, i + CHUNK);
    const res = await fetch("/api/spaceship/vip/members/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: opts.action, personIds: chunk, reason: opts.reason, source: opts.source }),
    }).catch(() => null);
    if (res?.status === 401) {
      window.location.assign("/spaceship/login");
      return { results, stopped: "Signed out" };
    }
    const data = (await res?.json().catch(() => null)) as { ok?: boolean; message?: string; results?: PersonResult[] } | null;
    if (!res?.ok || !data?.results) return { results, stopped: data?.message ?? "Request failed" };
    results.push(...data.results);
    opts.onProgress?.(Math.min(i + CHUNK, total), total);
  }
  return { results };
}

/** One-line outcome for a toast / banner. */
export function summarize(action: VipAction, s: RunSummary) {
  const changed = s.results.filter((r) => r.done.length);
  const failed = s.results.filter((r) => r.failed.length);
  const skipped = s.results.filter((r) => r.skipped);
  const verb = { kick: "Kicked", ban: "Banned", allow: "Allowed rejoin for" }[action];
  const parts: string[] = [];
  if (changed.length) parts.push(`${verb} ${changed.length} ${changed.length === 1 ? "person" : "people"}`);
  if (skipped.length) parts.push(`${skipped.length} had nothing to ${action === "allow" ? "lift" : action}`);
  if (failed.length) parts.push(`${failed.length} failed: ${failed.map((f) => `${f.label} (${f.failed.map((x) => `${x.where}: ${x.error}`).join("; ")})`).join(" · ")}`);
  if (s.stopped) parts.push(`stopped early: ${s.stopped}`);
  return { ok: !failed.length && !s.stopped, text: parts.join(" · ") || "Nothing to do." };
}
