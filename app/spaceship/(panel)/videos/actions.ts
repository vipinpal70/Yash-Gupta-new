"use server";

import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/auth/admin";
import { checkElefin, checkXm, firstFailure } from "@/lib/brokers/eligibility";
import { exec, rows, scalar } from "@/lib/db";
import { logAdmin } from "@/lib/log";
import { can, type Permission } from "@/lib/permissions";
import { isEmail, logCheck, saveBrokerAccount, setAccess } from "@/lib/people";
import { back, checked, intOf, str } from "@/lib/spaceship/actions";
import { getSettings, setSettings } from "@/lib/settings";
import { parseMessageLink } from "@/lib/telegram";
import { getVideo, listVideos, saveOrder, verifyAndSave } from "@/lib/videos/catalog";
import { DeliveryError, deliverVideos } from "@/lib/videos/delivery";
import { otpEmailHtml, sendEmail } from "@/lib/videos/email";
import { getMember, memberLabel, setPendingVideos } from "@/lib/videos/members";
import { sqlDate } from "@/lib/videos/verify";

/*
 * Server actions for /spaceship/videos (forms). Each one checks the admin's permission on the server,
 * logs the change with logAdmin, and redirects back with a flash message.
 */

const LIST = "/spaceship/videos/list";
const SETTINGS = "/spaceship/videos/settings";

async function guard(perm: Permission, path: string) {
  const a = await getAdmin();
  if (!a) redirect("/spaceship/login");
  if (!can(a, perm)) back(path, "err", "You don’t have permission to do that.");
  return a;
}

/** A path inside /spaceship/videos to come back to (from a hidden _back field), or the fallback. */
const backTo = (f: FormData, fallback: string) => {
  const p = str(f, "_back");
  return p.startsWith("/spaceship/videos") ? p : fallback;
};

const httpsOrEmpty = (v: string) => !v || /^https:\/\//i.test(v);

/* ------------------------------------------------------------------ videos */

export async function addVideo(f: FormData) {
  const a = await guard("videos.manage", LIST);
  const title = str(f, "title").slice(0, 255);
  const link = str(f, "link");
  const description = str(f, "description").slice(0, 1000) || null;
  const caption = String(f.get("caption") ?? "").trim() || null;
  if (!title) back(LIST, "err", "Give the video a title.");
  const parsed = parseMessageLink(link);
  if (!parsed) back(LIST, "err", "That isn’t a Telegram message link. Use the post link, e.g. https://t.me/c/1234567890/45");

  const max = await scalar("SELECT COALESCE(MAX(sort_order), 0) FROM videos");
  const r = await exec("INSERT INTO videos (title, description, link, from_chat_id, message_id, caption, is_active, sort_order, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [
    title,
    description,
    link.slice(0, 500),
    parsed.chatId,
    parsed.messageId,
    caption,
    checked(f, "is_active") ? 1 : 0,
    max + 1,
    a.username,
  ]);
  const id = Number(r.insertId);
  const v = await verifyAndSave(id, parsed.chatId, parsed.messageId);
  await logAdmin(a, "videos_video_added", `Added video “${title}”`, { target: `video:${id}`, details: { link, verify: v } });
  if (!v) back(LIST, "ok", `“${title}” added. Set the bot token in Integrations → Telegram bot to check it can be sent.`);
  back(LIST, v.ok ? "ok" : "err", v.ok ? `“${title}” added. ${v.message}` : `“${title}” added, but it needs attention: ${v.message}`);
}

