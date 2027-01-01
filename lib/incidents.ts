import "server-only";
import { rows } from "./db";
import { INCIDENT_STATUSES, INCIDENT_TYPES, SOURCES, type Source } from "./incidentTypes";
import { BROKERS, profilePhone, type Broker } from "./people";
import type { Cell } from "./videos/export";

/*
 * Filters and export of /spaceship/incidents. The page and the export share parseIncidentFilters and
 * incidentWhere, so a downloaded file always holds exactly what the page lists.
 */

const SEVERITIES = ["info", "warning", "error"] as const;

export type IncidentFilters = {
  status: (typeof INCIDENT_STATUSES)[number] | "all";
  source: Source | "";
  type: string;
  severity: (typeof SEVERITIES)[number] | "";
  /** Days in India time (YYYY-MM-DD), both included, on when the incident last happened. */
  from: string;
  to: string;
  q: string;
};

const isDay = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^2\d{3}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

/** Reads the page's query string; anything unknown is ignored. */
export function parseIncidentFilters(get: (key: string) => unknown): IncidentFilters {
  const str = (key: string) => {
    const v = get(key);
    return typeof v === "string" ? v.trim() : "";
  };
  const source = str("source");
  const type = str("type");
  let from = isDay(str("from")) ? str("from") : "";
  let to = isDay(str("to")) ? str("to") : "";
  if (from && to && from > to) [from, to] = [to, from];
  return {
    status: str("status") === "all" ? "all" : (INCIDENT_STATUSES.find((s) => s === str("status")) ?? "open"),
    source: Object.hasOwn(SOURCES, source) ? (source as Source) : "",
    type: Object.hasOwn(INCIDENT_TYPES, type) ? type : "",
    severity: SEVERITIES.find((s) => s === str("severity")) ?? "",
    from,
    to,
    q: str("q").slice(0, 100),
  };
}

/** Query string for links that keep the filters. Empty ones are left out. */
export function incidentQuery(f: IncidentFilters, extra: Record<string, string> = {}) {
  return new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v)).toString();
}

/** Midnight in India, `addDays` days after `day`, as the UTC text the database stores. */
const istMidnight = (day: string, addDays = 0) =>
  new Date(Date.parse(`${day}T00:00:00+05:30`) + addDays * 86_400_000).toISOString().slice(0, 19).replace("T", " ");

/** WHERE for `incidents i LEFT JOIN people p`, or "" without filters. */
export function incidentWhere(f: IncidentFilters): { sql: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, ...values: unknown[]) => {
    where.push(sql);
    params.push(...values);
  };
  if (f.status !== "all") add("i.status = ?", f.status);
  if (f.source) add("i.source = ?", f.source);
  if (f.type) add("i.type = ?", f.type);
  if (f.severity) add("i.severity = ?", f.severity);
  if (f.from) add("i.last_seen_at >= ?", istMidnight(f.from));
  if (f.to) add("i.last_seen_at < ?", istMidnight(f.to, 1));
  if (f.q) {
    // Text: the incident's reason, type, details and resolve / ignore note, and the person's name, email and @username.
    // A number (or #number): the incident, person or Telegram ID; 5+ digits also a phone number, however it's spaced.
    // Type labels as shown on the page match too.
    const like = (s: string) => `%${s.replace(/[!%_]/g, "!$&")}%`;
    const conds = ["i.reason", "i.type", "i.details", "i.resolution_note", "p.full_name", "p.email"].map((c) => `${c} LIKE ? ESCAPE '!'`);
    const values: unknown[] = Array(conds.length).fill(like(f.q));
    conds.push("p.telegram_username LIKE ? ESCAPE '!'");
    values.push(like(f.q.replace(/^@/, "")));
    const id = f.q.replace(/^#/, "");
    if (/^\d{1,20}$/.test(id)) (conds.push("i.id = ?", "i.person_id = ?", "i.telegram_id = ?"), values.push(id, id, id));
    const digits = f.q.replace(/[\s()+-]/g, "");
    if (/^\d{5,15}$/.test(digits)) (conds.push("p.phone LIKE ?", "p.contact_phone LIKE ?"), values.push(`%${digits}%`, `%${digits}%`));
    const labelled = Object.entries(INCIDENT_TYPES).filter(([, v]) => v.label.toLowerCase().includes(f.q.toLowerCase())).map(([k]) => k);
    if (labelled.length) (conds.push(`i.type IN (${labelled.map(() => "?").join(", ")})`), values.push(...labelled));
    add(`(${conds.join(" OR ")})`, ...values);
  }
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
}

/* ------------------------------------------------------------------ export */

type ExportRow = {
  id: string;
  source: string;
  type: string;
  severity: string;
  person_id: string | null;
  telegram_id: string | null;
  reason: string | null;
  occurrences: number;
  status: string;
  resolved_by: string | null;
  resolution_note: string | null;
  resolved_at: string | null;
  last_seen_at: string | null;
  created_at: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  contact_phone: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  telegram_last_name: string | null;
  d_broker: string | null;
  d_account: string | null;
  d_email: string | null;
  d_tried_by: string | null;
  d_linked_to: string | null;
  d_owner: string | null;
};

