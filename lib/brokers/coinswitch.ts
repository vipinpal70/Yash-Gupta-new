import "server-only";
import { brokerFetch } from "../brokerFetch.mjs";
import { exec, one, scalar } from "../db";
import { getRules } from "../people";
import { getSettings, setSettings, type Settings } from "../settings";

/*
 * CoinSwitch web API (https://coinswitch.co/pro/api/v1). Everything is cookie based:
 *   1) POST /auth/init/auth    { phone_number, entity_type: "SMS" }              → SMS code
 *   2) POST /auth/verify/auth  { phone_number, proof, referral_additional_data } → "rft" cookie (refresh, ~28 days)
 *   3) POST /auth/verify/pin   { pin } with rft                                  → "st" cookie (access token)
 * With rft + st:
 *   GET  /affiliate/profile                → the referrer's { affiliate_name, ref_code }
 *   GET  /kyc/kyc_progress_status          → { basic_kyc_status, … } ("PASS" when done)
 *   POST /feature-tracker/fetch-initialise/user-progress { platform: "WEB" } → { user_id } (= client ID in the leads)
 *   GET  /affiliate/leads?page=N           → the partner's leads, 500 per page (partner login only)
 *
 * Visitors log in with their own phone, SMS code and PIN on the exclusive videos page. Their CoinSwitch cookies
 * only live (encrypted, in the visitor's browser) for the few minutes the login takes and are never stored.
 * The partner login (Exclusive videos → Settings) is only used to sync the lead list for bulk block / unblock.
 *
 * Settings: broker.coinswitch.enabled, .ref_code, .signup_url, .partner_phone, .refresh_token, .access_token,
 * .token_expires_at, .last_sync_at. Rule: eligibility_rules (videos, coinswitch, require_kyc).
 */

const API = "https://coinswitch.co/pro/api/v1";
const LEADS_URL = `${API}/affiliate/leads`;

export class CsError extends Error {
  constructor(
    message: string,
    public code?: "expired" | "not_connected" | "new_user" | "no_pin",
  ) {
    super(message);
  }
}

/** Cookies CoinSwitch has set during a login (name → value). */
export type CsJar = Record<string, string>;

const cookieHeader = (jar: CsJar) =>
  Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");

function absorbCookies(res: Response, jar: CsJar): CsJar {
  const next = { ...jar };
  for (const line of res.headers.getSetCookie?.() ?? []) {
    const [pair, ...attrs] = line.split(";");
    const i = pair.indexOf("=");
    if (i <= 0) continue;
    const name = pair.slice(0, i).trim();
    const value = pair.slice(i + 1).trim();
    const expired = attrs.some((a) => /^\s*max-age\s*=\s*(0|-)/i.test(a));
    if (!value || expired) delete next[name];
    else if (value.length <= 2048) next[name] = value; // keeps the jar small enough to fit in a cookie
  }
  return next;
}

