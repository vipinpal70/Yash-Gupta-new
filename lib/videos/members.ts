import "server-only";
import { exec, one, parseJson, rows } from "../db";
import { BROKERS, type Broker } from "../people";
import type { Settings } from "../settings";
import { redelivery } from "./config";

/*
 * A videos "member" is a person with a product_access row for 'videos', plus the broker account that access
 * points to. One query joins people + product_access + broker_accounts so every page sees the same shape.
 */

export type VideoMember = {
  person_id: string;
  telegram_id: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  telegram_last_name: string | null;
  telegram_photo_url: string | null;
  telegram_linked_at: string | null;
  full_name: string | null;
  person_email: string | null;
  email_verified_at: string | null;
  person_phone: string | null;
  person_blocked: number;
  blocked_reason: string | null;
  discord_user_id: string | null;
  first_source: string;
  access_id: string;
  broker: Broker | null;
  status: "active" | "ineligible" | "revoked" | "banned";
  eligible: number;
  verified_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  revoked_by: string | null;
  deliveries_count: number;
  last_delivered_at: string | null;
  pending_video_ids: string | null;
  delivery_reset_at: string | null;
  access_created_at: string;
  access_updated_at: string;
  broker_account_id: string | null;
  account_ref: string | null;
  external_client_id: string | null;
  account_email: string | null;
  account_phone: string | null;
  account_name: string | null;
  country: string | null;
  affiliated: number | null;
  account_status: string | null;
  lots: number | null;
  net_deposit: number | null;
  balance: number | null;
  last_checked_at: string | null;
};

export const MEMBER_SELECT = `
  SELECT p.id AS person_id, p.telegram_id, p.telegram_username, p.telegram_first_name, p.telegram_last_name, p.telegram_photo_url,
    p.telegram_linked_at, p.full_name, p.email AS person_email, p.email_verified_at, p.phone AS person_phone, p.is_blocked AS person_blocked,
    p.blocked_reason, p.discord_user_id, p.first_source,
    a.id AS access_id, a.broker, a.status, a.eligible, a.verified_at, a.revoked_at, a.revoked_reason, a.revoked_by, a.deliveries_count,
    a.last_delivered_at, a.pending_video_ids, a.delivery_reset_at, a.created_at AS access_created_at, a.updated_at AS access_updated_at,
    b.id AS broker_account_id, b.account_ref, b.external_client_id, b.email AS account_email, b.phone AS account_phone, b.name AS account_name,
    b.country, b.affiliated, b.status AS account_status, b.lots, b.net_deposit, b.balance, b.last_checked_at
  FROM product_access a
  JOIN people p ON p.id = a.person_id
  LEFT JOIN broker_accounts b ON b.id = a.broker_account_id`;

export const getMember = (personId: string | number) =>
  one<VideoMember>(`${MEMBER_SELECT} WHERE a.product = 'videos' AND a.person_id = ?`, [String(personId)]);

/** How to show a member: the email for Elefin, the account ID otherwise. */
export function memberLabel(m: Pick<VideoMember, "broker" | "account_ref" | "person_email" | "person_id">) {
  if (m.broker === "xm") return `XM account ${m.account_ref}`;
  if (m.broker === "coinswitch") return `CoinSwitch client ${m.account_ref}`;
  return m.account_ref || m.person_email || `Person #${m.person_id}`;
}

export const telegramName = (m: Pick<VideoMember, "telegram_first_name" | "telegram_last_name">) =>
  [m.telegram_first_name, m.telegram_last_name].filter(Boolean).join(" ") || null;

export const displayName = (m: VideoMember) => m.account_name || m.full_name || telegramName(m) || (m.telegram_username ? `@${m.telegram_username}` : null);

export const brokerName = (b: Broker | null | undefined) => (b ? BROKERS[b] : "–");

/** Member-level reasons a delivery can't happen (not per video), or null. */
export function deliveryBlockReason(m: VideoMember): string | null {
  if (m.person_blocked || m.status === "banned") return "Your access has been disabled. Please contact support.";
  if (!m.eligible || m.status !== "active") return "Your account is not eligible.";
  if (!m.telegram_id) return "Connect your Telegram account first.";
  return null;
}

