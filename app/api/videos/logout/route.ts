import { badOrigin, ok } from "@/lib/http";
import { destroyMemberSession } from "@/lib/member/session";
import { handle } from "@/lib/videos/route";

export const dynamic = "force-dynamic";

/** Signs the member out on this browser (the exclusive videos page uses the one website login). */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  await destroyMemberSession();
  return ok({});
});
