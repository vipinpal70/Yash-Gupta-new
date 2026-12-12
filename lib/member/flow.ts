import "server-only";
import { fail, ok } from "../http";
import { logActivity } from "../log";
import { BROKERS, getBrokerAccount, getPerson, type Broker, type Person } from "../people";
import type { Settings } from "../settings";
import { accountTaken, blockedPerson } from "./checks";
import { emailOtpReady, telegramLoginReady } from "./config";
import { finishLink, productSummary, savePending, type FinishResult, type LinkIntent, type PersonFields, type SaveData } from "./link";
import { safeNext } from "./next";
import { issueMemberOtp } from "./otp";
import { getMember, type Member } from "./session";

/*
 * The shared decision every broker route makes once the broker confirmed the account is under the partner link:
 * who owns it, which extra proof (if any) is needed, then finishLink().
 *
 *   CoinSwitch        phone → SMS → PIN already proves ownership                    → finish
 *   Elefin            email codes can be sent                                      → email code (pending)
 *                     no email codes, account new or its person has no Telegram    → finish
 *                     no email codes, its person has Telegram                      → Telegram confirmation (pending)
 *   XM                its person has Telegram                                      → Telegram confirmation (pending)
 *                     otherwise                                                    → finish
 *   connect           already mine → finish (re-check)
 *                     Elefin account on my verified login email → finish (the inbox is already proven)
 *                     belongs to an older profile → Elefin email code / CoinSwitch SMS + PIN, then that profile is
 *                     reclaimed (foldIntoOwner); other brokers → refused (an XM ID alone proves nothing)
 *
 * Members log in with email + code (app/api/member/email/*); "login" through a broker is refused.
 */

export type Ctx = { intent: LinkIntent; actor: Member | null; next: string };

/** intent / signed-in member / next from the request body. Returns a Response when connecting while signed out. */
export async function readCtx(body: { intent?: unknown; next?: unknown }): Promise<Ctx | Response> {
  const intent: LinkIntent = body.intent === "connect" ? "connect" : "login";
  if (intent === "login") return fail("Log in with your email first, then connect your broker account from My account.", 400, { code: "email_login" });
  const actor = await getMember();
  if (!actor) return fail("Please log in again to connect an account.", 401, { code: "signed_out" });
  return { intent, actor, next: safeNext(body.next, "/account") };
}

export function doneResponse(r: Extract<FinishResult, { ok: true }>, ctx: Ctx) {
  return ok({
    step: "done",
    intent: ctx.intent,
    next: ctx.next,
    created: r.created,
    connected: r.connected,
    products: productSummary(r.refresh),
    checkFailed: r.refresh.errors.length > 0,
  });
}

export async function decideAndFinish(o: {
  s: Settings;
  ctx: Ctx;
  broker: Broker;
  ref: string;
  ip: string;
  save: SaveData;
  raw?: unknown;
  person: PersonFields;
  /** The broker login itself proved ownership (CoinSwitch SMS + PIN). */
  ownershipProven?: boolean;
  phoneVerified?: boolean;
  prefetchedElefin?: Parameters<typeof finishLink>[0]["prefetchedElefin"];
}): Promise<Response> {
  const { s, ctx, broker, ref, ip } = o;
  const existing = await getBrokerAccount(broker, ref);
  const owner: Person | null = existing ? await getPerson(existing.person_id) : null;
  const ownerId = owner ? String(owner.id) : null;
  const actorId = ctx.actor ? String(ctx.actor.person.id) : null;

  if (ctx.intent === "connect") {
    // Someone else's account can only be reclaimed with strong proof: the Elefin email code or CoinSwitch SMS + PIN.
    const reclaimable = (broker === "elefin" && emailOtpReady(s)) || o.ownershipProven;
    if (ownerId && ownerId !== actorId && !reclaimable) return accountTaken(broker, ref, ip, ownerId, actorId);
  } else if (owner?.is_blocked) {
    return blockedPerson(String(owner.id), ip, `${BROKERS[broker]} ${ref}`);
  }

  const alreadyMine = ctx.intent === "connect" && !!ownerId && ownerId === actorId;
  const actorEmail = ctx.actor?.person.email_verified_at && ctx.actor.person.email ? ctx.actor.person.email.trim().toLowerCase() : null;
  const ownInbox = broker === "elefin" && ctx.intent === "connect" && !!actorEmail && actorEmail === ref.toLowerCase();
  let via = o.ownershipProven ? "SMS + PIN" : alreadyMine ? "already connected" : ownInbox ? "login email" : "broker check";

  if (!o.ownershipProven && !alreadyMine && !ownInbox) {
    if (broker === "elefin" && emailOtpReady(s)) {
      let sent: Awaited<ReturnType<typeof issueMemberOtp>>;
      try {
        sent = await issueMemberOtp(s, ref, ip);
      } catch {
        return fail("We couldn’t send the verification email. Please try again in a few minutes.", 502);
      }
      // A cooldown still lets them type the code that was already sent.
      if (!sent.ok && !sent.retryAfter) return fail(sent.error, 429);
      await savePending({ intent: ctx.intent, broker, ref, actorId, ownerId, proof: "email", email: ref, save: o.save, person: o.person, next: ctx.next });
      if (sent.ok)
        await logActivity({ source: "website", action: "member.otp_sent", actorType: "user", personId: ownerId ?? actorId, target: `elefin:${ref}`, summary: `Sign-in code sent to ${ref}`, ip });
      return ok({ step: "email_otp", email: ref, retryAfter: sent.ok ? 60 : sent.retryAfter ?? 60 });
    }
    if (ctx.intent === "login" && owner?.telegram_id) {
      if (!telegramLoginReady(s))
        return fail("This account is protected with Telegram, but Telegram login isn’t available right now. Please try again later or contact support.", 503);
      await savePending({ intent: "login", broker, ref, actorId: null, ownerId, proof: "telegram", telegramId: String(owner.telegram_id), save: o.save, person: o.person, next: ctx.next });
      await logActivity({ source: "website", action: "member.telegram_confirm_required", actorType: "user", personId: ownerId, target: `${broker}:${ref}`, summary: `${BROKERS[broker]} sign-in needs Telegram confirmation`, ip });
      return ok({ step: "telegram_confirm", username: owner.telegram_username ? maskUsername(owner.telegram_username) : null });
    }
    if (broker === "elefin") via = "broker check (email codes not configured)";
  }

  const r = await finishLink({
    intent: ctx.intent,
    broker,
    ref,
    actorId,
    ownerId,
    save: o.save,
    raw: o.raw,
    person: o.person,
    ip,
    via,
    phoneVerified: o.phoneVerified,
    prefetchedElefin: o.prefetchedElefin,
  });
  if (!r.ok) return r.response;
  await savePending(null);
  return doneResponse(r, ctx);
}

/** "@ya•••ta" so the confirmation screen hints which Telegram account to use without revealing it. */
function maskUsername(u: string) {
  if (u.length <= 4) return `@${u[0]}•••`;
  return `@${u.slice(0, 2)}•••${u.slice(-2)}`;
}
