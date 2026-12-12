import "server-only";
import { exec } from "../db";
import { logActivity, recordIncident } from "../log";
import { flag, type Settings } from "../settings";
import { isUnreachable, tg, TelegramError } from "../telegram";
import { activeVideos, memberLabel, memberVideos, minutesLabel, type Video, type VideoMember } from "./members";

/*
 * Sends videos with the shared bot: copyMessage from the private channel (videos.from_chat_id / message_id),
 * with the admin's caption when set, protect_content from videos.protect_content, and the intro / outro
 * messages around a "Get all". Every message is written to video_deliveries.
 */

export type Channel = "website" | "bot" | "broadcast" | "admin";

export interface DeliveryReport {
  sent: number;
  failed: number;
  skipped: number;
  results: { videoId: number; title: string; ok: boolean; skipped?: boolean; error?: string }[];
}

export class DeliveryError extends Error {
  constructor(
    message: string,
    public code: "need_start" | "nothing_available" | "no_videos" | "busy",
    /** For need_start: the videos still to send once the person starts the bot. */
    public pendingIds: number[] = [],
  ) {
    super(message);
  }
}

/** Telegram errors that mean the video itself can't be copied (bot not admin, message deleted). */
export const isVideoProblem = (e: unknown) =>
  e instanceof TelegramError && /message to copy not found|message_id_invalid|MESSAGE_ID_INVALID|not enough rights|CHAT_ADMIN_REQUIRED|have no rights|channel_private/i.test(e.message);

/** copyMessage parameters for one video to one chat. */
export function copyParams(v: Video, chatId: string, protect: boolean) {
  const params: Record<string, unknown> = { chat_id: chatId, from_chat_id: v.from_chat_id, message_id: Number(v.message_id), protect_content: protect };
  if (v.caption?.trim()) {
    params.caption = v.caption;
    params.parse_mode = "HTML";
  }
  return params;
}

export async function recordDelivery(d: {
  personId: string;
  videoId: number | null;
  telegramId: string;
  channel: Channel;
  broadcastId?: string | null;
  ok: boolean;
  messageId?: number | null;
  error?: string | null;
}) {
  await exec(
    "INSERT INTO video_deliveries (person_id, video_id, telegram_id, channel, broadcast_id, status, telegram_message_id, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())",
    [d.personId, d.videoId, d.telegramId, d.channel, d.broadcastId ?? null, d.ok ? "sent" : "failed", d.messageId ?? null, d.error ? d.error.slice(0, 1000) : null],
  );
}

/** Raises the right incident for a failed copy (never for "person hasn't started the bot"). */
export async function incidentForFailure(e: unknown, v: Pick<Video, "id" | "title" | "link">, m: { person_id: string; telegram_id: string | null }) {
  const msg = (e as Error).message;
  if (isVideoProblem(e)) {
    await recordIncident({ source: "videos", type: "video_unavailable", reason: `“${v.title}” can’t be copied: ${msg}`.slice(0, 255), details: { videoId: v.id, link: v.link, error: msg } });
  } else {
    await recordIncident({ source: "videos", type: "video_delivery_failed", reason: msg.slice(0, 255), personId: m.person_id, telegramId: m.telegram_id, details: { videoId: v.id, title: v.title } });
  }
}

// One delivery at a time per person, so double clicks (or bot + website) can't send twice.
const g = globalThis as unknown as { __ygVideoInFlight?: Set<string> };
const inFlight = (g.__ygVideoInFlight ??= new Set());

/**
 * Sends videos to the member's Telegram.
 *  - videoIds omitted = "Get all": every available video, wrapped in the intro / outro messages.
 *  - force (admin "Send videos now") ignores the re-delivery and cooldown rules.
 * Throws DeliveryError("need_start") when the person must press Start in the bot first.
 */
export async function deliverVideos(
  m: VideoMember,
  s: Settings,
  opts: { videoIds?: number[]; force?: boolean; channel: Channel; actor?: { type: "user" | "admin"; id: string | null }; ip?: string | null },
): Promise<DeliveryReport> {
  if (inFlight.has(m.person_id)) throw new DeliveryError("A delivery is already in progress. Please wait a moment.", "busy");
  inFlight.add(m.person_id);
  try {
    return await runDelivery(m, s, opts);
  } finally {
    inFlight.delete(m.person_id);
  }
}

