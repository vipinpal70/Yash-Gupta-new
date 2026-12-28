import { requireAdmin } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { logAdmin } from "@/lib/log";
import { BROKERS } from "@/lib/people";

/** CSV of people matching the same filters as /spaceship/people. Needs people.export. */
export async function GET(request: Request) {
  const { admin, response } = await requireAdmin(request, "people.export");
  if (!admin) return response;
  const sp = new URL(request.url).searchParams;
  const where: string[] = [];
  const params: unknown[] = [];
  const q = sp.get("q")?.trim();
  if (q) {
    const like = `%${q}%`;
    where.push("(p.full_name LIKE ? OR p.email LIKE ? OR p.phone LIKE ? OR p.contact_phone LIKE ? OR p.telegram_username LIKE ? OR CAST(p.telegram_id AS CHAR) = ?)");
    params.push(like, like, like, like, like, q);
  }
  const product = sp.get("product");
  if (product === "vip" || product === "videos") {
    where.push("EXISTS (SELECT 1 FROM product_access a WHERE a.person_id = p.id AND a.product = ?)");
    params.push(product);
  }
  const broker = sp.get("broker");
  if (broker && broker in BROKERS) {
    where.push("EXISTS (SELECT 1 FROM broker_accounts b WHERE b.person_id = p.id AND b.broker = ?)");
    params.push(broker);
  }
  if (sp.get("blocked") === "1") where.push("p.is_blocked = 1");
  const list = await rows<Record<string, unknown>>(
    `SELECT p.id, p.full_name, p.phone, p.contact_phone, p.email, p.telegram_id, p.telegram_username, p.discord_user_id, p.discord_username, p.is_blocked, p.first_source, p.created_at,
       (SELECT GROUP_CONCAT(CONCAT(b.broker, ':', b.account_ref) SEPARATOR ' | ') FROM broker_accounts b WHERE b.person_id = p.id) AS broker_accounts,
       (SELECT a.status FROM product_access a WHERE a.person_id = p.id AND a.product = 'vip') AS vip_status,
       (SELECT a.status FROM product_access a WHERE a.person_id = p.id AND a.product = 'videos') AS videos_status
     FROM people p ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY p.id DESC LIMIT 50000`,
    params,
  );
  const head = ["id", "full_name", "phone", "contact_phone", "email", "telegram_id", "telegram_username", "discord_user_id", "discord_username", "broker_accounts", "vip_status", "videos_status", "is_blocked", "first_source", "created_at"];
  // Quote every cell; prefix formula-looking values so spreadsheets don't execute them.
  const cell = (v: unknown) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [head.join(","), ...list.map((r) => head.map((h) => cell(r[h])).join(","))].join("\r\n");
  await logAdmin(admin, "people_exported", `Exported ${list.length} people`, { details: Object.fromEntries(sp) });
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="people-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
