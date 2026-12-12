import { badOrigin, clientIp, ok, readJson } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { pollTelegramLogin } from "@/lib/member/telegramLogin";

export const dynamic = "force-dynamic";

/**
 * Polled by the browser that started a Telegram login (every ~2 s). Once the bot recorded "Yes", the first poll
 * completes the login / connect / confirmation in this browser and returns where to go.
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const { token } = await readJson<{ token?: string }>(req);
  return ok(await pollTelegramLogin(String(token ?? ""), clientIp(req)));
});