export async function updateVideo(f: FormData) {
  const a = await guard("videos.manage", LIST);
  const id = intOf(f, "id");
  const video = await getVideo(id);
  if (!video) back(LIST, "err", "That video no longer exists.");
  const title = str(f, "title").slice(0, 255);
  if (!title) back(LIST, "err", "Give the video a title.");
  const description = str(f, "description").slice(0, 1000) || null;
  const caption = String(f.get("caption") ?? "").trim() || null;
  const link = str(f, "link");
  const linkChanged = link !== video.link;
  let chatId = video.from_chat_id;
  let messageId = Number(video.message_id);
  if (linkChanged) {
    const parsed = parseMessageLink(link);
    if (!parsed) back(LIST, "err", "That isn’t a Telegram message link.");
    chatId = parsed.chatId;
    messageId = parsed.messageId;
  }
  await exec(
    `UPDATE videos SET title = ?, description = ?, caption = ?, is_active = ?, link = ?, from_chat_id = ?, message_id = ?
       ${linkChanged ? ", verify_status = 'unverified', verify_message = NULL, chat_title = NULL" : ""} WHERE id = ?`,
    [title, description, caption, checked(f, "is_active") ? 1 : 0, link.slice(0, 500), chatId, messageId, id],
  );
  const v = linkChanged ? await verifyAndSave(id, chatId, messageId) : null;
  await logAdmin(a, "videos_video_edited", `Edited video “${title}”`, { target: `video:${id}`, details: { linkChanged, verify: v } });
  if (v && !v.ok) back(LIST, "err", `Saved, but the new link needs attention: ${v.message}`);
  back(LIST, "ok", `“${title}” saved.`);
}

/** Row actions: toggle | recheck | delete | up | down | top | bottom */
export async function videoAction(f: FormData) {
  const a = await guard("videos.manage", LIST);
  const id = intOf(f, "id");
  const action = str(f, "action");
  const video = await getVideo(id);
  if (!video) back(LIST, "err", "That video no longer exists.");

  if (action === "toggle") {
    await exec("UPDATE videos SET is_active = 1 - is_active WHERE id = ?", [id]);
    await logAdmin(a, video.is_active ? "videos_video_deactivated" : "videos_video_activated", `${video.is_active ? "Deactivated" : "Activated"} “${video.title}”`, { target: `video:${id}` });
    back(LIST, "ok", video.is_active ? `“${video.title}” is hidden from members.` : `“${video.title}” is live.`);
  }
  if (action === "recheck") {
    const v = await verifyAndSave(id, video.from_chat_id, Number(video.message_id));
    await logAdmin(a, "videos_video_rechecked", `Re-checked “${video.title}”`, { target: `video:${id}`, details: { verify: v } });
    if (!v) back(LIST, "err", "Set the bot token in Integrations → Telegram bot first.");
    back(LIST, v.ok ? "ok" : "err", v.message);
  }
  if (action === "delete") {
    await exec("DELETE FROM videos WHERE id = ?", [id]);
    await logAdmin(a, "videos_video_deleted", `Deleted video “${video.title}”`, { target: `video:${id}`, details: { link: video.link } });
    back(LIST, "ok", `“${video.title}” deleted. Its delivery history stays in the logs.`);
  }
  if (["up", "down", "top", "bottom"].includes(action)) {
    const ids = (await listVideos()).map((v) => v.id);
    const i = ids.indexOf(id);
    ids.splice(i, 1);
    const to = action === "top" ? 0 : action === "bottom" ? ids.length : action === "up" ? Math.max(0, i - 1) : Math.min(ids.length, i + 1);
    ids.splice(to, 0, id);
    await saveOrder(ids);
    await logAdmin(a, "videos_reordered", `Moved “${video.title}” ${action}`, { target: `video:${id}` });
    back(LIST, "ok", "Order saved.");
  }
  back(LIST, "err", "Unknown action.");
}

/* ------------------------------------------------------------------ members */