/** One value from the details JSON, without loading the whole API response. Details can be cut-off JSON, hence JSON_VALID. */
const detail = (key: string) => `JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(i.details), i.details, '{}'), '$.${key}'))`;
/** A JSON null comes back as the text "null". */
const known = (v: string | null) => (v && v !== "null" ? v : null);

/** UTC database time as India time: "2026-12-31 16:35". */
const ist = (v: string | null) =>
  v ? new Date(Date.parse(`${v.replace(" ", "T")}Z`) + 330 * 60_000).toISOString().slice(0, 16).replace("T", " ") : null;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The broker named in the details, else the one the type or reason mentions (the website doesn't save it separately). */
function brokerOf(r: ExportRow) {
  const b = known(r.d_broker);
  if (b) return BROKERS[b as Broker] ?? b;
  return Object.entries(BROKERS).find(([key, label]) => r.type.startsWith(`${key}_`) || new RegExp(`\\b${label}\\b`).test(r.reason ?? ""))?.[1] ?? null;
}

/**
 * "Account already linked": who tried the account and who owns it. The website files the incident under the
 * owner; the community bot and cashback file it under the person who tried.
 */
function takenBy(r: ExportRow): { tried: string | null; owner: string | null } {
  if (r.type !== "account_taken") return { tried: null, owner: null };
  const owner = known(r.d_linked_to) ?? known(r.d_owner);
  if (owner) return { tried: r.person_id, owner };
  if (r.source === "website") return { tried: known(r.d_tried_by), owner: r.person_id };
  return { tried: r.person_id, owner: null };
}

const COLUMNS: [string, (r: ExportRow) => Cell][] = [
  ["Incident ID", (r) => String(r.id)],
  ["Name", (r) => r.full_name || [r.telegram_first_name, r.telegram_last_name].filter(Boolean).join(" ") || null],
  ["Email", (r) => r.email],
  ["Phone", (r) => profilePhone(r)],
  ["Telegram username", (r) => (r.telegram_username ? r.telegram_username.replace(/^@/, "") : null)],
  ["Telegram ID", (r) => r.telegram_id],
  ["Person ID", (r) => r.person_id],
  ["Category", (r) => INCIDENT_TYPES[r.type as keyof typeof INCIDENT_TYPES]?.label ?? r.type.replace(/_/g, " ")],
  ["Product", (r) => SOURCES[r.source as Source] ?? r.source],
  ["Severity", (r) => capital(r.severity)],
  ["Reason", (r) => r.reason],
  ["Broker", brokerOf],
  ["Account entered", (r) => known(r.d_account) ?? (r.source === "cashback" ? known(r.d_email) : null)],
  ["Tried by (person ID)", (r) => takenBy(r).tried],
  ["Account owner (person ID)", (r) => takenBy(r).owner],
  ["First seen (IST)", (r) => ist(r.created_at)],
  ["Last seen (IST)", (r) => ist(r.last_seen_at)],
  ["Times", (r) => Number(r.occurrences)],
  ["Status", (r) => capital(r.status)],
  ["Resolve / ignore note", (r) => r.resolution_note],
  ["Resolved / ignored by", (r) => r.resolved_by],
  ["Resolved / ignored at (IST)", (r) => ist(r.resolved_at)],
];

export const EXPORT_LIMIT = 50_000;

/** Every incident matching the filters, newest first like the page. null when there are more than EXPORT_LIMIT. */
export async function exportIncidents(f: IncidentFilters): Promise<{ headers: string[]; data: Cell[][] } | null> {
  const { sql, params } = incidentWhere(f);
  const list = await rows<ExportRow>(
    `SELECT i.id, i.source, i.type, i.severity, i.person_id, COALESCE(i.telegram_id, p.telegram_id) AS telegram_id, i.reason, i.occurrences, i.status, i.resolved_by,
       i.resolution_note, i.resolved_at, i.last_seen_at, i.created_at,
       p.full_name, p.email, p.phone, p.contact_phone, p.telegram_username, p.telegram_first_name, p.telegram_last_name,
       ${detail("broker")} AS d_broker, ${detail("account")} AS d_account, ${detail("email")} AS d_email,
       ${detail("triedBy")} AS d_tried_by, ${detail("linked_to_person_id")} AS d_linked_to, ${detail("ownerId")} AS d_owner
     FROM incidents i LEFT JOIN people p ON p.id = i.person_id
     ${sql} ORDER BY i.last_seen_at DESC, i.id DESC LIMIT ?`,
    [...params, EXPORT_LIMIT + 1],
  );
  if (list.length > EXPORT_LIMIT) return null;
  return { headers: COLUMNS.map(([h]) => h), data: list.map((r) => COLUMNS.map(([, get]) => get(r))) };
}
