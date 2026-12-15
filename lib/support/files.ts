import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { exec, one, rows, scalar } from "../db";

/*
 * Support attachments: images only (PNG, JPEG, WebP, GIF), checked by their first bytes, up to 8 MB.
 * Saved on the server's disk under SUPPORT_STORAGE_DIR (default ./storage/support), never in /public.
 * /api/support/files/[id] serves them only to the ticket's owner and to admins.
 */

export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_PER_MESSAGE = 6;
const DIR = path.resolve(process.env.SUPPORT_STORAGE_DIR || path.join(process.cwd(), "storage", "support"));

export type AttachmentRow = {
  id: string;
  person_id: string | null;
  admin_username: string | null;
  ticket_id: string | null;
  message_id: string | null;
  ai_message_id: string | null;
  filename: string;
  mime_type: string;
  size: number;
  storage_path: string;
};
export type Attachment = { id: string; name: string; size: number; type: string; url: string };

export const toAttachment = (r: Pick<AttachmentRow, "id" | "filename" | "size" | "mime_type">): Attachment => ({
  id: r.id,
  name: r.filename,
  size: Number(r.size),
  type: r.mime_type,
  url: `/api/support/files/${r.id}`,
});

/** Image type from the file's first bytes (the name and the browser's claim aren't trusted). */
export function sniffImage(b: Uint8Array): { ext: string; mime: string } | null {
  const at = (i: number, bytes: number[]) => bytes.every((v, j) => b[i + j] === v);
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ext: "png", mime: "image/png" };
  if (at(0, [0xff, 0xd8, 0xff])) return { ext: "jpg", mime: "image/jpeg" };
  if (at(0, [0x47, 0x49, 0x46, 0x38])) return { ext: "gif", mime: "image/gif" };
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return { ext: "webp", mime: "image/webp" };
  return null;
}

const cleanName = (name: string, ext: string) => {
  const base = (name || "image").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "").trim().slice(0, 120) || "image";
  return /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.${ext}`;
};

export class UploadError extends Error {}

/** Saves one uploaded image; it stays unattached until a message claims it. */
export async function saveUpload(file: File, owner: { personId?: string | number; admin?: string }): Promise<Attachment> {
  if (file.size === 0) throw new UploadError("That file is empty.");
  if (file.size > MAX_BYTES) throw new UploadError("Images can be up to 8 MB.");
  if (owner.personId) {
    const recent = await scalar("SELECT COUNT(*) FROM support_attachments WHERE person_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR", [owner.personId]);
    if (recent >= 40) throw new UploadError("Too many uploads. Please try again in a little while.");
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(data);
  if (!kind) throw new UploadError("Only images can be attached (PNG, JPG, WebP or GIF).");

  const id = randomBytes(16).toString("hex");
  const now = new Date();
  const rel = path.posix.join(String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, "0"), `${id}.${kind.ext}`);
  const abs = path.join(DIR, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, data);
  const name = cleanName(file.name, kind.ext);
  await exec("INSERT INTO support_attachments (id, person_id, admin_username, filename, mime_type, size, storage_path) VALUES (?, ?, ?, ?, ?, ?, ?)", [
    id,
    owner.personId ?? null,
    owner.admin ?? null,
    name,
    kind.mime,
    data.length,
    rel,
  ]);
  return toAttachment({ id, filename: name, size: data.length, mime_type: kind.mime });
}

export const getAttachment = (id: string) => (/^[a-f0-9]{32}$/.test(id) ? one<AttachmentRow>("SELECT * FROM support_attachments WHERE id = ?", [id]) : Promise.resolve(null));

/** Absolute path of a stored file; never outside the storage folder. */
function storedPath(storagePath: string) {
  const abs = path.resolve(DIR, storagePath);
  if (!abs.startsWith(DIR + path.sep)) throw new Error("Bad attachment path");
  return abs;
}

export const readAttachmentFile = async (r: AttachmentRow) => readFile(storedPath(r.storage_path));

/** Removes a stored file from disk. One that's already gone is fine. */
export const deleteAttachmentFile = async (storagePath: string) => rm(storedPath(storagePath), { force: true });

/** Attaches the uploader's own unsent uploads to a message. Returns how many were attached. */
export async function claimAttachments(ids: unknown, ticketId: string | number, messageId: string | number, owner: { personId?: string | number; admin?: string }) {
  const list = (Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && /^[a-f0-9]{32}$/.test(x)).slice(0, MAX_PER_MESSAGE);
  if (!list.length) return 0;
  const who = owner.personId ? "person_id = ?" : "admin_username = ?";
  const r = await exec(
    `UPDATE support_attachments SET ticket_id = ?, message_id = ? WHERE id IN (${list.map(() => "?").join(",")}) AND message_id IS NULL AND ${who}`,
    [ticketId, messageId, ...list, owner.personId ?? owner.admin],
  );
  return r.affectedRows;
}

/** Attachments of these messages, grouped by message id. */
export async function attachmentsByMessage(messageIds: (string | number)[]) {
  const map = new Map<string, Attachment[]>();
  if (!messageIds.length) return map;
  const list = await rows<AttachmentRow>(`SELECT * FROM support_attachments WHERE message_id IN (${messageIds.map(() => "?").join(",")}) ORDER BY created_at`, messageIds);
  for (const r of list) {
    const k = String(r.message_id);
    map.set(k, [...(map.get(k) ?? []), toAttachment(r)]);
  }
  return map;
}

/** Attaches the member's own unsent uploads to an Ask AI message. */
export async function claimAiAttachments(ids: unknown, aiMessageId: string | number, personId: string | number) {
  const list = (Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && /^[a-f0-9]{32}$/.test(x)).slice(0, MAX_PER_MESSAGE);
  if (!list.length) return 0;
  const r = await exec(
    `UPDATE support_attachments SET ai_message_id = ? WHERE id IN (${list.map(() => "?").join(",")}) AND message_id IS NULL AND ai_message_id IS NULL AND person_id = ?`,
    [aiMessageId, ...list, personId],
  );
  return r.affectedRows;
}

/** Attachments of these Ask AI messages, grouped by message id. */
export async function attachmentsByAiMessage(ids: (string | number)[]) {
  const map = new Map<string, AttachmentRow[]>();
  if (!ids.length) return map;
  const list = await rows<AttachmentRow>(`SELECT * FROM support_attachments WHERE ai_message_id IN (${ids.map(() => "?").join(",")}) ORDER BY created_at`, ids);
  for (const r of list) {
    const k = String(r.ai_message_id);
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return map;
}
