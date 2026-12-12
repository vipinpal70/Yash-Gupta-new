import { ChevronRight, Search, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { AdminPage, Flash, List, Pager, Panel, Pill, Row, StatusPill } from "@/components/spaceship/kit";
import { cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows, scalar } from "@/lib/db";
import { ago } from "@/lib/format";
import { INDICATOR_JOINS, INDICATOR_STATUS, NEEDS_REMOVAL_SQL, type IndicatorRequest } from "@/lib/indicators";

export const dynamic = "force-dynamic";
export const metadata = { title: "MTF indicators · Spaceship" };

const FILTERS = {
  attention: "Needs attention",
  pending: "Pending",
  removal: "Remove access",
  granted: "Granted",
  rejected: "Rejected",
  removed: "Removed",
  all: "All",
} as const;
type Filter = keyof typeof FILTERS;

const WHERE: Record<Filter, string> = {
  attention: `(r.status = 'pending' OR ${NEEDS_REMOVAL_SQL})`,
  pending: "r.status = 'pending'",
  removal: NEEDS_REMOVAL_SQL,
  granted: "r.status = 'granted'",
  rejected: "r.status = 'rejected'",
  removed: "r.status = 'removed'",
  all: "1 = 1",
};

const PER_PAGE = 50;
const COLS = "minmax(0,2fr) minmax(0,1.2fr) minmax(0,1.3fr) 7rem 7rem 8.5rem 1.5rem";
const STATUS_TONE = { pending: "warn", granted: "good", rejected: "muted", removed: "muted" } as const;

type Item = IndicatorRequest & {
  full_name: string | null;
  person_email: string | null;
  contact_phone: string | null;
  is_blocked: number;
  vip_status: string | null;
  vip_eligible: number | null;
  needs_removal: number;
};

export default async function IndicatorsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; f?: string; q?: string; page?: string }> }) {
  const [sp] = await Promise.all([searchParams, requireAdminPage()]);
  const filter: Filter = sp.f && sp.f in FILTERS ? (sp.f as Filter) : "attention";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Number(sp.page) || 1);

  const where = [WHERE[filter]];
  const params: unknown[] = [];
  if (q) {
    const like = `%${q.replace(/^@/, "")}%`;
    where.push("(r.tradingview_username LIKE ? OR p.full_name LIKE ? OR p.email LIKE ? OR p.contact_phone LIKE ? OR p.telegram_username LIKE ?)");
    params.push(like, like, like, like, like);
  }
  const w = `WHERE ${where.join(" AND ")}`;
  const [total, list, counts] = await Promise.all([
    scalar(`SELECT COUNT(*) FROM indicator_requests r ${INDICATOR_JOINS} ${w}`, params),
    rows<Item>(
      `SELECT r.*, p.full_name, p.email AS person_email, p.contact_phone, p.is_blocked, va.status AS vip_status, va.eligible AS vip_eligible,
              ${NEEDS_REMOVAL_SQL} AS needs_removal
       FROM indicator_requests r ${INDICATOR_JOINS} ${w}
       ORDER BY needs_removal DESC, r.status = 'pending' DESC, r.requested_at DESC LIMIT ? OFFSET ?`,
      [...params, PER_PAGE, (page - 1) * PER_PAGE],
    ),
    rows<{ k: string; n: number }>(
      `SELECT 'pending' AS k, COUNT(*) AS n FROM indicator_requests WHERE status = 'pending'
       UNION ALL SELECT 'removal', COUNT(*) FROM indicator_requests r ${INDICATOR_JOINS} WHERE ${NEEDS_REMOVAL_SQL}`,
    ),
  ]);
  const count = (k: string) => Number(counts.find((c) => c.k === k)?.n ?? 0);
  const badge: Partial<Record<Filter, number>> = { attention: count("pending") + count("removal"), pending: count("pending"), removal: count("removal") };

  const href = (f: Filter) => {
    const u = new URLSearchParams();
    if (f !== "attention") u.set("f", f);
    if (q) u.set("q", q);
    const s = u.toString();
    return `/spaceship/indicators${s ? `?${s}` : ""}`;
  };

  return (
    <AdminPage title="MTF indicators" sub="TradingView access requests. Eligibility follows the 5X Traders community.">
      <Flash ok={sp.ok} err={sp.err} />
      {count("removal") > 0 && filter !== "removal" && (
        <Link href={href("removal")} className="flex items-center gap-2.5 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-[13px] text-red-200 hover:bg-red-500/15">
          <TriangleAlert className="size-4 shrink-0 text-red-300" aria-hidden />
          <span>
            <b className="font-semibold text-red-100">
              {count("removal")} {count("removal") === 1 ? "person has" : "people have"} lost 5X Traders access
            </b>{" "}
            but still have indicator access. Remove it on TradingView, then mark it removed.
          </span>
        </Link>
      )}
      <Panel
        title={`${total.toLocaleString("en-US")} request${total === 1 ? "" : "s"}`}
        right={
          <form className="relative">
            {filter !== "attention" && <input type="hidden" name="f" value={filter} />}
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input name="q" defaultValue={q} placeholder="Name, email, phone, TradingView" className="h-9 w-72 max-w-full rounded-xl border border-line bg-white pl-9 pr-3 text-sm outline-none focus:border-ink" />
          </form>
        }
        className="[&>div:last-child]:p-0"
      >
        <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line px-5 py-3 text-sm">
          {(Object.keys(FILTERS) as Filter[]).map((k) => (
            <Link key={k} href={href(k)} className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 font-medium", filter === k ? "bg-ink text-white" : "text-muted hover:bg-soft hover:text-ink")}>
              {FILTERS[k]}
              {!!badge[k] && <span className={cn("rounded px-1.5 text-[11px] tabular-nums", k === "removal" ? "bg-red-500/20 text-red-200" : "bg-white/10")}>{badge[k]}</span>}
            </Link>
          ))}
        </div>
        <List
          cols={COLS}
          head={["Member", "Phone", "TradingView", "5X Traders", "Requested", "Status", ""]}
          empty={list.length === 0 && (q ? "No requests match." : filter === "attention" ? "Nothing needs your attention." : "No requests here.")}
        >
          {list.map((r) => {
            const vip = r.is_blocked ? "blocked" : r.vip_status === "active" && Number(r.vip_eligible) ? "eligible" : r.vip_status === "revoked" || r.vip_status === "banned" ? r.vip_status : "ineligible";
            return (
              <Link key={r.person_id} href={`/spaceship/indicators/${r.person_id}`} className="block">
                <Row cols={COLS}>
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{r.full_name || r.name || r.person_email || `Person #${r.person_id}`}</div>
                    <div className="truncate text-xs text-muted">{r.person_email || r.email || "–"}</div>
                  </div>
                  <div className="truncate tabular-nums">{r.contact_phone || r.phone || "–"}</div>
                  <div className="truncate">@{r.tradingview_username}</div>
                  <div>
                    <StatusPill status={vip} />
                  </div>
                  <div className="text-muted">{ago(r.requested_at)}</div>
                  <div>{Number(r.needs_removal) ? <Pill text="Remove access" tone="bad" /> : <Pill text={INDICATOR_STATUS[r.status]} tone={STATUS_TONE[r.status]} />}</div>
                  <ChevronRight className="size-4 text-muted" aria-hidden />
                </Row>
              </Link>
            );
          })}
        </List>
        <Pager page={page} pages={Math.ceil(total / PER_PAGE)} base="/spaceship/indicators" query={{ f: filter === "attention" ? undefined : filter, q: q || undefined }} />
      </Panel>
    </AdminPage>
  );
}
