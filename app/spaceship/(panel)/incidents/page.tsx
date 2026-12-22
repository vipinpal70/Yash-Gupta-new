import { Search as SearchIcon } from "lucide-react";
import Link from "next/link";
import IncidentActions from "@/components/spaceship/IncidentActions";
import { AdminPage, Flash, Pill, StatusPill, ViewOnly, inlineCls, type PillTone, type Search } from "@/components/spaceship/kit";
import Segmented from "@/components/spaceship/Segmented";
import Select from "@/components/spaceship/Select";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows, scalar } from "@/lib/db";
import { INCIDENT_TYPES, SOURCES, type Source } from "@/lib/incidentTypes";
import { can } from "@/lib/permissions";
import { BROKERS } from "@/lib/people";

export const dynamic = "force-dynamic";
const PER_PAGE = 30;

type Inc = {
  id: string;
  source: Source;
  type: string;
  severity: string;
  person_id: string | null;
  telegram_id: string | null;
  reason: string | null;
  details: string | null;
  occurrences: number;
  status: string;
  resolved_by: string | null;
  resolution_note: string | null;
  resolved_at: string | null;
  last_seen_at: string;
  full_name: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  email: string | null;
  similar_ids: string | null;
};

const STATUSES = ["open", "resolved", "ignored"] as const;
const SEVERITIES = ["info", "warning", "error"] as const;
const tone = (severity: string): PillTone => (severity === "error" ? "bad" : severity === "info" ? "info" : "warn");
const when = (v: string | null) =>
  v ? new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";

