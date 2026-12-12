import "server-only";
import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { cookieName, cookieOpts } from "../auth/cookie";
import { exec, one, scalar } from "../db";
import { logActivity, recordIncident } from "../log";
import {
  getPersonByTelegram,
  linkTelegram,
  upsertPersonByTelegram,
} from "../people";
import { getSettings } from "../settings";
import { communityBotUsername, telegramLoginReady } from "./config";
import { refreshAccess } from "./eligibility";
import { finishLink, getPending, savePending } from "./link";
import { absorbPlaceholder, absorbTelegramPlaceholder } from "./merge";
import { safeNext, withQuery } from "./next";
import { createMemberSession, getMember } from "./session";

/*
 * "Log in with Telegram" without the Telegram Login widget:
 *
 *   1. The browser asks for a request (startTelegramLogin): a row in telegram_logins with a random token, bound to
 *      this browser by a secret in the yg_tg_login cookie. It gets t.me/<5X Traders bot>?start=login_<token>.
 *   2. The person taps Start in the 5X Traders community bot (5x-traders-community-bot/src/handlers/login.js; the
 *      video bot still answers older links). The bot finds the request, notes the
 *      Telegram account (opened) and asks "Log in?" with Yes / No buttons (approved / denied). The question stops
 *      someone from logging a browser of theirs in with a link they talked you into opening.
 *   3. The browser polls (pollTelegramLogin). Once approved, the same browser completes the purpose:
 *        login    sign in the person owning this Telegram ID (a new person for a new Telegram account)
 *        connect  link Telegram to the signed-in member (one Telegram per person and vice versa)
 *        confirm  the Telegram ID must equal the one of the person owning the pending broker sign-in
 */

export type TgPurpose = "login" | "connect" | "confirm";
export const TG_PURPOSES: TgPurpose[] = ["login", "connect", "confirm"];
export const TG_LOGIN_MINUTES = 10;

type Row = {
  id: string;
  token: string;
  browser_hash: string;
  purpose: TgPurpose;
  person_id: string | null;
  next_path: string | null;
  status: "pending" | "opened" | "approved" | "denied" | "done" | "failed";
  telegram_id: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  telegram_last_name: string | null;
  prompt_message_id: string | null;
  error: string | null;
  expired: number;
};

const COOKIE = () => cookieName("yg_tg_login");
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const SELECT =
  "SELECT *, (expires_at < UTC_TIMESTAMP()) AS expired FROM telegram_logins";

/** Where a failed attempt sends people back to (the login page, or the page they connected from). */
export const tgErrorPage = (purpose: TgPurpose, next: string) =>
  purpose === "connect" ? next : `/login?next=${encodeURIComponent(next)}`;

/* ---------------------------------------------------------------- 1. browser: start */

export async function startTelegramLogin(o: {
  purpose: TgPurpose;
  next: string;
  ip: string | null;
  ua: string | null;
}) {
  const s = await getSettings();
  if (!telegramLoginReady(s))
    return {
      ok: false as const,
      status: 503,
      message:
        "Telegram login isn’t available right now. Please try again later.",
    };

  const member = await getMember();
  let next = safeNext(o.next, "/account");
  if (o.purpose === "connect" && !member)
    return { ok: false as const, status: 401, message: "Please log in first." };
  if (o.purpose === "login" && member)
    return {
      ok: false as const,
      status: 409,
      message: "You’re already logged in.",
      next,
    };
  if (o.purpose === "confirm") {
    const pending = await getPending();
    if (!pending || pending.proof !== "telegram")
      return {
        ok: false as const,
        status: 410,
        message: "Your sign-in expired. Please start again.",
      };
    next = pending.next;
  }
  if (
    o.ip &&
    (await scalar(
      "SELECT COUNT(*) FROM telegram_logins WHERE ip = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 10 MINUTE",
      [o.ip],
    )) >= 15
  ) {
    return {
      ok: false as const,
      status: 429,
      message: "Too many attempts. Please wait a few minutes and try again.",
    };
  }

  // Reuse the browser secret if there is one, so several tabs can each have a request.
  const jar = await cookies();
  let secret = jar.get(COOKIE())?.value;
  if (!secret || secret.length < 32) secret = randomBytes(32).toString("hex");
  jar.set(COOKIE(), secret, {
    ...cookieOpts(),
    maxAge: TG_LOGIN_MINUTES * 60 + 120,
  });

  const token = randomBytes(18).toString("base64url"); // 24 chars, fits Telegram's 64-char start parameter
  await exec(
    `INSERT INTO telegram_logins (token, browser_hash, purpose, person_id, next_path, ip, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE)`,
    [
      token,
      sha256(secret),
      o.purpose,
      member?.person.id ?? null,
      next,
      o.ip,
      o.ua,
      TG_LOGIN_MINUTES,
    ],
  );
  await logActivity({
    source: "website",
    action: "member.telegram_started",
    actorType: "user",
    personId: member?.person.id ?? null,
    summary: `Telegram login started (${o.purpose})`,
    ip: o.ip,
  });
  return {
    ok: true as const,
    token,
    url: `https://t.me/${communityBotUsername(s)}?start=login_${token}`,
    expiresIn: TG_LOGIN_MINUTES * 60,
  };
}

