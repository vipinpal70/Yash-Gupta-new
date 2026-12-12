import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { AdminPage, Flash, List, Pager, Panel, Pill, Row } from "@/components/spaceship/kit";
import { cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows, scalar } from "@/lib/db";
import { ago } from "@/lib/format";
import { NEEDS_TEAM_SQL, type Ticket } from "@/lib/support/tickets";

export const dynamic = "force-dynamic";
export const metadata = { title: "Support · Spaceship" };

const FILTERS = { team: "Needs reply", answered: "Answered", closed: "Closed", all: "All" } as const;
type Filter = keyof typeof FILTERS;

const WHERE: Record<Filter, string> = {
  team: NEEDS_TEAM_SQL,
  answered: "t.status = 'answered'",
  closed: "t.status = 'closed'",
  all: "1 = 1",
};

const PER_PAGE = 50;
const COLS = "4.5rem minmax(0,2.2fr) minmax(0,1.6fr) 8.5rem 6.5rem 7.5rem 1.5rem";

type Item = Ticket & { full_name: string | null; email: string | null; telegram_username: string | null; preview: string | null };

function statusPill(t: Ticket) {
  if (t.status === "closed") return <Pill text="Closed" tone="muted" />;
  if (t.status === "open") return <Pill text="Needs reply" tone="warn" />;
  return <Pill text="Answered" tone="good" />;
}

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; f?: string; q?: string; page?: string }> }) {
  const [sp] = await Promise.all([searchParams, requireAdminPage()]);
  const filter: Filter = sp.f && sp.f in FILTERS ? (sp.f as Filter) : "team";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Number(sp.page) || 1);

  const where = [WHERE[filter]];
  const params: unknown[] = [];
  if (q) {
    const num = q.replace(/^#/, "");
    const like = `%${q}%`;
    where.push("(t.id = ? OR t.subject LIKE ? OR p.full_name LIKE ? OR p.email LIKE ? OR p.telegram_username LIKE ?)");
    params.push(/^\d+$/.test(num) ? num : 0, like, like, like, like);
  }
  const w = `WHERE ${where.join(" AND ")}`;
  const JOIN = "FROM support_tickets t LEFT JOIN people p ON p.id = t.person_id";
  const [total, list, team] = await Promise.all([
    scalar(`SELECT COUNT(*) ${JOIN} ${w}`, params),
    rows<Item>(
      `SELECT t.*, p.full_name, p.email, p.telegram_username,
              (SELECT LEFT(m.body, 120) FROM support_messages m WHERE m.ticket_id = t.id AND m.author_type <> 'system' ORDER BY m.id DESC LIMIT 1) AS preview
       ${JOIN} ${w} ORDER BY COALESCE(t.last_message_at, t.created_at) DESC LIMIT ? OFFSET ?`,
      [...params, PER_PAGE, (page - 1) * PER_PAGE],
    ),
    scalar(`SELECT COUNT(*) FROM support_tickets t WHERE ${NEEDS_TEAM_SQL}`),
  ]);

  const href = (f: Filter) => {
    const u = new URLSearchParams();
    if (f !== "team") u.set("f", f);
    if (q) u.set("q", q);
    const s = u.toString();
    return `/spaceship/support${s ? `?${s}` : ""}`;
  };

  return (
    <AdminPage title="Support tickets" sub="Tickets raised in the website’s support widget, answered by the team. Ask AI conversations are under AI chats.">
      <Flash ok={sp.ok} err={sp.err} />
      <Panel
        title={`${total.toLocaleString("en-US")} ticket${total === 1 ? "" : "s"}`}
        right={
          <form className="relative">
            {filter !== "team" && <input type="hidden" name="f" value={filter} />}
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input name="q" defaultValue={q} placeholder="#id, subject, name, email" className="h-9 w-72 max-w-full rounded-xl border border-line bg-white pl-9 pr-3 text-sm outline-none focus:border-ink" />
          </form>
        }
        className="[&>div:last-child]:p-0"
      >
        <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line px-5 py-3 text-sm">
          {(Object.keys(FILTERS) as Filter[]).map((k) => (
            <Link key={k} href={href(k)} className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 font-medium", filter === k ? "bg-ink text-white" : "text-muted hover:bg-soft hover:text-ink")}>
              {FILTERS[k]}
              {k === "team" && team > 0 && <span className="rounded bg-white/10 px-1.5 text-[11px] tabular-nums">{team}</span>}
            </Link>
          ))}
        </div>
        <List cols={COLS} head={["Ticket", "Subject", "Member", "Status", "Messages", "Last activity", ""]} empty={list.length === 0 && (q ? "No tickets match." : filter === "team" ? "Nothing waiting for a reply." : "No tickets here.")}>
          {list.map((t) => (
            <Link key={t.id} href={`/spaceship/support/tickets/${t.id}`} className="block">
              <Row cols={COLS}>
                <div className="font-mono text-muted">#{t.id}</div>
                <div className="min-w-0">
                  <div className={cn("truncate", t.status === "open" ? "font-semibold" : "font-medium")}>{t.subject}</div>
                  <div className="truncate text-xs text-muted">{t.preview || "–"}</div>
                </div>
                <div className="min-w-0">
                  <div className="truncate">{t.full_name || t.email || `Person #${t.person_id}`}</div>
                  <div className="truncate text-xs text-muted">{t.email || (t.telegram_username ? `@${t.telegram_username}` : "–")}</div>
                </div>
                <div>{statusPill(t)}</div>
                <div className="tabular-nums text-muted">{t.message_count}</div>
                <div className="text-muted">{ago(t.last_message_at ?? t.created_at)}</div>
                <ChevronRight className="size-4 text-muted" aria-hidden />
              </Row>
            </Link>
          ))}
        </List>
        <Pager page={page} pages={Math.ceil(total / PER_PAGE)} base="/spaceship/support" query={{ f: filter === "team" ? undefined : filter, q: q || undefined }} />
      </Panel>
    </AdminPage>
  );
}