/** Member actions: deliver | refresh | reset | unlink | block | unblock */
export async function memberAction(f: FormData) {
  const personId = str(f, "id");
  const path = backTo(f, `/spaceship/videos/members/${personId}`);
  const a = await guard("videos.members", path);
  const action = str(f, "action");
  const m = await getMember(personId);
  if (!m) back(path, "err", "This member no longer exists.");
  const label = memberLabel(m);
  const extra = { personId, telegramId: m.telegram_id, target: `person:${personId}` };

  if (action === "block") {
    const reason = str(f, "reason").slice(0, 255) || null;
    await exec("UPDATE product_access SET status = 'banned', revoked_at = UTC_TIMESTAMP(), revoked_reason = ?, revoked_by = ? WHERE person_id = ? AND product = 'videos'", [reason, a.username, personId]);
    await logAdmin(a, "videos_member_blocked", `Blocked ${label} from exclusive videos${reason ? `: ${reason}` : ""}`, extra);
    back(path, "ok", "Member blocked. They can’t verify or get videos until you unblock them.");
  }
  if (action === "unblock") {
    await exec(
      "UPDATE product_access SET status = IF(eligible = 1, 'active', 'ineligible'), revoked_at = NULL, revoked_reason = NULL, revoked_by = NULL WHERE person_id = ? AND product = 'videos'",
      [personId],
    );
    await logAdmin(a, "videos_member_unblocked", `Unblocked ${label} for exclusive videos`, extra);
    back(path, "ok", m.person_blocked ? "Unblocked for videos. This person is still blocked everywhere in People." : "Member unblocked.");
  }
  if (action === "reset") {
    // Earlier deliveries stay in the history but no longer count towards the per-video re-delivery rules.
    await exec("UPDATE product_access SET last_delivered_at = NULL, delivery_reset_at = UTC_TIMESTAMP() WHERE person_id = ? AND product = 'videos'", [personId]);
    await logAdmin(a, "videos_member_reset", `Reset video delivery for ${label}`, extra);
    back(path, "ok", "Delivery reset. The member can request every video again right away.");
  }
  if (action === "unlink") {
    if (!m.telegram_id) back(path, "err", "No Telegram account is linked.");
    const otherProducts = await scalar("SELECT COUNT(*) FROM product_access WHERE person_id = ? AND product <> 'videos'", [personId]);
    if (otherProducts > 0 || m.discord_user_id) back(path, "err", "This person also uses the VIP bot, so their Telegram account is shared. Unlink it from People instead.");
    await exec(
      "UPDATE people SET telegram_id = NULL, telegram_username = NULL, telegram_first_name = NULL, telegram_last_name = NULL, telegram_photo_url = NULL, telegram_linked_at = NULL WHERE id = ?",
      [personId],
    );
    await setPendingVideos(personId, null);
    await logAdmin(a, "videos_telegram_unlinked", `Unlinked Telegram ${m.telegram_username ? `@${m.telegram_username}` : m.telegram_id} from ${label}`, extra);
    back(path, "ok", "Telegram unlinked. They can connect a new Telegram account on the website.");
  }
  if (action === "refresh") {
    let msg = "";
    let okResult = true;
    try {
      msg = await refreshFromBroker(m.person_id, m.broker, m.account_ref, a.username);
    } catch (e) {
      okResult = false;
      msg = (e as Error).message;
    }
    await logAdmin(a, "videos_member_refreshed", `Refreshed ${label} from the broker: ${msg}`, extra);
    back(path, okResult ? "ok" : "err", msg);
  }
  if (action === "deliver") {
    if (!m.telegram_id) back(path, "err", "This member has no Telegram account linked.");
    const s = await getSettings();
    if (!s["telegram.bot_token"]) back(path, "err", "Set the bot token in Integrations → Telegram bot first.");
    let kind: "ok" | "err" = "ok";
    let msg = "";
    try {
      // Admin sends ignore the re-delivery and cooldown rules.
      const r = await deliverVideos(m, s, { force: true, channel: "admin", actor: { type: "admin", id: a.username } });
      msg = `Sent ${r.sent} video${r.sent === 1 ? "" : "s"}${r.failed ? `, ${r.failed} failed (see Deliveries & checks)` : ""}.`;
      kind = r.sent ? "ok" : "err";
    } catch (e) {
      kind = "err";
      if (e instanceof DeliveryError && e.code === "need_start") {
        await setPendingVideos(personId, e.pendingIds);
        msg = "The bot can’t message this member yet. The videos will be sent automatically when they open the bot and press Start.";
      } else msg = (e as Error).message;
    }
    await logAdmin(a, "videos_member_sent", `Sent videos to ${label}: ${msg}`, extra);
    back(path, kind, msg);
  }
  back(path, "err", "Unknown action.");
}

