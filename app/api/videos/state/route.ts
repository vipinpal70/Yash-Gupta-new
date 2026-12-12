import { ok } from "@/lib/http";
import { publicConfig } from "@/lib/videos/config";
import { deliveryBlockReason, telegramName } from "@/lib/videos/members";
import { currentVideoMember, handle } from "@/lib/videos/route";

export const dynamic = "force-dynamic";

/** Public page settings and where the signed-in member stands (signed in, eligible, Telegram). */
export const GET = handle(async () => {
  const [config, cur] = await Promise.all([publicConfig(), currentVideoMember()]);
  const v = cur?.video ?? null;
  return ok({
    settings: config,
    signedIn: !!cur,
    eligible: !!v && !!v.eligible && v.status === "active" && !v.person_blocked,
    canReceive: !!v && !deliveryBlockReason(v),
    telegram: cur?.member.person.telegram_id
      ? { username: cur.member.person.telegram_username, name: v ? telegramName(v) : cur.member.person.telegram_first_name }
      : null,
  });
});
