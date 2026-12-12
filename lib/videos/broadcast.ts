import "server-only";
import { exec, one, rows } from "../db";
import { flag, type Settings } from "../settings";
import { isUnreachable, tg } from "../telegram";
import { copyParams, incidentForFailure, recordDelivery } from "./delivery";
import { activeVideos, MEMBER_SELECT, type Video, type VideoMember } from "./members";

/*
 * Bulk "send videos to everyone" (broadcasts table). The admin's browser drives it: it asks for the plan,
 * starts a run (one broadcasts row), then sends batches of [personId, videoId] items at ~20 messages per
 * second and finally marks the run done or stopped. Every message goes to video_deliveries with
 * channel 'broadcast' and the run's broadcast_id.
 */

/** One message to send: [personId, videoId]. */
export type BroadcastItem = [string, number];
export type BroadcastMode = "all" | "new_only";

export interface BroadcastPlan {
  mode: BroadcastMode;
  items: BroadcastItem[];
  /** People who will receive at least one video. */
  recipients: number;
  /** Eligible, unblocked members with Telegram linked (whether or not they get anything). */
  linkedMembers: number;
  videos: number;
}

/** Most messages one batch may carry (the admin page sends 20 per second). */
export const MAX_BATCH = 25;

const RECIPIENTS = `a.product = 'videos' AND a.status = 'active' AND a.eligible = 1 AND p.is_blocked = 0 AND p.telegram_id IS NOT NULL`;

/**
 * Who gets which videos.
 *  - all:      every active video to every eligible, unblocked member with Telegram (ignores history and cooldowns)
 *  - new_only: only videos a member has never received (since their last admin reset)
 * Items are ordered member by member, videos in list order, so each member receives them in sequence.
 */
export async function planBroadcast(mode: BroadcastMode): Promise<BroadcastPlan> {
  const members = await rows<{ id: string }>(`SELECT p.id FROM product_access a JOIN people p ON p.id = a.person_id WHERE ${RECIPIENTS} ORDER BY p.id ASC`);
  const videos = await activeVideos();
  let received = new Set<string>();
  if (mode === "new_only") {
    const got = await rows<{ person_id: string; video_id: number }>(
      `SELECT d.person_id, d.video_id FROM video_deliveries d
       JOIN product_access a ON a.person_id = d.person_id AND a.product = 'videos'
       WHERE d.status = 'sent' AND d.video_id IS NOT NULL AND (a.delivery_reset_at IS NULL OR d.created_at > a.delivery_reset_at)
       GROUP BY d.person_id, d.video_id`,
    );
    received = new Set(got.map((r) => `${r.person_id}:${r.video_id}`));
  }
  const items: BroadcastItem[] = [];
  const recipients = new Set<string>();
  for (const m of members) {
    for (const v of videos) {
      if (received.has(`${m.id}:${v.id}`)) continue;
      items.push([String(m.id), v.id]);
      recipients.add(String(m.id));
    }
  }
  return { mode, items, recipients: recipients.size, linkedMembers: members.length, videos: videos.length };
}

export async function startBroadcast(mode: BroadcastMode, recipients: number, by: string) {
  const r = await exec("INSERT INTO broadcasts (kind, mode, started_by, status, recipients, started_at) VALUES ('videos', ?, ?, 'running', ?, UTC_TIMESTAMP())", [mode, by, recipients]);
  return String(r.insertId);
}

export async function finishBroadcast(id: string, status: "done" | "stopped" | "failed") {
  await exec("UPDATE broadcasts SET status = ?, finished_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'running'", [status, id]);
}

export const getBroadcast = (id: string) => one<{ id: string; status: string }>("SELECT id, status FROM broadcasts WHERE id = ?", [id]);

export type ItemStatus = "sent" | "failed" | "unreachable" | "skipped";
export interface ItemResult {
  personId: string;
  videoId: number;
  status: ItemStatus;
  error?: string;
}

/**
 * Sends one batch. People are processed in parallel; each person's videos go one after another so they arrive
 * in order. If the bot can't reach someone (not started / blocked), the rest of their videos in this batch are
 * marked unreachable without calling Telegram again. Counters on the broadcasts row are updated.
 */
export async function sendBroadcastBatch(broadcastId: string, items: BroadcastItem[], s: Settings): Promise<ItemResult[]> {
  if (!items.length) return [];
  const ids = [...new Set(items.map(([p]) => p))];
  const members = await rows<VideoMember>(`${MEMBER_SELECT} WHERE a.product = 'videos' AND a.person_id IN (${ids.map(() => "?").join(",")})`, ids);
  const byPerson = new Map(members.map((m) => [String(m.person_id), m]));
  const videoById = new Map<number, Video>((await activeVideos()).map((v) => [v.id, v]));
  const protect = flag(s["videos.protect_content"]);
  const token = s["telegram.bot_token"];

  const groups = new Map<string, number[]>();
  for (const [p, v] of items) groups.set(p, [...(groups.get(p) ?? []), v]);

  const results: ItemResult[] = [];
  await Promise.all(
    [...groups].map(async ([personId, videoIds]) => {
      const m = byPerson.get(personId);
      let unreachable = false;
      let sentAny = false;
      for (const videoId of videoIds) {
        const v = videoById.get(videoId);
        if (!m || !m.telegram_id || m.person_blocked || m.status !== "active" || !m.eligible || !v) {
          results.push({ personId, videoId, status: "skipped", error: !v ? "Video is no longer active" : "Member is no longer eligible or linked" });
          continue;
        }
        if (unreachable) {
          results.push({ personId, videoId, status: "unreachable", error: "The bot can't message this member" });
          continue;
        }
        const chatId = String(m.telegram_id);
        try {
          const res = await tg<{ message_id: number }>(token, "copyMessage", copyParams(v, chatId, protect));
          sentAny = true;
          results.push({ personId, videoId, status: "sent" });
          await recordDelivery({ personId, videoId, telegramId: chatId, channel: "broadcast", broadcastId, ok: true, messageId: res.message_id });
        } catch (e) {
          const msg = (e as Error).message;
          if (isUnreachable(e)) unreachable = true;
          results.push({ personId, videoId, status: unreachable ? "unreachable" : "failed", error: msg });
          await recordDelivery({ personId, videoId, telegramId: chatId, channel: "broadcast", broadcastId, ok: false, error: msg });
          if (!unreachable) await incidentForFailure(e, v, m);
        }
      }
      if (sentAny) {
        await exec("UPDATE product_access SET deliveries_count = deliveries_count + 1, last_delivered_at = UTC_TIMESTAMP() WHERE person_id = ? AND product = 'videos'", [personId]);
      }
    }),
  );
  const count = (st: ItemStatus) => results.filter((r) => r.status === st).length;
  await exec("UPDATE broadcasts SET sent = sent + ?, failed = failed + ?, not_started = not_started + ?, skipped = skipped + ? WHERE id = ?", [
    count("sent"),
    count("failed"),
    count("unreachable"),
    count("skipped"),
    broadcastId,
  ]);
  return results;
}
