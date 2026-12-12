import "server-only";
import { exec, one, rows } from "../db";
import { getSettings } from "../settings";
import { verifyVideoSource, type VerifyResult } from "../telegram";
import type { Video } from "./members";

/* The video list as admins see it (all videos, with send counts). */

export type AdminVideo = Video & { sent_count: number; last_sent_at: string | null };

export const listVideos = () =>
  rows<AdminVideo>(
    `SELECT v.*, (SELECT COUNT(*) FROM video_deliveries d WHERE d.video_id = v.id AND d.status = 'sent') AS sent_count,
            (SELECT MAX(created_at) FROM video_deliveries d WHERE d.video_id = v.id AND d.status = 'sent') AS last_sent_at
     FROM videos v ORDER BY v.sort_order ASC, v.id ASC`,
  );

export const getVideo = (id: number) => one<Video>("SELECT * FROM videos WHERE id = ?", [id]);

/**
 * Checks the bot can copy the message (bot is admin of the channel; with telegram.test_chat_id set it also
 * sends a test copy there) and stores the result on the video. Null when no bot token is set.
 */
export async function verifyAndSave(id: number, chatId: string, messageId: number): Promise<VerifyResult | null> {
  const s = await getSettings("telegram.");
  if (!s["telegram.bot_token"]) return null;
  const v: VerifyResult = await verifyVideoSource(s["telegram.bot_token"], chatId, messageId, s["telegram.test_chat_id"] || undefined).catch((e) => ({
    ok: false,
    message: (e as Error).message,
  }));
  await exec(
    `UPDATE videos SET verify_status = ?, verify_message = ?, verified_at = UTC_TIMESTAMP(),
       chat_title = COALESCE(?, chat_title), from_chat_id = COALESCE(?, from_chat_id) WHERE id = ?`,
    [v.ok ? "ok" : "error", v.message.slice(0, 1000), v.chatTitle ?? null, v.chatId ?? null, id],
  );
  return v;
}

/** Renumbers sort_order 1..n in the given order. */
export async function saveOrder(ids: number[]) {
  for (let i = 0; i < ids.length; i++) await exec("UPDATE videos SET sort_order = ? WHERE id = ?", [i + 1, ids[i]]);
}
