import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import BulkBlock from "@/components/spaceship/videos/BulkBlock";
import BulkSend from "@/components/spaceship/videos/BulkSend";
import ExportMembers from "@/components/spaceship/videos/ExportMembers";
import { AdminPage, Flash, List, Pager, Panel, Row, StatusPill } from "@/components/spaceship/kit";
import { cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { ago } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listMembers, MEMBER_FILTERS, type MemberFilter } from "@/lib/videos/admin";
import { brokerName, displayName, memberLabel, pendingVideoIds } from "@/lib/videos/members";

export const dynamic = "force-dynamic";

const COLS = "minmax(0,2.2fr) minmax(0,1.4fr) 5.5rem 6.5rem 7rem 1.5rem";

export default async function VideoMembersPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; f?: string; q?: string; page?: string }> }) {
  const [sp, admin] = await Promise.all([searchParams, requireAdminPage()]);
  const filter: MemberFilter = sp.f && sp.f in MEMBER_FILTERS ? (sp.f as MemberFilter) : "all";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Number(sp.page) || 1);
  const { list, total, pages } = await listMembers(filter, q, page);
  const href = (f: MemberFilter) => {
    const p = new URLSearchParams();
    if (f !== "all") p.set("f", f);
    if (q) p.set("q", q);
    const s = p.toString();
    return `/spaceship/videos/members${s ? `?${s}` : ""}`;
  };

  return (
    <AdminPage
      title="Members"
      sub="Everyone who verified a broker account on the exclusive videos page."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {can(admin, "people.export") && <ExportMembers />}
          {can(admin, "videos.members") && (
            <>
              <BulkBlock mode="block" />
              <BulkBlock mode="unblock" />
            </>
          )}
          {can(admin, "videos.broadcast") && <BulkSend />}
        </div>
      }
    >
      <Flash ok={sp.ok} err={sp.err} />
      <Panel
        title={`${total.toLocaleString("en-US")} member${total === 1 ? "" : "s"}`}
        right={
          <form className="relative">
            {filter !== "all" && <input type="hidden" name="f" value={filter} />}
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              name="q"
              defaultValue={q}
              placeholder="Email, account, @username, Telegram ID"
              className="h-9 w-72 max-w-full rounded-xl border border-line bg-white pl-9 pr-3 text-sm outline-none focus:border-ink"
            />
          </form>
        }
        className="[&>div:last-child]:p-0"
      >
        <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line px-5 py-3 text-sm">
          {(Object.keys(MEMBER_FILTERS) as MemberFilter[]).map((k) => (
            <Link key={k} href={href(k)} className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 font-medium", filter === k ? "bg-ink text-white" : "text-muted hover:bg-soft hover:text-ink")}>
              {MEMBER_FILTERS[k]}
            </Link>
          ))}
        </div>
        <List cols={COLS} head={["Member", "Telegram", "Lots", "Videos", "Status", ""]} empty={list.length === 0 && (q || filter !== "all" ? "No members match." : "Nobody has verified yet.")}>
          {list.map((m) => {
            const name = displayName(m);
            const pending = pendingVideoIds(m).length;
            const blocked = m.status === "banned" || !!m.person_blocked;
            return (
              <Link key={m.person_id} href={`/spaceship/videos/members/${m.person_id}`} className="block">
                <Row cols={COLS}>
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{memberLabel(m)}</div>
                    <div className="truncate text-xs text-muted">
                      {brokerName(m.broker)}
                      {name ? ` · ${name}` : ""} · joined {ago(m.access_created_at)}
                    </div>
                  </div>
                  <div className="min-w-0">
                    {m.telegram_id ? (
                      <>
                        <div className="truncate">{m.telegram_username ? `@${m.telegram_username}` : [m.telegram_first_name, m.telegram_last_name].filter(Boolean).join(" ") || m.telegram_id}</div>
                        <div className="truncate text-xs text-muted">{pending ? `${pending} waiting for bot start` : m.telegram_id}</div>
                      </>
                    ) : (
                      <span className="text-muted">Not linked</span>
                    )}
                  </div>
                  <div className="tabular-nums">{m.lots == null ? "–" : Number(m.lots).toLocaleString("en-US", { maximumFractionDigits: 2 })}</div>
                  <div className="tabular-nums">
                    <div>{m.deliveries_count}× sent</div>
                    <div className="text-xs text-muted">{m.last_delivered_at ? ago(m.last_delivered_at) : "never"}</div>
                  </div>
                  <div>{blocked ? <StatusPill status="banned" /> : <StatusPill status={m.eligible && m.status === "active" ? "active" : "ineligible"} />}</div>
                  <ChevronRight className="size-4 text-muted" aria-hidden />
                </Row>
              </Link>
            );
          })}
        </List>
        <Pager page={page} pages={pages} base="/spaceship/videos/members" query={{ f: filter === "all" ? undefined : filter, q: q || undefined }} />
      </Panel>
      <p className="text-sm text-muted">
        Blocking here only affects exclusive videos. To block someone everywhere, or to see all their products, open them in{" "}
        <Link href="/spaceship/people" className="font-semibold text-ink hover:underline">
          People
        </Link>
        .
      </p>
    </AdminPage>
  );
}
