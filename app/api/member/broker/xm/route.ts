import { isLoginId, lookupXmTrader } from "@/lib/brokers/xm";
import { badOrigin, clientIp, fail, readJson } from "@/lib/http";
import { brokerUnavailable, handle, notAffiliated, rateLimit } from "@/lib/member/checks";
import { brokersReady, signupUrl } from "@/lib/member/config";
import { decideAndFinish, readCtx } from "@/lib/member/flow";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * XM, to log in or to connect: { loginId, intent?, next? } (MT5 account ID). The account must be validated under
 * the partner link. If it already belongs to a person with Telegram, signing in needs Telegram confirmation.
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const s = await getSettings();
  if (!brokersReady(s).xm) return fail("XM isn’t available right now.", 404);

  const body = await readJson<{ loginId?: string; intent?: string; next?: string }>(req);
  const ctx = await readCtx(body);
  if (ctx instanceof Response) return ctx;
  const loginId = String(body.loginId ?? "").replace(/\s+/g, "");
  if (!isLoginId(loginId)) return fail("Enter your XM MT5 account ID (numbers only).");

  const ip = clientIp(req);
  const limited = await rateLimit(ip);
  if (limited) return limited;
  const actorId = ctx.actor ? String(ctx.actor.person.id) : null;

  let trader: Awaited<ReturnType<typeof lookupXmTrader>>;
  try {
    trader = await lookupXmTrader(loginId, s);
  } catch (e) {
    return brokerUnavailable("xm", loginId, ip, e, actorId);
  }
  // "validated" is XM's affiliation flag: a non-validated account isn't under the partner link.
  if (!trader || !trader.validated) return notAffiliated("xm", loginId, ip, signupUrl(s, "xm"), "We couldn’t find this XM account under Yash Gupta’s partner link.", actorId);

  return decideAndFinish({
    s,
    ctx,
    broker: "xm",
    ref: loginId,
    ip,
    save: { externalClientId: loginId, affiliated: true, status: trader.archived ? "archived" : "active" },
    raw: { trader },
    person: {},
  });
});
