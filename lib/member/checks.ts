import "server-only";
import { one } from "../db";
import { fail } from "../http";
import { logActivity, recordIncident } from "../log";
import { BROKERS, logCheck, type Broker } from "../people";
import { PRODUCTS } from "./eligibility";

/* The parts every /api/member/* route shares: error wrapper, rate limit, logging and the standard rejections. */

/** Wraps a route: unexpected errors become a JSON 500 and an incident. */
export function handle<A extends unknown[]>(
  fn: (...args: A) => Promise<Response>,
) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (
        e &&
        typeof e === "object" &&
        "digest" in e &&
        String((e as { digest?: unknown }).digest).startsWith("NEXT_")
      )
        throw e;
      console.error("[member] route failed:", e);
      await recordIncident({
        source: "website",
        type: "site_error",
        reason: (e as Error)?.message?.slice(0, 255) ?? "Unknown error",
        details: { stack: (e as Error)?.stack?.slice(0, 2000) },
        error: e,
      });
      return fail(
        "Something went wrong on our side. Please try again in a moment.",
        500,
      );
    }
  };
}

/** Distinct broker accounts tried from one IP in 10 minutes (and a hard cap on all checks). */
const MAX_ACCOUNTS_PER_IP = 12;
const MAX_CHECKS_PER_IP = 150;

/**
 * Broker-check rate limit per IP, from verification_checks. Counting DISTINCT accounts means a member refreshing
 * their own accounts isn't punished, while someone trying many emails / IDs is stopped.
 */
export async function rateLimit(ip: string) {
  const r = await one<{ refs: number; total: number }>(
    "SELECT COUNT(DISTINCT broker, account_ref) AS refs, COUNT(*) AS total FROM verification_checks WHERE ip = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 10 MINUTE",
    [ip],
  );
  if (
    r &&
    (Number(r.refs) >= MAX_ACCOUNTS_PER_IP ||
      Number(r.total) >= MAX_CHECKS_PER_IP)
  ) {
    await logActivity({
      source: "website",
      action: "member.rate_limited",
      actorType: "user",
      summary: "Too many account checks from one IP",
      ip,
    });
    return fail(
      "Too many attempts. Please wait a few minutes and try again.",
      429,
    );
  }
  return null;
}

/** Logs one check per product (not_found / taken / error happen before refreshAccess). */
export async function logAttempt(
  broker: Broker,
  ref: string,
  ip: string,
  result: "not_found" | "taken" | "error",
  reason: string,
  personId?: string | null,
) {
  for (const product of PRODUCTS)
    await logCheck({
      product,
      source: "website",
      personId: personId ?? null,
      broker,
      account: ref,
      result,
      reason,
      ip,
    });
}

/** A broker API failure: logged as a check with result 'error', an incident, and a friendly 502. */
export async function brokerUnavailable(
  broker: Broker,
  ref: string,
  ip: string,
  e: unknown,
  personId?: string | null,
) {
  const msg = (e as Error)?.message ?? String(e);
  console.error(`[member] ${broker} check failed:`, e);
  await logAttempt(broker, ref, ip, "error", msg, personId);
  await recordIncident({
    source: "website",
    type:
      broker === "elefin"
        ? "elefin_api_error"
        : broker === "xm"
          ? "xm_api_error"
          : "coinswitch_api_error",
    personId,
    reason: msg.slice(0, 255),
    details: { account: ref },
  });
  return fail(
    `We couldn’t reach ${BROKERS[broker]} right now. Please try again in a few minutes.`,
    502,
  );
}

/** Not under the partner link: show the sign-up link. */
export async function notAffiliated(
  broker: Broker,
  ref: string,
  ip: string,
  signupUrl: string,
  message: string,
  personId?: string | null,
) {
  await logAttempt(broker, ref, ip, "not_found", message, personId);
  await logActivity({
    source: "website",
    action: "member.account_not_found",
    actorType: "user",
    personId,
    target: `${broker}:${ref}`.slice(0, 191),
    summary: `${BROKERS[broker]} ${ref}: not under the partner link`,
    ip,
  });
  await recordIncident({
    source: "website",
    type: "not_affiliated",
    personId,
    reason: `${BROKERS[broker]} account not under the partner link`,
    details: { account: ref },
  });
  if (!signupUrl)
    await recordIncident({
      source: "website",
      type: "referral_link_missing",
      reason: `${BROKERS[broker]} sign-up link is not set`,
    });
  return fail(message, 404, {
    code: "not_found",
    broker,
    signupUrl: signupUrl || null,
  });
}

/** The account already belongs to another person. */
export async function accountTaken(
  broker: Broker,
  ref: string,
  ip: string,
  ownerId: string,
  triedBy?: string | null,
) {
  await logAttempt(
    broker,
    ref,
    ip,
    "taken",
    `Owned by person #${ownerId}`,
    triedBy,
  );
  await logActivity({
    source: "website",
    action: "member.account_taken",
    actorType: "user",
    personId: triedBy ?? null,
    target: `${broker}:${ref}`.slice(0, 191),
    summary: `${BROKERS[broker]} ${ref} is already linked to person #${ownerId}`,
    ip,
  });
  await recordIncident({
    source: "website",
    type: "account_taken",
    personId: ownerId,
    reason:
      `${BROKERS[broker]} ${ref} tried from the website${triedBy ? ` by person #${triedBy}` : ""}`.slice(
        0,
        255,
      ),
    details: { account: ref, triedBy: triedBy ?? null },
  });
  return fail(
    "This broker account is already linked to another member. If it’s yours, please contact support.",
    409,
    { code: "taken", broker },
  );
}

/** A blocked person tried to sign in / connect. */
export async function blockedPerson(personId: string, ip: string, how: string) {
  await logActivity({
    source: "website",
    action: "member.login_blocked",
    actorType: "user",
    personId,
    summary: `Blocked person tried to sign in (${how})`,
    ip,
  });
  return fail(
    "Access for this account has been disabled. Please contact support.",
    403,
    { code: "blocked" },
  );
}
