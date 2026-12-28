import { Download, Search } from "lucide-react";
import Link from "next/link";
import { AdminPage, inlineCls, Flash, inputCls, List, Pager, Panel, Row, StatusPill, type Search as SearchParams } from "@/components/spaceship/kit";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows, scalar } from "@/lib/db";
import { ago } from "@/lib/format";
import { can } from "@/lib/permissions";
import { BROKERS, personLabel, type Person } from "@/lib/people";
import Select from "@/components/spaceship/Select";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;
type Row_ = Person & { brokers: string | null; vip_status: string | null; videos_status: string | null };

export default async function PeoplePage({ searchParams }: { searchParams: Promise<Awaited<SearchParams> & { page?: string; product?: string; broker?: string; blocked?: string }> }) {
  const admin = await requireAdminPage();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where: string[] = [];
  const params: unknown[] = [];
  if (sp.q) {
    const like = `%${sp.q.trim()}%`;
    where.push(
      `(p.full_name LIKE ? OR p.email LIKE ? OR p.phone LIKE ? OR p.contact_phone LIKE ? OR p.telegram_username LIKE ? OR CAST(p.telegram_id AS CHAR) = ? OR p.discord_user_id = ? OR p.discord_username LIKE ?
        OR EXISTS (SELECT 1 FROM broker_accounts b WHERE b.person_id = p.id AND (b.account_ref LIKE ? OR b.email LIKE ?)))`,
    );
    params.push(like, like, like, like, like, sp.q.trim(), sp.q.trim(), like, like, like);
  }
  if (sp.product === "vip" || sp.product === "videos") {
    where.push("EXISTS (SELECT 1 FROM product_access a WHERE a.person_id = p.id AND a.product = ?)");
    params.push(sp.product);
  }
  if (sp.broker && sp.broker in BROKERS) {
    where.push("EXISTS (SELECT 1 FROM broker_accounts b WHERE b.person_id = p.id AND b.broker = ?)");
    params.push(sp.broker);
  }
  if (sp.blocked === "1") where.push("p.is_blocked = 1");
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [total, list] = await Promise.all([
    scalar(`SELECT COUNT(*) FROM people p ${w}`, params),
    rows<Row_>(
      `SELECT p.*,
         (SELECT GROUP_CONCAT(DISTINCT b.broker) FROM broker_accounts b WHERE b.person_id = p.id) AS brokers,
         (SELECT a.status FROM product_access a WHERE a.person_id = p.id AND a.product = 'vip') AS vip_status,
         (SELECT a.status FROM product_access a WHERE a.person_id = p.id AND a.product = 'videos') AS videos_status
       FROM people p ${w} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
      [...params, PER_PAGE, (page - 1) * PER_PAGE],
    ),
  ]);
  const cols = "minmax(0,1.6fr) minmax(0,1.2fr) minmax(0,0.8fr) 6.5rem 6.5rem 6rem";
  const exportQuery = new URLSearchParams(Object.entries({ q: sp.q, product: sp.product, broker: sp.broker, blocked: sp.blocked }).filter(([, v]) => v) as [string, string][]);

  return (
    <AdminPage
      title="People"
      sub="One record per person across the VIP bot, exclusive videos and the website."
      actions={
        can(admin, "people.export") && (
          <a href={`/api/spaceship/people/export?${exportQuery}`} className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
            <Download className="size-4" /> Export CSV
          </a>
        )
      }
    >
      <Flash ok={sp.ok} err={sp.err} />
      <form className="flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={sp.q} placeholder="Name, phone, email, @username, Telegram / Discord ID, broker account…" className={`${inputCls} pl-10`} />
        </div>
        <Select name="product" defaultValue={sp.product ?? ""} className={`${inlineCls} w-auto`}>
          <option value="">All products</option>
          <option value="vip">5X Traders</option>
          <option value="videos">Exclusive videos</option>
        </Select>
        <Select name="broker" defaultValue={sp.broker ?? ""} className={`${inlineCls} w-auto`}>
          <option value="">All brokers</option>
          {Object.entries(BROKERS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select name="blocked" defaultValue={sp.blocked ?? ""} className={`${inlineCls} w-auto`}>
          <option value="">Anyone</option>
          <option value="1">Blocked only</option>
        </Select>
        <button className="h-8 rounded-md bg-[#f97316] px-3 text-[13px] font-medium text-white hover:bg-[#ea580c]">Filter</button>
      </form>
      <Panel>
        <div className="-m-3.5">
          <List head={["Person", "Contact", "Brokers", "VIP", "Videos", "Seen"]} cols={cols} empty={list.length === 0 && "No one matches."}>
            {list.map((p) => (
              <Row key={p.id} cols={cols}>
                <Link href={`/spaceship/people/${p.id}`} className="min-w-0">
                  <span className="block truncate font-semibold hover:underline">{personLabel(p)}</span>
                  <span className="block truncate text-xs text-muted">
                    #{p.id}
                    {p.telegram_username ? ` · @${p.telegram_username}` : p.telegram_id ? ` · tg ${p.telegram_id}` : ""}
                    {p.is_blocked ? " · " : ""}
                    {p.is_blocked ? <span className="font-semibold text-loss">blocked</span> : null}
                  </span>
                </Link>
                <span className="min-w-0 truncate text-sm text-body">{[p.phone || p.contact_phone, p.email].filter(Boolean).join(" · ") || "–"}</span>
                <span className="truncate text-sm">{p.brokers ? p.brokers.split(",").map((b) => BROKERS[b as keyof typeof BROKERS] ?? b).join(", ") : "–"}</span>
                <span>{p.vip_status ? <StatusPill status={p.vip_status} /> : <span className="text-muted">–</span>}</span>
                <span>{p.videos_status ? <StatusPill status={p.videos_status} /> : <span className="text-muted">–</span>}</span>
                <span className="text-xs text-muted">{ago(p.last_seen_at ?? p.created_at)}</span>
              </Row>
            ))}
          </List>
          <Pager page={page} pages={Math.ceil(total / PER_PAGE)} base="/spaceship/people" query={{ q: sp.q, product: sp.product, broker: sp.broker, blocked: sp.blocked }} />
        </div>
      </Panel>
      <p className="text-xs text-muted">{total.toLocaleString("en-US")} people</p>
    </AdminPage>
  );
}
