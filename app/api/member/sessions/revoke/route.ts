import { exec } from "@/lib/db";
import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";

/** Signs out one other device of the signed-in member: { id } (a member_sessions id). */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const body = await readJson<{ id?: unknown }>(req);
  const id = String(body.id ?? "");
  if (!/^\d{1,20}$/.test(id)) return fail("Unknown session.");
  if (id === String(m.session.id)) return fail("Use “Sign out” to sign out of this device.");
  const r = await exec("UPDATE member_sessions SET revoked_at = UTC_TIMESTAMP(), revoked_by = 'member' WHERE id = ? AND person_id = ? AND revoked_at IS NULL", [id, m.person.id]);
  if (!r.affectedRows) return fail("This session is already signed out.", 404);
  await logActivity({ source: "website", action: "member.session_revoked", actorType: "user", personId: m.person.id, target: `session:${id}`, summary: "Signed out another device", ip: clientIp(req) });
  return ok({});
});
