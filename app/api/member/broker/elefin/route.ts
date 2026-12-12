import { lookupClient } from "@/lib/brokers/elefin";
import { badOrigin, clientIp, fail, readJson } from "@/lib/http";
import { brokerUnavailable, handle, notAffiliated, rateLimit } from "@/lib/member/checks";
import { brokersReady, signupUrl } from "@/lib/member/config";
import { decideAndFinish, readCtx } from "@/lib/member/flow";
import { isEmail, normalizeEmail } from "@/lib/people";
import { getSettings } from "@/lib/settings";
import { sqlDate } from "@/lib/videos/verify";

export const dynamic = "force-dynamic";

/**
 * Elefin, to log in or to connect to the signed-in member: { email, intent?: "login" | "connect", next? }.
 * The email must be an Elefin client under the partner link; ownership is then proven with an email code
 * (when Resend is configured), or Telegram confirmation, see lib/member/flow.ts.
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const s = await getSettings();
  if (!brokersReady(s).elefin) return fail("Elefin isn’t available right now.", 404);

  const body = await readJson<{ email?: string; intent?: string; next?: string }>(req);
  const ctx = await readCtx(body);
  if (ctx instanceof Response) return ctx;
  const email = normalizeEmail(String(body.email ?? ""));
  if (!isEmail(email)) return fail("Please enter a valid email address.");

  const ip = clientIp(req);
  const limited = await rateLimit(ip);
  if (limited) return limited;
  const actorId = ctx.actor ? String(ctx.actor.person.id) : null;

  let r: Awaited<ReturnType<typeof lookupClient>>;
  try {
    r = await lookupClient(email, s);
  } catch (e) {
    return brokerUnavailable("elefin", email, ip, e, actorId);
  }
  if (!r.found) return notAffiliated("elefin", email, ip, signupUrl(s, "elefin"), "We couldn’t find an Elefin account with this email under Yash Gupta’s partner link.", actorId);

  const c = r.client;
  return decideAndFinish({
    s,
    ctx,
    broker: "elefin",
    ref: email,
    ip,
    save: {
      externalClientId: c.client_id,
      email,
      name: c.name || null,
      country: c.country || null,
      affiliated: !!c.affiliated,
      status: c.status || null,
      lots: Number(c.trading?.lots ?? 0),
      netDeposit: c.funding?.net_deposit ?? null,
      balance: c.accounts?.balance ?? null,
      trades: c.trading?.trades ?? null,
      lastTradeAt: sqlDate(c.trading?.last_trade_at),
    },
    raw: r.raw,
    person: { email, full_name: c.name || null, country: c.country || null },
    prefetchedElefin: c,
  });
});