async function csCall<T>(path: string, jar: CsJar, body?: unknown): Promise<{ data: T; jar: CsJar }> {
  let res: Response;
  try {
    res = await brokerFetch(`${API}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        Origin: "https://coinswitch.co",
        Referer: "https://coinswitch.co/pro/",
        ...(Object.keys(jar).length ? { cookie: cookieHeader(jar) } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new CsError(`Could not reach CoinSwitch: ${e instanceof Error ? e.message : e}`);
  }
  const json = (await res.json().catch(() => null)) as { status?: string; success?: boolean; msg?: string; err?: string; message?: string; data?: T } | null;
  const ok = res.ok && !!json && (json.status === "success" || json.success === true);
  if (!ok) {
    const message = String(json?.msg || json?.err || json?.message || "").trim();
    if (res.status === 401 || res.status === 403) throw new CsError(message || "The CoinSwitch login has expired. Please log in again.", "expired");
    throw new CsError(message || `CoinSwitch returned HTTP ${res.status}`);
  }
  return { data: (json!.data ?? {}) as T, jar: absorbCookies(res, jar) };
}

/** Normalises a phone number to "+<digits>"; numbers without a country code are treated as Indian (+91). */
export function normalizePhone(input: string) {
  const digits = input.replace(/\D/g, "");
  if (input.trim().startsWith("+")) return `+${digits}`;
  return digits.length === 10 ? `+91${digits}` : `+${digits}`;
}
export const lastFour = (phone: string) => phone.replace(/\D/g, "").slice(-4);

/** Step 1: CoinSwitch texts a code to the phone. Returns any cookies set, to carry into step 2. */
export async function sendOtp(phone: string): Promise<CsJar> {
  const r = await csCall("/auth/init/auth", {}, { phone_number: phone, entity_type: "SMS" });
  return r.jar;
}

/** Step 2: SMS code → "rft" cookie. Rejects numbers that aren't CoinSwitch accounts yet or have no PIN. */
export async function verifyOtp(phone: string, otp: string, jar: CsJar): Promise<CsJar> {
  const r = await csCall<{ is_new_user?: boolean; pin_exists?: boolean }>("/auth/verify/auth", jar, {
    phone_number: phone,
    proof: otp,
    referral_additional_data: {},
  });
  if (r.data.is_new_user) throw new CsError("This phone number doesn’t have a CoinSwitch account yet.", "new_user");
  if (r.data.pin_exists === false) throw new CsError("Set up your CoinSwitch PIN in the CoinSwitch app first, then try again.", "no_pin");
  if (!r.jar.rft) throw new CsError("CoinSwitch didn’t complete the login. Please start again.");
  return r.jar;
}

/** Step 3: PIN → "st" cookie (the access token). */
export async function verifyPin(pin: string, jar: CsJar): Promise<{ jar: CsJar; expiresAt: Date }> {
  const r = await csCall<{ session_token_validity?: number }>("/auth/verify/pin", jar, { pin });
  if (!r.jar.st) throw new CsError("CoinSwitch didn’t complete the login. Please start again.");
  const v = Number(r.data.session_token_validity);
  return { jar: r.jar, expiresAt: Number.isFinite(v) && v > 0 ? new Date(v < 1e12 ? v * 1000 : v) : tokenExpiry(r.jar.st) };
}

/** The affiliate who referred the logged-in user (empty ref_code when nobody did). */
export async function affiliateProfile(jar: CsJar) {
  const r = await csCall<{ affiliate_name?: string; ref_code?: string }>("/affiliate/profile", jar);
  return { affiliateName: String(r.data.affiliate_name ?? ""), refCode: String(r.data.ref_code ?? "") };
}

export async function kycStatus(jar: CsJar) {
  const r = await csCall<Record<string, unknown>>("/kyc/kyc_progress_status", jar);
  return r.data;
}

/** The logged-in user's CoinSwitch user ID (the client ID shown in the partner's leads). */
export async function userId(jar: CsJar): Promise<number> {
  const r = await csCall<{ user_id?: number | string }>("/feature-tracker/fetch-initialise/user-progress", jar, { platform: "WEB" });
  const id = Number(r.data.user_id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new CsError("CoinSwitch didn’t return your account ID. Please try again.");
  return id;
}

/** Ref codes from broker.coinswitch.ref_code (comma or space separated). Codes are case-sensitive. */
export const refCodes = (s: Settings) =>
  (s["broker.coinswitch.ref_code"] ?? "")
    .split(/[\s,]+/)
    .map((c) => c.trim())
    .filter(Boolean);

export const kycPassed = (status: unknown) => typeof status === "string" && /^PASS(ED)?$/i.test(status.trim());

export interface CsCheck {
  clientId: number;
  affiliated: boolean;
  eligible: boolean;
  reason: string | null;
  affiliateName: string;
  basicKyc: string | null;
  results: { key: string; label: string; passed: boolean; actual: string }[];
}

/** Runs the post-login checks: the referrer's ref code, then (when the videos rule is on) basic KYC. */
export async function checkLoggedInUser(jar: CsJar, s: Settings): Promise<CsCheck> {
  const profile = await affiliateProfile(jar);
  const clientId = await userId(jar);
  const affiliated = !!profile.refCode && refCodes(s).includes(profile.refCode);
  const rules = await getRules("videos", "coinswitch");
  const requireKyc = !!rules.require_kyc?.active && rules.require_kyc.value !== "0";
  let basicKyc: string | null = null;
  const results: CsCheck["results"] = [];
  if (affiliated && requireKyc) {
    const k = await kycStatus(jar);
    basicKyc = typeof k.basic_kyc_status === "string" ? k.basic_kyc_status : null;
    results.push({ key: "require_kyc", label: rules.require_kyc.label, passed: kycPassed(basicKyc), actual: basicKyc ?? "not started" });
  }
  const reason = !affiliated
    ? "Your CoinSwitch account wasn’t opened with our referral link."
    : requireKyc && !kycPassed(basicKyc)
      ? "To unlock the videos, please complete your basic KYC on CoinSwitch."
      : null;
  return { clientId, affiliated, eligible: !reason, reason, affiliateName: profile.affiliateName, basicKyc, results };
}

/** Expiry from the token's "validity" (CoinSwitch) or "exp" claim; falls back to 24 hours from now. */
export function tokenExpiry(jwt: string): Date {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
    const t = Number(payload.validity ?? payload.exp);
    if (Number.isFinite(t) && t > 0) return new Date(t < 1e12 ? t * 1000 : t);
  } catch {
    /* not a readable JWT */
  }
  return new Date(Date.now() + 24 * 3600_000);
}

/* ---------------------------------------------------------------- partner login (lead sync) */

/** State of the partner login, used only to fetch leads for bulk block / unblock. */
export function tokenState(s: Settings) {
  const raw = s["broker.coinswitch.token_expires_at"];
  const expiresAt = raw ? new Date(raw) : null;
  const connected = !!s["broker.coinswitch.access_token"];
  const expired = !connected || !expiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now();
  return { connected, expired, expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null };
}

/** Saves the partner login (rft + st cookies) after the admin's SMS code + PIN. The PIN is never stored. */
export async function savePartnerLogin(phone: string, jar: CsJar, expiresAt: Date, by: string) {
  await setSettings(
    {
      "broker.coinswitch.partner_phone": phone,
      "broker.coinswitch.refresh_token": jar.rft ?? "",
      "broker.coinswitch.access_token": jar.st ?? "",
      "broker.coinswitch.token_expires_at": expiresAt.toISOString(),
    },
    by,
  );
}

/** Removes the partner login. Written directly: setSettings() keeps secrets that are sent as "". */
export async function clearPartnerLogin(by: string) {
  await exec(
    "UPDATE settings SET `value` = '', updated_by = ? WHERE `key` IN ('broker.coinswitch.refresh_token', 'broker.coinswitch.access_token', 'broker.coinswitch.token_expires_at')",
    [by],
  );
}

export interface CsLead {
  client_id: number;
  phone_number?: string;
  user_name?: string;
  signup_date?: string | null;
  last_activity_date?: string | null;
  user_stage?: unknown;
  kyc_status?: unknown;
  bank_status?: unknown;
  deposit_status?: unknown;
  trade_status?: unknown;
  lead_source?: unknown;
}

export interface LeadsPage {
  clients: CsLead[];
  page: number;
  totalPages: number;
  totalLeads: number;
}

/** One page (500 leads) of the affiliate lead list. Pages count from 0. */
export async function fetchLeadsPage(page: number, settings?: Settings): Promise<LeadsPage> {
  const s = settings ?? (await getSettings("broker.coinswitch."));
  const t = tokenState(s);
  if (!t.connected) throw new CsError("CoinSwitch isn’t connected. Log in to your partner account in Exclusive videos → Settings → CoinSwitch.", "not_connected");
  if (t.expired) throw new CsError("The CoinSwitch partner login has expired. Log in again in Exclusive videos → Settings → CoinSwitch.", "expired");
  const rft = s["broker.coinswitch.refresh_token"];
  const st = s["broker.coinswitch.access_token"];

  let res: Response;
  try {
    res = await brokerFetch(`${LEADS_URL}?page=${page}`, {
      headers: { Accept: "application/json", cookie: rft ? `rft=${rft}; st=${st}` : `st=${st}` },
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new CsError(`Could not reach CoinSwitch: ${e instanceof Error ? e.message : e}`);
  }
  if (res.status === 401 || res.status === 403) throw new CsError("CoinSwitch rejected the partner login. Log in again in Exclusive videos → Settings → CoinSwitch.", "expired");
  const json = (await res.json().catch(() => null)) as { success?: boolean; msg?: string; data?: { clients?: CsLead[]; total_pages?: number; total_leads?: number; page?: number } } | null;
  if (!res.ok || !json || json.success === false || !Array.isArray(json.data?.clients)) {
    throw new CsError(`CoinSwitch lead list failed (HTTP ${res.status})${json?.msg ? `: ${json.msg}` : ""}`);
  }
  return {
    clients: json.data!.clients!,
    page: Number(json.data!.page ?? page),
    totalPages: Math.max(1, Number(json.data!.total_pages ?? 1)),
    totalLeads: Number(json.data!.total_leads ?? json.data!.clients!.length),
  };
}

/** Text that fits a VARCHAR column. */
const clip = (v: unknown, max: number) => {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};

/**
 * CoinSwitch documents statuses as strings, but be safe with other shapes: booleans/numbers become text,
 * an object uses its status/state/value/name field, an array its first item, anything else JSON text
 * (which isDone() treats as not done).
 */
export function normalizeStatus(v: unknown, depth = 0): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return clip(v, 64);
  if (depth < 3 && Array.isArray(v)) return v.length ? normalizeStatus(v[0], depth + 1) : null;
  if (depth < 3 && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of ["status", "state", "value", "name"]) if (k in o) return normalizeStatus(o[k], depth + 1);
  }
  try {
    return clip(JSON.stringify(v), 64);
  } catch {
    return null;
  }
}

/** ISO text or a numeric timestamp (s or ms) → "YYYY-MM-DD HH:MM:SS" (UTC), else null. */
const toSqlDate = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : typeof v === "number" ? (v < 1e12 ? v * 1000 : v) : NaN;
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 19).replace("T", " ") : null;
};

/** Saves one page of leads into cs_leads. */
export async function saveLeads(clients: CsLead[]) {
  const list = clients
    .filter((c) => Number.isFinite(Number(c.client_id)))
    .map((c) => [
      String(Math.trunc(Number(c.client_id))),
      typeof c.phone_number === "string" || typeof c.phone_number === "number" ? clip(lastFour(String(c.phone_number)), 8) : null,
      typeof c.user_name === "string" ? clip(c.user_name, 255) : null,
      toSqlDate(c.signup_date),
      toSqlDate(c.last_activity_date),
      normalizeStatus(c.user_stage),
      normalizeStatus(c.kyc_status),
      normalizeStatus(c.bank_status),
      normalizeStatus(c.deposit_status),
      normalizeStatus(c.trade_status),
      typeof c.lead_source === "string" ? clip(c.lead_source, 255) : normalizeStatus(c.lead_source),
    ]);
  if (!list.length) return;
  await exec(
    `INSERT INTO cs_leads (client_id, phone_last4, user_name, signup_date, last_activity_date, user_stage,
       kyc_status, bank_status, deposit_status, trade_status, lead_source)
     VALUES ?
     ON DUPLICATE KEY UPDATE phone_last4 = VALUES(phone_last4), user_name = VALUES(user_name), signup_date = VALUES(signup_date),
       last_activity_date = VALUES(last_activity_date), user_stage = VALUES(user_stage), kyc_status = VALUES(kyc_status),
       bank_status = VALUES(bank_status), deposit_status = VALUES(deposit_status), trade_status = VALUES(trade_status),
       lead_source = VALUES(lead_source), synced_at = CURRENT_TIMESTAMP`,
    [list],
  );
}

export const markSynced = (by: string | null = null) => setSettings({ "broker.coinswitch.last_sync_at": new Date().toISOString() }, by);

/**
 * A CoinSwitch step counts as complete unless its status is NOT_STARTED, PENDING, *PROGRESS*,
 * a negative value (false / 0 / no / none) or empty.
 */
export function isDone(status: string | null | undefined) {
  const s = status?.trim();
  if (!s) return false;
  if (s.startsWith("{") || s.startsWith("[")) return false;
  return !/NOT[_\s-]?STARTED|PENDING|PROGRESS|^(false|0|no|none)$/i.test(s);
}

/** Lead counts for the admin panel. */
export async function leadStats() {
  const [count, newest] = await Promise.all([
    scalar("SELECT COUNT(*) FROM cs_leads"),
    one<{ t: string | null }>("SELECT MAX(synced_at) AS t FROM cs_leads"),
  ]);
  return { leads: count, newestSync: newest?.t ?? null };
}

/* ---------------------------------------------------------------- per-IP SMS limits */

// In-memory limits for CoinSwitch SMS codes (per server process), on top of CoinSwitch's own limits.
const PER_PHONE_GAP_MS = 30_000;
const PER_IP_WINDOW_MS = 10 * 60_000;
const PER_IP_MAX = 5;
const g = globalThis as unknown as { __ygCsPhone?: Map<string, number>; __ygCsIp?: Map<string, number[]> };
const lastByPhone: Map<string, number> = (g.__ygCsPhone ??= new Map());
const sendsByIp: Map<string, number[]> = (g.__ygCsIp ??= new Map());

export function canSendCsOtp(ip: string, phone: string): { ok: true } | { ok: false; error: string; retryAfter: number } {
  const now = Date.now();
  const last = lastByPhone.get(phone) ?? 0;
  if (now - last < PER_PHONE_GAP_MS) {
    const retryAfter = Math.ceil((PER_PHONE_GAP_MS - (now - last)) / 1000);
    return { ok: false, error: `Please wait ${retryAfter} seconds before requesting another code.`, retryAfter };
  }
  const recent = (sendsByIp.get(ip) ?? []).filter((t) => now - t < PER_IP_WINDOW_MS);
  if (recent.length >= PER_IP_MAX) {
    const retryAfter = Math.ceil((PER_IP_WINDOW_MS - (now - recent[0])) / 1000);
    return { ok: false, error: "Too many codes requested. Please wait a few minutes.", retryAfter };
  }
  recent.push(now);
  sendsByIp.set(ip, recent);
  lastByPhone.set(phone, now);
  if (lastByPhone.size > 5000) for (const [k, t] of lastByPhone) if (now - t > PER_PHONE_GAP_MS) lastByPhone.delete(k);
  if (sendsByIp.size > 5000) for (const [k, ts] of sendsByIp) if (ts.every((t) => now - t > PER_IP_WINDOW_MS)) sendsByIp.delete(k);
  return { ok: true };
}
