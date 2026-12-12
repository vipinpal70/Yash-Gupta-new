import { canSendCsOtp, checkLoggedInUser, CsError, kycPassed, kycStatus, normalizePhone, sendOtp, verifyOtp, verifyPin, type CsJar } from "@/lib/brokers/coinswitch";
import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { logActivity, recordIncident } from "@/lib/log";
import { brokerUnavailable, handle, notAffiliated, rateLimit } from "@/lib/member/checks";
import { brokersReady, signupUrl } from "@/lib/member/config";
import { decideAndFinish, readCtx, type Ctx } from "@/lib/member/flow";
import { getSettings } from "@/lib/settings";
import { getSealed, setSealed } from "@/lib/videos/session";

export const dynamic = "force-dynamic";

const LOGIN_COOKIE = "yg_cs_login";
const LOGIN_TTL = 10 * 60;

type LoginState = { phone: string; jar: CsJar; step: "otp" | "pin"; intent: Ctx["intent"]; next: string };

const saveState = (state: LoginState | null) => setSealed(LOGIN_COOKIE, state, LOGIN_TTL);
const masked = (phone: string) => `${phone.slice(0, -4).replace(/\d/g, "•")}${phone.slice(-4)}`;

async function csFail(e: unknown, state: LoginState | null, restart = false) {
  if (!(e instanceof CsError)) {
    console.error("[member] CoinSwitch login failed:", e);
    await recordIncident({ source: "website", type: "coinswitch_api_error", reason: ((e as Error)?.message ?? "CoinSwitch login failed").slice(0, 255) });
  }
  await saveState(restart ? null : state);
  return fail(e instanceof CsError ? e.message : "CoinSwitch login is temporarily unavailable. Please try again later.", e instanceof CsError ? 400 : 502, { restart });
}

/**
 * CoinSwitch, to log in or to connect. The member logs in to CoinSwitch with their own phone, SMS code and PIN,
 * one step per request:  { step: "otp", phone, intent?, next? } → { step: "verify", otp } → { step: "pin", pin }
 * That login proves they own the account. Between steps CoinSwitch's cookies live in an encrypted 10-minute
 * cookie; after the PIN we read the referrer's ref code and basic KYC, then throw the CoinSwitch login away.
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const s = await getSettings();
  if (!brokersReady(s).coinswitch) return fail("CoinSwitch isn’t available right now.", 404);

  const body = await readJson<{ step?: string; phone?: string; otp?: string; pin?: string; intent?: string; next?: string }>(req);
  const ip = clientIp(req);
  const state = await getSealed<LoginState>(LOGIN_COOKIE);

  if (body.step === "otp") {
    const ctx = await readCtx(body);
    if (ctx instanceof Response) return ctx;
    const digits = String(body.phone ?? "").replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15) return fail("Enter the phone number registered with CoinSwitch.");
    const phone = normalizePhone(String(body.phone));
    const limit = canSendCsOtp(ip, phone);
    if (!limit.ok) return fail(limit.error, 429, { retryAfter: limit.retryAfter });
    try {
      const jar = await sendOtp(phone);
      await saveState({ phone, jar, step: "otp", intent: ctx.intent, next: ctx.next });
      await logActivity({
        source: "website",
        action: "member.cs_code_sent",
        actorType: "user",
        personId: ctx.actor?.person.id ?? null,
        target: `coinswitch:${masked(phone)}`,
        summary: `CoinSwitch SMS code requested (${ctx.intent === "connect" ? "connect" : "sign-in"})`,
        ip,
      });
      return ok({ phone });
    } catch (e) {
      return csFail(e, null, true);
    }
  }

  if (body.step === "verify") {
    if (!state || state.step !== "otp") return fail("Your CoinSwitch login timed out. Please start again.", 400, { restart: true });
    const otp = String(body.otp ?? "").replace(/\s+/g, "");
    if (!/^\d{4,8}$/.test(otp)) return fail("Enter the code from the SMS.");
    try {
      const jar = await verifyOtp(state.phone, otp, state.jar);
      await saveState({ ...state, jar, step: "pin" });
      return ok({});
    } catch (e) {
      if (e instanceof CsError && e.code === "new_user") {
        await saveState(null);
        const url = signupUrl(s, "coinswitch");
        return fail(e.message, 404, { code: "not_found", broker: "coinswitch", signupUrl: url || null });
      }
      return csFail(e, state, e instanceof CsError && e.code === "no_pin");
    }
  }

  if (body.step === "pin") {
    if (!state || state.step !== "pin") return fail("Your CoinSwitch login timed out. Please start again.", 400, { restart: true });
    const pin = String(body.pin ?? "").trim();
    if (!/^\d{4,8}$/.test(pin)) return fail("Enter your CoinSwitch PIN.");
    const ctx = await readCtx({ intent: state.intent, next: state.next });
    if (ctx instanceof Response) {
      await saveState(null);
      return ctx;
    }
    const limited = await rateLimit(ip);
    if (limited) return limited;
    const actorId = ctx.actor ? String(ctx.actor.person.id) : null;

    let check: Awaited<ReturnType<typeof checkLoggedInUser>>;
    let kyc: string | null;
    try {
      const { jar } = await verifyPin(pin, state.jar);
      check = await checkLoggedInUser(jar, s);
      kyc = check.basicKyc;
      // checkLoggedInUser only reads KYC when the videos rule needs it; the community rules may need it too.
      if (check.affiliated && kyc == null) {
        const k = await kycStatus(jar).catch(() => null);
        kyc = typeof k?.basic_kyc_status === "string" ? k.basic_kyc_status : null;
      }
    } catch (e) {
      // A wrong PIN can be retried with the same login; an expired login means starting again.
      if (e instanceof CsError) return csFail(e, state, e.code === "expired");
      await saveState(null);
      return brokerUnavailable("coinswitch", state.phone.slice(-4), ip, e, actorId);
    }
    await saveState(null);

    const ref = String(check.clientId);
    if (!check.affiliated) return notAffiliated("coinswitch", ref, ip, signupUrl(s, "coinswitch"), check.reason || "Your CoinSwitch account wasn’t opened with Yash Gupta’s referral link.", actorId);

    return decideAndFinish({
      s,
      ctx,
      broker: "coinswitch",
      ref,
      ip,
      // refreshAccess compares the stored status with "PASS" exactly, so "PASSED" is stored as "PASS".
      save: { externalClientId: ref, phone: state.phone, affiliated: true, status: kycPassed(kyc) ? "PASS" : kyc },
      raw: { affiliateName: check.affiliateName, basicKyc: kyc },
      person: { phone: state.phone },
      ownershipProven: true,
      phoneVerified: true,
    });
  }

  return fail("Unknown step.");
});
