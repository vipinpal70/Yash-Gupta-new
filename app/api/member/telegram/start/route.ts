import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { startTelegramLogin, TG_PURPOSES, type TgPurpose } from "@/lib/member/telegramLogin";

export const dynamic = "force-dynamic";

/**
 * Starts "Log in with Telegram" (purpose login | connect | confirm). Returns the t.me start link of the video
 * delivery bot and a token the browser polls with (/api/member/telegram/poll).
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const body = await readJson<{ purpose?: string; next?: string }>(req);
  const purpose = TG_PURPOSES.includes(body.purpose as TgPurpose) ? (body.purpose as TgPurpose) : "login";
  const r = await startTelegramLogin({ purpose, next: String(body.next ?? ""), ip: clientIp(req), ua: req.headers.get("user-agent")?.slice(0, 255) ?? null });
  if (!r.ok) return fail(r.message, r.status, r.next ? { next: r.next } : {});
  return ok({ token: r.token, url: r.url, expiresIn: r.expiresIn });
});