/** Re-checks a member's account with the broker and updates their access. Returns a summary sentence. */
async function refreshFromBroker(personId: string, broker: string | null, ref: string | null, by: string): Promise<string> {
  if (!broker || !ref) throw new Error("This member has no verified broker account.");
  if (broker === "coinswitch") throw new Error("CoinSwitch members are checked with their own CoinSwitch login, so only they can re-check (by verifying on the website again).");
  if (broker === "xm") {
    const x = await checkXm("videos", ref);
    if (!x.found) {
      await logCheck({ product: "videos", source: "spaceship", personId, broker: "xm", account: ref, result: "not_found", reason: "Admin refresh" });
      throw new Error("XM: this account is no longer under the partner link. Nothing was changed.");
    }
    const saved = await saveBrokerAccount(personId, "xm", ref, {
      externalClientId: ref,
      affiliated: true,
      status: x.trader.archived ? "archived" : "active",
      lots: x.activity.lots,
      trades: x.activity.trades,
      lastTradeAt: sqlDate(x.activity.lastTradeAt),
      raw: { trader: x.trader, activity: x.activity, balanceOk: x.balanceOk },
      verified: x.passed,
    });
    if (saved.result === "taken") throw new Error("This XM account now belongs to another person.");
    await setAccess(personId, "videos", saved.account.id, "xm", x.passed);
    await logCheck({ product: "videos", source: "spaceship", personId, broker: "xm", account: ref, result: x.passed ? "passed" : "failed", lots: x.lots, reason: firstFailure(x.results), details: { results: x.results, by } });
    return `XM: ${x.activity.lots} lots, ${x.passed ? "eligible" : `not eligible (${firstFailure(x.results)})`}.`;
  }
  const e = await checkElefin("videos", ref);
  if (!e.found) {
    await logCheck({ product: "videos", source: "spaceship", personId, broker: "elefin", account: ref, result: "not_found", reason: "Admin refresh" });
    throw new Error("Elefin: this email is no longer under the partner link. Nothing was changed.");
  }
  const c = e.client;
  const saved = await saveBrokerAccount(personId, "elefin", ref, {
    externalClientId: c.client_id,
    email: ref,
    name: c.name || null,
    country: c.country || null,
    affiliated: !!c.affiliated,
    status: c.status || null,
    lots: e.lots,
    netDeposit: c.funding?.net_deposit ?? null,
    balance: c.accounts?.balance ?? null,
    trades: c.trading?.trades ?? null,
    lastTradeAt: sqlDate(c.trading?.last_trade_at),
    raw: e.raw,
    verified: e.passed,
  });
  if (saved.result === "taken") throw new Error("This Elefin account now belongs to another person.");
  await setAccess(personId, "videos", saved.account.id, "elefin", e.passed);
  await logCheck({ product: "videos", source: "spaceship", personId, broker: "elefin", account: ref, result: e.passed ? "passed" : "failed", lots: e.lots, reason: firstFailure(e.results), details: { results: e.results, by } });
  return `Elefin: ${e.lots} lots, ${e.passed ? "eligible" : `not eligible (${firstFailure(e.results)})`}.`;
}

/* ------------------------------------------------------------------ settings */

const SECTIONS: Record<string, { keys: string[]; checkboxes: string[]; label: string }> = {
  page: { keys: ["videos.enabled", "videos.title", "videos.subtitle", "videos.page_url", "videos.support_url"], checkboxes: ["videos.enabled"], label: "Page" },
  delivery: {
    keys: ["videos.allow_redelivery", "videos.redelivery_cooldown_minutes", "videos.intro_message", "videos.outro_message", "videos.protect_content"],
    checkboxes: ["videos.allow_redelivery", "videos.protect_content"],
    label: "Delivery",
  },
  email: {
    keys: ["email.otp_enabled", "email.header", "email.otp_expiry_minutes"],
    checkboxes: ["email.otp_enabled"],
    label: "Email verification",
  },
};