function parse(s: string | null): Record<string, unknown> | string | null {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<Awaited<Search> & { status?: string; source?: string; type?: string; severity?: string; page?: string }>;
}) {
  const admin = await requireAdminPage();
  const sp = await searchParams;
  const status = sp.status === "all" ? "all" : STATUSES.find((s) => s === sp.status) ?? "open";
  const source = sp.source && sp.source in SOURCES ? (sp.source as Source) : "";
  const type = sp.type && sp.type in INCIDENT_TYPES ? sp.type : "";
  const severity = SEVERITIES.find((s) => s === sp.severity) ?? "";
  const page = Math.max(1, Number(sp.page) || 1);
  const q = (sp.q ?? "").trim().slice(0, 100);

  const where: string[] = [];
  const params: unknown[] = [];
  if (status !== "all") (where.push("i.status = ?"), params.push(status));
  if (source) (where.push("i.source = ?"), params.push(source));
  if (type) (where.push("i.type = ?"), params.push(type));
  if (severity) (where.push("i.severity = ?"), params.push(severity));
  if (q) {
    // Text: the incident's reason, type and details, and the person's name, email and @username.
    // A number (or #number): the incident, person or Telegram ID. Type labels as shown on the page match too.
    const like = (s: string) => `%${s.replace(/[!%_]/g, "!$&")}%`;
    const conds = ["i.reason", "i.type", "i.details", "p.full_name", "p.email"].map((c) => `${c} LIKE ? ESCAPE '!'`);
    params.push(...Array(conds.length).fill(like(q)));
    conds.push("p.telegram_username LIKE ? ESCAPE '!'");
    params.push(like(q.replace(/^@/, "")));
    const id = q.replace(/^#/, "");
    if (/^\d{1,20}$/.test(id)) (conds.push("i.id = ?", "i.person_id = ?", "i.telegram_id = ?"), params.push(id, id, id));
    const labelled = Object.entries(INCIDENT_TYPES).filter(([, v]) => v.label.toLowerCase().includes(q.toLowerCase())).map(([k]) => k);
    if (labelled.length) (conds.push(`i.type IN (${labelled.map(() => "?").join(", ")})`), params.push(...labelled));
    where.push(`(${conds.join(" OR ")})`);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const [total, list, counts] = await Promise.all([
    scalar(`SELECT COUNT(*) FROM incidents i LEFT JOIN people p ON p.id = i.person_id ${w}`, params),
    rows<Inc>(
      `SELECT i.*, p.full_name, p.telegram_username, p.telegram_first_name, p.email,
         (SELECT GROUP_CONCAT(s.id) FROM incidents s
           WHERE s.status = 'open' AND s.id <> i.id AND s.type = i.type AND s.reason <=> i.reason
             AND ((i.person_id IS NOT NULL AND s.person_id = i.person_id) OR (i.telegram_id IS NOT NULL AND s.telegram_id = i.telegram_id))) AS similar_ids
       FROM incidents i LEFT JOIN people p ON p.id = i.person_id
       ${w} ORDER BY i.last_seen_at DESC, i.id DESC LIMIT ? OFFSET ?`,
      [...params, PER_PAGE, (page - 1) * PER_PAGE],
    ),
    rows<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM incidents GROUP BY status"),
  ]);
  const count = (s: string) => Number(counts.find((c) => c.status === s)?.n ?? 0);
  const editable = can(admin, "incidents.manage");
  const query = { status, source, type, severity, q };
  const path = `/spaceship/incidents?${new URLSearchParams(Object.entries({ ...query, page: page > 1 ? String(page) : "" }).filter(([, v]) => v) as [string, string][])}`;
  const pages = Math.ceil(total / PER_PAGE);
  const pageHref = (p: number) => `/spaceship/incidents?${new URLSearchParams(Object.entries({ ...query, page: String(p) }).filter(([, v]) => v) as [string, string][])}`;
  const pagerBtn = "h-7 rounded-md border border-line px-2.5 text-[12px] leading-[26px] text-ink hover:border-[#f97316]";

  const tab = (value: string, label: string) => {
    const active = status === value;
    return (
      <Link
        key={value}
        href={`/spaceship/incidents?${new URLSearchParams({ status: value, ...(q ? { q } : {}) })}`}
        className={`h-7 rounded-md px-2.5 text-[12.5px] leading-7 ${active ? "bg-[#1c1c1c] font-medium text-ink shadow-sm" : "text-muted hover:text-ink"}`}
      >
        {label}
        {value !== "all" && <span className="ml-1 tabular-nums opacity-60">{count(value)}</span>}
      </Link>
    );
  };

  return (
    <AdminPage title="Incidents" sub="Problems from every product, to resolve or ignore. Repeats are counted, not duplicated.">
      <Flash ok={sp.ok} err={sp.err} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-lg border border-line bg-[#0a0a0a] p-0.5">
          {tab("open", "Open")}
          {tab("resolved", "Resolved")}
          {tab("ignored", "Ignored")}
          {tab("all", "All")}
        </div>
        <form method="get" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="status" value={status} />
          <div className="relative w-72 max-w-full">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
            <input
              name="q"
              type="search"
              defaultValue={q}
              maxLength={100}
              placeholder="Reason, name, email, @username, Telegram ID, #id"
              aria-label="Search incidents"
              className={`${inlineCls} w-full pl-8`}
            />
          </div>
          <Select name="source" label="Source" defaultValue={source} submitOnChange className={`${inlineCls} w-auto`}>
            <option value="">All</option>
            {Object.entries(SOURCES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select name="type" label="Type" defaultValue={type} submitOnChange className={`${inlineCls} w-auto`}>
            <option value="">All types</option>
            {Object.entries(INCIDENT_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </Select>
          <Segmented
            name="severity"
            aria-label="Severity"
            defaultValue={severity}
            submitOnChange
            options={[
              { value: "", label: "Any severity" },
              { value: "info", label: "Info" },
              { value: "warning", label: "Warning" },
              { value: "error", label: "Error" },
            ]}
          />
          <Link href={`/spaceship/incidents?status=${status}`} className="h-8 rounded-md border border-line px-3 text-[13px] font-medium leading-[30px] text-ink transition-colors hover:border-zinc-600 hover:bg-white/5">
            Reset
          </Link>
        </form>
      </div>

      {!editable && <p className="text-[12.5px] text-amber-400">View only: your role can’t change incidents.</p>}

      <section className="overflow-hidden rounded-lg border border-line bg-white">
        <div className="no-scrollbar overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-wide text-muted">
                {["When", "Type", "User", "Reason", "Status", ""].map((h, i) => (
                  <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-ink">
              {list.map((i) => {
                const t = INCIDENT_TYPES[i.type as keyof typeof INCIDENT_TYPES];
                const details = parse(i.details);
                const broker = details && typeof details === "object" && typeof details.broker === "string" ? BROKERS[details.broker as keyof typeof BROKERS] ?? details.broker : null;
                const name = i.full_name || (i.telegram_username ? `@${i.telegram_username}` : i.telegram_first_name) || i.email || (i.telegram_id ? `Telegram ${i.telegram_id}` : null);
                const sub = i.telegram_id ?? (i.person_id ? `#${i.person_id}` : null);
                return (
                  <tr key={i.id} className="hover:bg-[#0a0a0a]">
                    <td className="whitespace-nowrap px-3 py-2 align-top text-muted">
                      {when(i.last_seen_at)}
                      {i.occurrences > 1 && <div className="mt-0.5 text-[11.5px]">×{i.occurrences}</div>}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Pill text={t?.label ?? i.type.replace(/_/g, " ")} tone={tone(i.severity)} />
                      <div className="mt-0.5 text-[11.5px] text-muted">{[SOURCES[i.source] ?? i.source, broker].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="px-3 py-2 align-top">
                      {name ? (
                        i.person_id ? (
                          <Link href={`/spaceship/people/${i.person_id}`} className="hover:text-[#f97316] hover:underline">
                            {name}
                          </Link>
                        ) : (
                          name
                        )
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                      {sub && <div className="text-[11.5px] text-muted">{sub}</div>}
                    </td>
                    <td className="max-w-md px-3 py-2 align-top">
                      {i.reason || <span className="text-muted">—</span>}
                      {(details || t?.hint) && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[11.5px] text-muted hover:text-ink">Details</summary>
                          {t?.hint && <p className="mt-1 text-[12px] text-muted">{t.hint}</p>}
                          {details && (
                            <pre className="no-scrollbar mt-1 max-h-64 overflow-auto rounded-md bg-[#0a0a0a] p-2.5 text-[11.5px] leading-relaxed text-ink">
                              {typeof details === "string" ? details : JSON.stringify(details, null, 2)}
                            </pre>
                          )}
                        </details>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <StatusPill status={i.status} />
                      {i.resolved_by && (
                        <div className="mt-0.5 whitespace-nowrap text-[11.5px] text-muted">
                          {i.resolved_by} · {when(i.resolved_at)}
                        </div>
                      )}
                      {i.resolution_note && <div className="mt-0.5 max-w-56 text-[11.5px] text-muted">{i.resolution_note}</div>}
                    </td>
                    <td className="px-3 py-2 align-top">
                      {editable ? (
                        <IncidentActions
                          status={i.status}
                          path={path}
                          incident={{
                            id: String(i.id),
                            typeLabel: t?.label ?? i.type,
                            tone: tone(i.severity),
                            reason: i.reason,
                            user: name ?? "Unknown person",
                            similarIds: i.similar_ids ? String(i.similar_ids).split(",").filter(Boolean) : [],
                          }}
                        />
                      ) : (
                        <ViewOnly />
                      )}
                    </td>
                  </tr>
                );
              })}
              {list.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-muted">
                    {q ? `No incidents match “${q}”.` : "No incidents here."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {total > 0 && (
          <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-[12px] text-muted">
            <span>
              {total.toLocaleString("en-US")} total · page {page} of {Math.max(pages, 1)}
            </span>
            <div className="flex gap-1.5">
              {page > 1 ? <Link className={pagerBtn} href={pageHref(page - 1)}>Prev</Link> : <span className={`${pagerBtn} opacity-40`}>Prev</span>}
              {page < pages ? <Link className={pagerBtn} href={pageHref(page + 1)}>Next</Link> : <span className={`${pagerBtn} opacity-40`}>Next</span>}
            </div>
          </div>
        )}
      </section>
    </AdminPage>
  );
}
