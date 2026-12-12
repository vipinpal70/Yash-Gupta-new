"use server";

import { requireAdminAction } from "@/lib/auth/admin";
import { revokeMemberSessions } from "@/lib/member/session";
import { back, str } from "@/lib/spaceship/actions";

/* Server actions for website member logins, from /spaceship → People → a person. */

/** "Sign out everywhere": revokes every website session of the person (logged as admin.member_sessions_revoked). */
export async function signOutEverywhere(form: FormData) {
  const admin = await requireAdminAction("people.manage");
  const id = str(form, "id");
  const path = `/spaceship/people/${/^\d+$/.test(id) ? id : ""}`;
  if (!/^\d+$/.test(id)) back("/spaceship/people", "err", "Unknown person");
  const n = await revokeMemberSessions(id, admin.username);
  back(path, "ok", n ? `Signed out of ${n} website session${n === 1 ? "" : "s"}` : "No active website sessions");
}