/* ---------------------------------------------------------------- 2. bot: open and answer */

export type TgFrom = {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
};

/** /start login_<token>: remember who opened it. Returns the request, or why it can't be used. */
export async function openTelegramLogin(
  token: string,
  from: TgFrom,
): Promise<
  | { ok: true; id: string; purpose: TgPurpose }
  | { ok: false; reason: "unknown" | "expired" | "used" }
> {
  const r = await one<Row>(`${SELECT} WHERE token = ?`, [token.slice(0, 48)]);
  if (!r) return { ok: false, reason: "unknown" };
  if (Number(r.expired)) return { ok: false, reason: "expired" };
  if (
    r.status !== "pending" &&
    !(r.status === "opened" && r.telegram_id === String(from.id))
  )
    return { ok: false, reason: "used" };
  await exec(
    `UPDATE telegram_logins SET status = 'opened', telegram_id = ?, telegram_username = ?, telegram_first_name = ?, telegram_last_name = ?, opened_at = UTC_TIMESTAMP()
     WHERE id = ?`,
    [
      String(from.id),
      from.username ?? null,
      from.first_name ?? null,
      from.last_name ?? null,
      r.id,
    ],
  );
  return { ok: true, id: String(r.id), purpose: r.purpose };
}

export const setTelegramLoginPrompt = (id: string, messageId: number) =>
  exec("UPDATE telegram_logins SET prompt_message_id = ? WHERE id = ?", [
    messageId,
    id,
  ]);

/** Yes / No in the bot. Only the Telegram account that opened the request can answer it. */
export async function answerTelegramLogin(
  id: string,
  fromId: number,
  yes: boolean,
): Promise<"approved" | "denied" | "expired" | "invalid"> {
  const r = await one<Row>(`${SELECT} WHERE id = ?`, [id]);
  if (!r || r.telegram_id !== String(fromId) || r.status !== "opened")
    return "invalid";
  if (Number(r.expired)) return "expired";
  await exec(
    "UPDATE telegram_logins SET status = ?, answered_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'opened'",
    [yes ? "approved" : "denied", id],
  );
  await logActivity({
    source: "website",
    action: yes ? "member.telegram_approved" : "member.telegram_denied",
    actorType: "user",
    actorId: String(fromId),
    telegramId: String(fromId),
    summary: `Telegram login (${r.purpose}) ${yes ? "approved" : "declined"} in the bot`,
  });
  return yes ? "approved" : "denied";
}

/* ---------------------------------------------------------------- 3. browser: poll and complete */

export type PollResult =
  | { state: "waiting" | "opened" }
  | { state: "done"; next: string }
  | { state: "error"; message: string; next?: string };

