// /spaceship admin roles and permissions. Shared by the server (enforcement) and the UI (hiding buttons).
//   super    everything, including managing admins
//   readonly see every page, change nothing
//   custom   see every page, plus the permissions ticked below

export const ROLES = {
  super: { label: "Super admin", description: "Can do everything, including managing admins." },
  readonly: { label: "Read-only", description: "Can see everything, but can’t change anything." },
  custom: { label: "Custom", description: "Can see everything, and do only what’s ticked." },
} as const;
export type Role = keyof typeof ROLES;

export const PERMISSIONS = [
  // People (shared)
  { id: "people.manage", group: "People", label: "Edit people", hint: "Block / unblock, notes, disconnect broker accounts, unlink Telegram or Discord" },
  { id: "people.delete", group: "People", label: "Delete people permanently", hint: "Erase a person and every record about them. Can’t be undone" },
  { id: "people.export", group: "People", label: "Export people", hint: "Download names, phones, emails and Telegram details" },
  { id: "incidents.manage", group: "People", label: "Resolve incidents", hint: "Resolve, ignore and reopen incidents from every product" },
  // 5X Traders community
  { id: "vip.members", group: "5X Traders community", label: "Kick, ban and allow community members", hint: "Discord server and Telegram group" },
  { id: "vip.cleanup", group: "5X Traders community", label: "Inactivity cleanup", hint: "Bulk-remove inactive community members" },
  { id: "vip.settings", group: "5X Traders community", label: "Edit community settings", hint: "Questionnaire, limits, join requirements, Discord and Telegram group" },
  // Exclusive videos
  { id: "videos.manage", group: "Exclusive videos", label: "Add and edit videos", hint: "Add, edit, reorder, activate and delete videos" },
  { id: "videos.members", group: "Exclusive videos", label: "Edit video members", hint: "Send videos, reset delivery, block" },
  { id: "videos.broadcast", group: "Exclusive videos", label: "Bulk send videos", hint: "Send videos to every eligible member" },
  { id: "videos.settings", group: "Exclusive videos", label: "Edit video settings", hint: "Eligibility, delivery messages, email OTP" },
  // Cashback
  { id: "cashback.manage", group: "Cashback", label: "Manage cashback participants", hint: "Pause / resume, sync now, custom rates, balance corrections, commission rules" },
  { id: "cashback.payouts", group: "Cashback", label: "Approve cashback payouts", hint: "Mark payouts as paid or reject them (with or without refund)" },
  { id: "cashback.settings", group: "Cashback", label: "Edit cashback settings", hint: "Default rate, minimum payout, payout methods, INR rate, worker schedule" },
  // Newsletter
  { id: "newsletter.manage", group: "Newsletter", label: "Manage newsletters", hint: "Send, schedule, cancel, rebuild and preview the weekly newsletters, and retry failed emails" },
  { id: "newsletter.settings", group: "Newsletter", label: "Edit newsletter settings", hint: "Schedules, who gets previews, daily sending limit, Traders Marathon section" },
  // MTF indicators
  { id: "indicators.manage", group: "MTF indicators", label: "Handle indicator requests", hint: "Grant or reject TradingView access requests, mark access removed" },
  // Support
  { id: "support.manage", group: "Support", label: "Answer support tickets", hint: "Reply, close and reopen tickets, hand them back to the AI, edit FAQs" },
  { id: "support.settings", group: "Support", label: "Edit support settings", hint: "AI assistant (API key, model, system prompt), subjects, greeting" },
  // Shared integrations
  { id: "brokers.edit", group: "Integrations", label: "Edit brokers", hint: "Elefin, XM, CoinSwitch API access and sign-up links (shared by every product)" },
  { id: "telegram.edit", group: "Integrations", label: "Edit Telegram bot", hint: "Bot token, Telegram Login, Gateway token" },
  // Website
  { id: "website.content", group: "Website", label: "Edit website content", hint: "Homepage text and partners" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["id"];
export const PERMISSION_IDS: Permission[] = PERMISSIONS.map((p) => p.id);

export type AdminLike = { role: string; permissions: string[] } | null | undefined;

/** Can this admin do `permission`? Only super admins can manage admins ("admins.manage"). */
export function can(admin: AdminLike, permission: Permission | "admins.manage") {
  if (!admin) return false;
  if (admin.role === "super") return true;
  if (admin.role !== "custom" || permission === "admins.manage") return false;
  return admin.permissions.includes(permission);
}

export function parsePermissions(raw: unknown): Permission[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      list = [];
    }
  }
  return Array.isArray(list) ? PERMISSION_IDS.filter((p) => (list as unknown[]).includes(p)) : [];
}