async function runDelivery(
  m: VideoMember,
  s: Settings,
  opts: { videoIds?: number[]; force?: boolean; channel: Channel; actor?: { type: "user" | "admin"; id: string | null }; ip?: string | null },
): Promise<DeliveryReport> {
  const token = s["telegram.bot_token"];
  const chatId = String(m.telegram_id);
  const all = await memberVideos(m, s);
  if (!all.length) throw new DeliveryError("No videos are available yet. Please check back later.", "no_videos");

  const wanted = opts.videoIds ? all.filter((v) => opts.videoIds!.includes(v.id)) : all;
  const toSend = opts.force ? wanted : wanted.filter((v) => v.status === "available");
  const report: DeliveryReport = { sent: 0, failed: 0, skipped: 0, results: [] };
  for (const v of wanted) {
    if (toSend.includes(v)) continue;
    report.skipped++;
    report.results.push({
      videoId: v.id,
      title: v.title,
      ok: false,
      skipped: true,
      error: v.status === "cooldown" ? `Available again in ${minutesLabel(Date.parse(v.availableAt!) - Date.now())}` : "Already sent",
    });
  }
  if (!toSend.length) {
    const only = wanted.length === 1 ? wanted[0] : null;
    const msg =
      only?.status === "cooldown"
        ? `You can request “${only.title}” again in ${minutesLabel(Date.parse(only.availableAt!) - Date.now())}.`
        : only
          ? `“${only.title}” has already been sent to your Telegram.`
          : "There are no videos available to send right now. Check your Telegram chat for the ones already sent.";
    throw new DeliveryError(msg, "nothing_available");
  }

  const byId = new Map((await activeVideos()).map((v) => [v.id, v]));
  const protect = flag(s["videos.protect_content"]);
  const getAll = !opts.videoIds;
  const intro = s["videos.intro_message"]?.trim();
  const outro = s["videos.outro_message"]?.trim();
  const notStarted = (remaining: number[]) =>
    new DeliveryError("Open the bot in Telegram and press Start, then your videos will be sent automatically.", "need_start", remaining);

  if (getAll && intro) {
    try {
      const r = await tg<{ message_id: number }>(token, "sendMessage", { chat_id: chatId, text: intro, parse_mode: "HTML", protect_content: protect, disable_web_page_preview: true });
      await recordDelivery({ personId: m.person_id, videoId: null, telegramId: chatId, channel: opts.channel, ok: true, messageId: r.message_id });
    } catch (e) {
      if (isUnreachable(e)) throw notStarted(toSend.map((v) => v.id));
    }
  }

  for (let i = 0; i < toSend.length; i++) {
    const v = byId.get(toSend[i].id);
    if (!v) continue;
    try {
      const res = await tg<{ message_id: number }>(token, "copyMessage", copyParams(v, chatId, protect));
      report.sent++;
      report.results.push({ videoId: v.id, title: v.title, ok: true });
      await recordDelivery({ personId: m.person_id, videoId: v.id, telegramId: chatId, channel: opts.channel, ok: true, messageId: res.message_id });
    } catch (e) {
      // The person hasn't started the bot: nothing more will get through, so the bot sends the rest after /start.
      if (isUnreachable(e)) {
        if (report.sent > 0) await markDelivered(m, s, opts, report);
        throw notStarted(toSend.slice(i).map((x) => x.id));
      }
      const msg = (e as Error).message;
      report.failed++;
      report.results.push({ videoId: v.id, title: v.title, ok: false, error: msg });
      await recordDelivery({ personId: m.person_id, videoId: v.id, telegramId: chatId, channel: opts.channel, ok: false, error: msg });
      await incidentForFailure(e, v, m);
    }
    await new Promise((r) => setTimeout(r, 60)); // stay well under Telegram's per-chat rate limit
  }

  if (getAll && report.sent > 0 && outro) {
    try {
      const r = await tg<{ message_id: number }>(token, "sendMessage", { chat_id: chatId, text: outro, parse_mode: "HTML", protect_content: protect, disable_web_page_preview: true });
      await recordDelivery({ personId: m.person_id, videoId: null, telegramId: chatId, channel: opts.channel, ok: true, messageId: r.message_id });
    } catch {
      /* the videos went through; a failed outro isn't worth an error */
    }
  }
  if (report.sent > 0) await markDelivered(m, s, opts, report);
  return report;
}

async function markDelivered(
  m: VideoMember,
  _s: Settings,
  opts: { channel: Channel; actor?: { type: "user" | "admin"; id: string | null }; ip?: string | null },
  report: DeliveryReport,
) {
  await exec("UPDATE product_access SET deliveries_count = deliveries_count + 1, last_delivered_at = UTC_TIMESTAMP() WHERE person_id = ? AND product = 'videos'", [m.person_id]);
  const titles = report.results.filter((r) => r.ok).map((r) => r.title);
  await logActivity({
    source: opts.channel === "admin" ? "spaceship" : "videos",
    action: "videos.delivered",
    actorType: opts.actor?.type ?? "user",
    actorId: opts.actor?.id ?? m.telegram_id,
    personId: m.person_id,
    telegramId: m.telegram_id,
    target: titles.length === 1 ? `video:${report.results.find((r) => r.ok)!.videoId}` : null,
    summary: `${report.sent} video${report.sent === 1 ? "" : "s"} sent to ${memberLabel(m)} (${opts.channel})${report.failed ? `, ${report.failed} failed` : ""}`,
    details: { channel: opts.channel, results: report.results },
    ip: opts.ip ?? null,
  });
}