export async function pollTelegramLogin(
  token: string,
  ip: string | null,
): Promise<PollResult> {
  const secret = (await cookies()).get(COOKIE())?.value;
  const r = await one<Row>(`${SELECT} WHERE token = ?`, [
    String(token).slice(0, 48),
  ]);
  if (!r || !secret || sha256(secret) !== r.browser_hash)
    return {
      state: "error",
      message: "This Telegram login isn’t valid any more. Please try again.",
    };
  const next = r.next_path || "/account";
  if (r.status === "done")
    return {
      state: "done",
      next: r.purpose === "connect" ? withQuery(next, { tg: "linked" }) : next,
    };
  if (r.status === "failed")
    return {
      state: "error",
      message: r.error || "We couldn’t log you in. Please try again.",
    };
  if (r.status === "denied")
    return { state: "error", message: "The login was declined in Telegram." };
  if (Number(r.expired) && r.status !== "approved")
    return {
      state: "error",
      message: "The Telegram login expired. Please try again.",
    };
  if (r.status === "pending") return { state: "waiting" };
  if (r.status === "opened") return { state: "opened" };

  // Approved: claim it once, then complete it in this browser.
  const claimed = await exec(
    "UPDATE telegram_logins SET status = 'done', completed_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'approved'",
    [r.id],
  );
  if (!claimed.affectedRows) return { state: "waiting" };
  try {
    const res = await complete(r, ip);
    if (!res.ok) {
      await exec(
        "UPDATE telegram_logins SET status = 'failed', error = ? WHERE id = ?",
        [res.message.slice(0, 255), r.id],
      );
      return { state: "error", message: res.message, next: res.next };
    }
    return { state: "done", next: res.next };
  } catch (e) {
    await exec(
      "UPDATE telegram_logins SET status = 'failed', error = ? WHERE id = ?",
      ["Something went wrong on our side.", r.id],
    );
    await recordIncident({
      source: "website",
      type: "site_error",
      reason: `Telegram login: ${(e as Error)?.message ?? e}`.slice(0, 255),
      details: { stack: (e as Error)?.stack?.slice(0, 2000) },
      error: e,
    });
    return {
      state: "error",
      message: "Something went wrong on our side. Please try again.",
    };
  }
}

type Done =
  { ok: true; next: string } | { ok: false; message: string; next?: string };

