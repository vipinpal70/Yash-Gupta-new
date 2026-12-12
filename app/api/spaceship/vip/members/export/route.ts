import { requireAdmin } from "@/lib/auth/admin";
import { logAdmin } from "@/lib/log";
import { getVipConfig } from "@/lib/vip/config";
import { exportMembers, parseFilters, type MemberRow } from "@/lib/vip/members";

export const dynamic = "force-dynamic";

// One row per person, with their Discord and Telegram channel status side by side.
const COLUMNS: [keyof MemberRow | "telegram_name", string][] = [
  ["id", "Person ID"],
  ["telegram_id", "Telegram ID"],
  ["telegram_username", "Telegram username"],
  ["telegram_name", "Telegram name"],
  ["full_name", "Name (questionnaire)"],
  ["phone", "Phone"],
  ["phone_verified_at", "Phone verified at (UTC)"],
  ["email", "Email"],
  ["access_status", "VIP access"],
  ["verified_at", "Verified at (UTC)"],
  ["revoked_reason", "Removal reason"],
  ["broker", "Broker"],
  ["account_ref", "Broker account (Elefin email / XM MT5 ID)"],
  ["external_client_id", "Elefin client ID"],
  ["discord_user_id", "Discord ID"],
  ["discord_username", "Discord username"],
  ["discord_name", "Discord name"],
  ["discord_status", "Discord status"],
  ["discord_joined_at", "Discord joined (UTC)"],
  ["discord_reason", "Discord kick/ban reason"],
  ["channel_status", "Telegram channel status"],
  ["channel_joined_at", "Channel joined (UTC)"],
  ["channel_reason", "Channel kick/ban reason"],
  ["deposits", "Deposits (latest)"],
  ["balance", "Balance (latest)"],
  ["lots", "Lots (latest)"],
  ["trades", "Trades (latest)"],
  ["last_trade_at", "Last trade (latest)"],
];

function csvCell(value: unknown) {
  if (value === null || value === undefined) return "";
  let s = String(value);
  // Stop spreadsheet apps from treating user-controlled text as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdmin(request, "people.export");
  if (!admin) return response;

  const filters = parseFilters(new URL(request.url).searchParams);
  const config = await getVipConfig();
  const list = await exportMembers(filters, config.channel.channelId);
  const lines = [COLUMNS.map(([, label]) => label).join(",")];
  for (const r of list) {
    const out: Record<string, unknown> = {
      ...r,
      telegram_name: [r.telegram_first_name, r.telegram_last_name].filter(Boolean).join(" "),
      discord_status: r.discord_status ?? "not joined",
      channel_status: r.channel_status ?? "not joined",
      access_status: r.access_status ?? "none",
    };
    lines.push(COLUMNS.map(([k]) => csvCell(out[k])).join(","));
  }

  await logAdmin(admin, "vip.members_exported", `Exported ${list.length} VIP members to CSV`, { details: { filters } });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="vip-members-${date}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