/* ---------------------------------------------------------------- videos */

export type Video = {
  id: number;
  title: string;
  description: string | null;
  link: string;
  from_chat_id: string;
  message_id: string;
  chat_title: string | null;
  caption: string | null;
  sort_order: number;
  is_active: number;
  verify_status: "unverified" | "ok" | "error";
  verify_message: string | null;
  verified_at: string | null;
  created_by: string | null;
  created_at: string;
};

export const activeVideos = () => rows<Video>("SELECT * FROM videos WHERE is_active = 1 ORDER BY sort_order ASC, id ASC");

export type VideoStatus = "available" | "cooldown" | "sent";

export type MemberVideo = {
  id: number;
  title: string;
  description: string | null;
  status: VideoStatus;
  /** Last successful delivery (since the last admin reset), ISO. */
  lastSentAt: string | null;
  /** When a video in cooldown can be requested again, ISO. */
  availableAt: string | null;
};

const utc = (v: string) => new Date(v.includes("T") ? v : `${v.replace(" ", "T")}Z`);

/** Active videos with this member's per-video availability (re-delivery and cooldown rules apply to each video). */
export async function memberVideos(m: Pick<VideoMember, "person_id" | "delivery_reset_at">, s: Settings): Promise<MemberVideo[]> {
  const videos = await activeVideos();
  const sent = await rows<{ video_id: number; last: string }>(
    `SELECT video_id, MAX(created_at) AS last FROM video_deliveries
     WHERE person_id = ? AND status = 'sent' AND video_id IS NOT NULL AND (? IS NULL OR created_at > ?)
     GROUP BY video_id`,
    [m.person_id, m.delivery_reset_at, m.delivery_reset_at],
  );
  const lastSent = new Map(sent.map((r) => [Number(r.video_id), utc(r.last)]));
  const { allow, cooldownMinutes } = redelivery(s);
  const cooldownMs = cooldownMinutes * 60_000;
  const now = Date.now();

  return videos.map((v): MemberVideo => {
    const base = { id: v.id, title: v.title, description: v.description };
    const last = lastSent.get(v.id) ?? null;
    if (!last) return { ...base, status: "available", lastSentAt: null, availableAt: null };
    if (!allow) return { ...base, status: "sent", lastSentAt: last.toISOString(), availableAt: null };
    const nextAt = last.getTime() + cooldownMs;
    return nextAt > now
      ? { ...base, status: "cooldown", lastSentAt: last.toISOString(), availableAt: new Date(nextAt).toISOString() }
      : { ...base, status: "available", lastSentAt: last.toISOString(), availableAt: null };
  });
}

export function pendingVideoIds(m: Pick<VideoMember, "pending_video_ids">): number[] {
  const list = parseJson<unknown>(m.pending_video_ids, []);
  return Array.isArray(list) ? list.map(Number).filter(Number.isInteger) : [];
}

/** Remember which videos to send once the person presses Start in the bot (the bot process reads this). */
export async function setPendingVideos(personId: string, ids: number[] | null) {
  await exec("UPDATE product_access SET pending_video_ids = ? WHERE person_id = ? AND product = 'videos'", [ids?.length ? JSON.stringify(ids) : null, personId]);
}

export function minutesLabel(ms: number) {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rest = mins % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** What the /exclusive page may know about the signed-in visitor. */
export function publicMember(m: VideoMember, emailVerified: boolean) {
  return {
    label: memberLabel(m),
    broker: (m.broker ?? "elefin") as Broker,
    name: m.account_name || m.full_name || null,
    lots: m.lots == null ? null : Number(m.lots),
    eligible: !!m.eligible && m.status === "active",
    emailVerified,
    telegram: m.telegram_id
      ? { id: String(m.telegram_id), username: m.telegram_username, name: telegramName(m), photoUrl: m.telegram_photo_url }
      : null,
    lastDeliveredAt: m.last_delivered_at,
  };
}
export type PublicMember = ReturnType<typeof publicMember>;
