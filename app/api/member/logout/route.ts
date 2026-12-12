import { badOrigin, ok } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { destroyMemberSession } from "@/lib/member/session";

export const dynamic = "force-dynamic";

/** Signs out this browser (logged as member.logout by destroyMemberSession). */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  await destroyMemberSession();
  return ok({});
});
