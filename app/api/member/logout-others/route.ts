import { exec } from "@/lib/db";
import { badOrigin, clientIp, fail, ok } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";

/** "Sign out of all other devices": revokes every session of this member except this browser's. */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const r = await exec(
    "UPDATE member_sessions SET revoked_at = UTC_TIMESTAMP(), revoked_by = 'member' WHERE person_id = ? AND id <> ? AND revoked_at IS NULL",
    [m.person.id, m.session.id],
  );
  await logActivity({ source: "website", action: "member.sessions_revoked", actorType: "user", personId: m.person.id, summary: `Signed out of ${r.affectedRows} other device(s)`, ip: clientIp(req) });
  return ok({ revoked: r.affectedRows });
});