export async function saveVideoSettings(f: FormData) {
  const section = SECTIONS[str(f, "_section")];
  const path = SETTINGS;
  const a = await guard("videos.settings", SETTINGS);
  if (!section) back(SETTINGS, "err", "Unknown settings section.");

  const values: Record<string, string> = {};
  for (const k of section.keys) values[k] = section.checkboxes.includes(k) ? (checked(f, k) ? "1" : "0") : String(f.get(k) ?? "").trim();

  if ("videos.title" in values && !values["videos.title"]) back(path, "err", "The page title can’t be empty.");
  for (const k of ["videos.page_url", "videos.support_url"]) if (k in values && !httpsOrEmpty(values[k])) back(path, "err", "Links must start with https://");
  if ("videos.redelivery_cooldown_minutes" in values) {
    const n = Number(values["videos.redelivery_cooldown_minutes"] || 0);
    if (!Number.isFinite(n) || n < 0 || n > 525_600) back(path, "err", "The cooldown must be between 0 and 525,600 minutes.");
    values["videos.redelivery_cooldown_minutes"] = String(Math.floor(n));
  }
  if ("email.otp_expiry_minutes" in values) {
    const n = Number(values["email.otp_expiry_minutes"] || 10);
    if (!Number.isFinite(n) || n < 1 || n > 60) back(path, "err", "Codes must expire after 1 to 60 minutes.");
    values["email.otp_expiry_minutes"] = String(Math.floor(n));
  }
  if ("email.from_email" in values && values["email.from_email"] && !isEmail(values["email.from_email"])) back(path, "err", "The From email isn’t a valid address.");
  if (values["email.otp_enabled"] === "1") {
    const cur = await getSettings("email.");
    if (!cur["email.resend_api_key"] || !cur["email.from_email"]) back(path, "err", "To turn on email codes, set the Resend API key and the From email first (Settings → API keys).");
  }

  const changed = await setSettings(values, a.username);
  if (changed.length) {
    await logAdmin(a, "videos_settings_saved", `Saved exclusive videos settings (${section.label}): ${changed.join(", ")}`, { target: `settings:videos.${str(f, "_section")}`, details: { changed } });
  }
  back(path, "ok", changed.length ? `${section.label} settings saved.` : "Nothing changed.");
}

export async function saveVideoRules(f: FormData) {
  const path = SETTINGS;
  const a = await guard("videos.settings", SETTINGS);
  const list = await rows<{ broker: string; rule_key: string; value: string; is_active: number; label: string }>(
    "SELECT broker, rule_key, value, is_active, label FROM eligibility_rules WHERE product = 'videos'",
  );
  const changed: string[] = [];
  for (const r of list) {
    const name = `${r.broker}.${r.rule_key}`;
    if (f.get(`rule:${name}:present`) == null) continue;
    const raw = str(f, `rule:${name}:value`);
    const value = raw === "" ? r.value : raw;
    if (!/^\d+(\.\d+)?$/.test(value) || Number(value) > 1_000_000) back(path, "err", `“${r.label.replace("{{value}}", "N")}” needs a number.`);
    if (r.rule_key === "lots_window_days" && (Number(value) < 1 || Number(value) > 365)) back(path, "err", "The XM lots window must be 1 to 365 days.");
    const active = checked(f, `rule:${name}:active`) ? 1 : 0;
    if (value === r.value && active === Number(r.is_active)) continue;
    await exec("UPDATE eligibility_rules SET value = ?, is_active = ?, updated_by = ? WHERE product = 'videos' AND broker = ? AND rule_key = ?", [value, active, a.username, r.broker, r.rule_key]);
    changed.push(`${name}=${active ? value : "off"}`);
  }
  if (changed.length) await logAdmin(a, "videos_rules_saved", `Saved exclusive videos eligibility rules: ${changed.join(", ")}`, { target: "rules:videos", details: { changed } });
  back(path, "ok", changed.length ? "Eligibility rules saved. They apply to the next check." : "Nothing changed.");
}

export async function sendTestEmail(f: FormData) {
  // Sent from Exclusive videos → Settings or Settings → API keys; go back to whichever.
  const path = str(f, "_path") === "/spaceship/integrations/keys" ? "/spaceship/integrations/keys" : SETTINGS;
  const a = await guard("videos.settings", path);
  const to = str(f, "to").toLowerCase();
  if (!isEmail(to)) back(path, "err", "Enter a valid email address.");
  const s = await getSettings();
  let err = "";
  try {
    await sendEmail("test", to, "Test: your verification code", otpEmailHtml("123456", s["site.name"] || "Yash Gupta", Number(s["email.otp_expiry_minutes"]) || 10, s["email.header"]), "Test email. Code: 123456", s);
  } catch (e) {
    err = (e as Error).message;
  }
  await logAdmin(a, "videos_test_email", `Sent a test OTP email to ${to}${err ? ` (failed: ${err})` : ""}`, { target: "settings:email" });
  back(path, err ? "err" : "ok", err ? `Email failed: ${err}` : `Test email sent to ${to}.`);
}