async function complete(r: Row, ip: string | null): Promise<Done> {
  const tgId = r.telegram_id!;
  const profile = {
    id: tgId,
    username: r.telegram_username,
    first_name: r.telegram_first_name,
    last_name: r.telegram_last_name,
    photo_url: null,
  };
  const handle = r.telegram_username ? `@${r.telegram_username}` : tgId;
  const next = r.next_path || "/account";
  const hasAccounts = async (pid: string) =>
    (await scalar("SELECT COUNT(*) FROM broker_accounts WHERE person_id = ?", [
      pid,
    ])) > 0;
  // They pressed Start in the video bot, so it can message them now.
  const markBotStarted = (pid: string) =>
    exec(
      "UPDATE people SET video_bot_started_at = COALESCE(video_bot_started_at, UTC_TIMESTAMP()) WHERE id = ?",
      [pid],
    );
  const failWith = async (
    message: string,
    incident?: { reason: string; personId?: string | null; details?: unknown },
  ) => {
    if (incident)
      await recordIncident({
        source: "website",
        type: "telegram_login_failed",
        ...incident,
        telegramId: tgId,
        details: {
          purpose: r.purpose,
          ...(incident.details as object | undefined),
        },
      });
    await logActivity({
      source: "website",
      action: "member.telegram_failed",
      actorType: "user",
      personId: incident?.personId ?? null,
      telegramId: tgId,
      summary: `Telegram login (${r.purpose}) failed: ${message}`,
      ip,
    });
    return { ok: false as const, message };
  };

  /* ------------------------------------------------------------ login */
  if (r.purpose === "login") {
    const existing = await getPersonByTelegram(tgId);
    if (existing?.is_blocked) {
      await logActivity({
        source: "website",
        action: "member.login_blocked",
        actorType: "user",
        personId: existing.id,
        telegramId: tgId,
        summary: "Blocked person tried to sign in with Telegram",
        ip,
      });
      return {
        ok: false,
        message:
          "Access for this account has been disabled. Please contact support.",
      };
    }
    const person = await upsertPersonByTelegram("website", profile);
    const pid = String(person.id);
    if (!existing)
      await logActivity({
        source: "website",
        action: "member.person_created",
        actorType: "user",
        actorId: tgId,
        personId: pid,
        telegramId: tgId,
        summary: `New member from Telegram ${handle}`,
        ip,
      });
    await markBotStarted(pid);
    await createMemberSession(pid, "telegram");
    if (await hasAccounts(pid))
      await refreshAccess(pid, { source: "website", ip, telegramId: tgId });
    return { ok: true, next };
  }

  /* ------------------------------------------------------------ connect */
  if (r.purpose === "connect") {
    const m = await getMember();
    if (!m || String(m.person.id) !== String(r.person_id))
      return failWith("Your session expired. Please log in again.");
    const me = m.person;
    if (me.telegram_id && String(me.telegram_id) !== tgId) {
      return failWith(
        "Your account is already linked to a different Telegram account. Contact support to change it.",
        {
          reason: "Member is linked to a different Telegram account",
          personId: me.id,
        },
      );
    }
    let personId = String(me.id);
    if ((await linkTelegram(me.id, profile)) === "taken") {
      // The Telegram account already belongs to someone (e.g. a community bot user). A bare person a bot created is
      // folded into this member; a bare website person is folded into the Telegram owner; anything else is refused.
      const owner = await getPersonByTelegram(tgId);
      if (
        owner &&
        (await absorbTelegramPlaceholder(String(owner.id), personId)) &&
        (await linkTelegram(personId, profile)) === "ok"
      ) {
        // merged the bot-created person into this member
      } else if (
        owner &&
        (await absorbPlaceholder(personId, String(owner.id)))
      ) {
        personId = String(owner.id);
        await linkTelegram(owner.id, profile);
      } else {
        return failWith(
          "This Telegram account is already linked to another member. Contact support if this is you.",
          {
            reason: "Telegram account already linked to another person",
            personId: me.id,
            details: { owner: owner?.id ?? null },
          },
        );
      }
    }
    await markBotStarted(personId);
    await logActivity({
      source: "website",
      action: "member.telegram_connected",
      actorType: "user",
      actorId: tgId,
      personId,
      telegramId: tgId,
      summary: `Telegram ${handle} connected${personId !== String(me.id) ? ` (merged person #${me.id})` : ""}`,
      ip,
    });
    if (await hasAccounts(personId))
      await refreshAccess(personId, {
        source: "website",
        ip,
        telegramId: tgId,
      });
    return { ok: true, next: withQuery(next, { tg: "linked" }) };
  }

  /* ------------------------------------------------------------ confirm */
  const pending = await getPending();
  if (!pending || pending.proof !== "telegram" || !pending.telegramId)
    return failWith("Your sign-in expired. Please start again.");
  if (pending.telegramId !== tgId) {
    await savePending(null);
    return failWith(
      "This Telegram account doesn’t match the one linked to this broker account. Use the Telegram account you connected before.",
      {
        reason:
          `Telegram confirmation mismatch for ${pending.broker} ${pending.ref}`.slice(
            0,
            255,
          ),
        personId: pending.ownerId,
      },
    );
  }
  await logActivity({
    source: "website",
    action: "member.telegram_confirmed",
    actorType: "user",
    actorId: tgId,
    personId: pending.ownerId,
    telegramId: tgId,
    target: `${pending.broker}:${pending.ref}`,
    summary: `Sign-in confirmed with Telegram ${handle}`,
    ip,
  });
  const done = await finishLink({ ...pending, ip: ip ?? "", via: "Telegram" });
  await savePending(null);
  if (!done.ok) {
    const j = (await done.response.json().catch(() => ({}))) as {
      message?: string;
    };
    return {
      ok: false,
      message: j.message || "We couldn’t sign you in. Please try again.",
    };
  }
  await linkTelegram(done.personId, profile);
  await markBotStarted(done.personId);
  return { ok: true, next: pending.next || next };
}
