import "server-only";
import { one, rows, scalar } from "../db";
import { MEMBER_SELECT, type VideoMember } from "./members";

/* Read-only queries for /spaceship/videos. */

export const MEMBER_FILTERS = {
  all: "All",
  eligible: "Eligible",
  ineligible: "Not eligible",
  linked: "Telegram linked",
  not_linked: "No Telegram",
  delivered: "Got videos",
  pending: "Waiting for bot start",
  banned: "Blocked",
  elefin: "Elefin",
  xm: "XM",
  coinswitch: "CoinSwitch",
} as const;
export type MemberFilter = keyof typeof MEMBER_FILTERS;

export const PAGE_SIZE = 25;

function memberWhere(filter: MemberFilter, q: string) {
  const where = ["a.product = 'videos'"];
  const params: unknown[] = [];
  if (q) {
    where.push(
      `(b.account_ref LIKE ? OR b.email LIKE ? OR b.name LIKE ? OR p.full_name LIKE ? OR p.email LIKE ? OR p.phone LIKE ? OR b.phone LIKE ?
        OR p.telegram_username LIKE ? OR CAST(p.telegram_id AS CHAR) = ? OR b.external_client_id = ? OR CAST(p.id AS CHAR) = ?)`,
    );
    const like = `%${q.replace(/^@/, "")}%`;
    params.push(like, like, like, like, like, like, like, like, q, q, q.replace(/^#/, ""));
  }
  if (filter === "eligible") where.push("a.eligible = 1 AND a.status = 'active'");
  if (filter === "ineligible") where.push("a.eligible = 0");
  if (filter === "linked") where.push("p.telegram_id IS NOT NULL");
  if (filter === "not_linked") where.push("p.telegram_id IS NULL");
  if (filter === "delivered") where.push("a.last_delivered_at IS NOT NULL");
  if (filter === "pending") where.push("a.pending_video_ids IS NOT NULL AND a.pending_video_ids <> '[]'");
  if (filter === "banned") where.push("(a.status = 'banned' OR p.is_blocked = 1)");
  if (filter === "elefin" || filter === "xm" || filter === "coinswitch") {
    where.push("a.broker = ?");
    params.push(filter);
  }
  return { sql: `WHERE ${where.join(" AND ")}`, params };
}

export async function listMembers(filter: MemberFilter, q: string, page: number) {
  const w = memberWhere(filter, q);
  const from = `FROM product_access a JOIN people p ON p.id = a.person_id LEFT JOIN broker_accounts b ON b.id = a.broker_account_id ${w.sql}`;
  const total = await scalar(`SELECT COUNT(*) ${from}`, w.params);
  const list = await rows<VideoMember>(`${MEMBER_SELECT} ${w.sql} ORDER BY a.updated_at DESC, a.id DESC LIMIT ? OFFSET ?`, [...w.params, PAGE_SIZE, (page - 1) * PAGE_SIZE]);
  return { list, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export const allMembers = () => rows<VideoMember>(`${MEMBER_SELECT} WHERE a.product = 'videos' ORDER BY a.id`);

export async function overviewStats() {
  const n = (x: unknown) => Number(x ?? 0);
  const [m, v, d, checks, daily, recent, bc] = await Promise.all([
    one<Record<string, unknown>>(
      `SELECT COUNT(*) AS total, SUM(a.eligible = 1 AND a.status = 'active') AS eligible, SUM(p.telegram_id IS NOT NULL) AS linked,
              SUM(a.eligible = 1 AND a.status = 'active' AND p.telegram_id IS NOT NULL) AS ready,
              SUM(a.last_delivered_at IS NOT NULL) AS delivered, SUM(a.status = 'banned' OR p.is_blocked = 1) AS banned,
              SUM(a.pending_video_ids IS NOT NULL AND a.pending_video_ids <> '[]') AS pending
       FROM product_access a JOIN people p ON p.id = a.person_id WHERE a.product = 'videos'`,
    ),
    one<Record<string, unknown>>("SELECT COUNT(*) AS total, SUM(is_active) AS active, SUM(verify_status = 'error') AS errors FROM videos"),
    one<Record<string, unknown>>(
      `SELECT SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed,
              SUM(status = 'sent' AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY) AS sent24h
       FROM video_deliveries WHERE video_id IS NOT NULL`,
    ),
    one<Record<string, unknown>>(
      `SELECT COUNT(*) AS total, SUM(result = 'passed') AS passed, SUM(result = 'not_found') AS not_found, SUM(result = 'error') AS errors
       FROM verification_checks WHERE product = 'videos' AND created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY`,
    ),
    rows<{ day: string; checks: number; passed: number }>(
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS checks, SUM(result = 'passed') AS passed
       FROM verification_checks WHERE product = 'videos' AND created_at > UTC_TIMESTAMP() - INTERVAL 14 DAY GROUP BY day ORDER BY day`,
    ),
    rows<{ id: string; created_at: string; status: string; channel: string; title: string | null; person_id: string; telegram_username: string | null; account_ref: string | null; broker: string | null; error: string | null }>(
      `SELECT d.id, d.created_at, d.status, d.channel, v.title, d.person_id, p.telegram_username, b.account_ref, a.broker, d.error
       FROM video_deliveries d
       LEFT JOIN videos v ON v.id = d.video_id
       LEFT JOIN people p ON p.id = d.person_id
       LEFT JOIN product_access a ON a.person_id = d.person_id AND a.product = 'videos'
       LEFT JOIN broker_accounts b ON b.id = a.broker_account_id
       WHERE d.video_id IS NOT NULL ORDER BY d.id DESC LIMIT 8`,
    ),
    one<{ id: string; status: string; started_at: string; sent: number; recipients: number }>("SELECT id, status, started_at, sent, recipients FROM broadcasts ORDER BY id DESC LIMIT 1"),
  ]);
  return {
    members: { total: n(m?.total), eligible: n(m?.eligible), linked: n(m?.linked), ready: n(m?.ready), delivered: n(m?.delivered), banned: n(m?.banned), pending: n(m?.pending) },
    videos: { total: n(v?.total), active: n(v?.active), errors: n(v?.errors) },
    deliveries: { sent: n(d?.sent), failed: n(d?.failed), sent24h: n(d?.sent24h) },
    checks7d: { total: n(checks?.total), passed: n(checks?.passed), notFound: n(checks?.not_found), errors: n(checks?.errors) },
    daily: daily.map((r) => ({ day: r.day, checks: n(r.checks), passed: n(r.passed) })),
    recent,
    lastBroadcast: bc,
  };
}
