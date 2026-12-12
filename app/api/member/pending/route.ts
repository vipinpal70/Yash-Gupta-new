import { badOrigin, ok } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { savePending } from "@/lib/member/link";

export const dynamic = "force-dynamic";

/** Cancels a pending sign-in (email code / Telegram confirmation): "Use a different account". */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  await savePending(null);
  return ok({});
});
