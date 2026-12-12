import { CirclePause, CirclePlay, ExternalLink, Percent, RefreshCw, Scale, UserMinus } from "lucide-react";
import Link from "next/link";
import CashbackDialogs, { CB_EVENTS } from "@/components/spaceship/cashback/CashbackDialogs";
import { AdminPage, Flash, inlineCls, List, Pager, Panel, Pill, Row, StatusPill, type Search } from "@/components/spaceship/kit";
import RowMenu, { ConfirmSubmit, MenuEvent, menuItemCls } from "@/components/spaceship/RowMenu";
import Segmented from "@/components/spaceship/Segmented";
import Select from "@/components/spaceship/Select";
import HintTip from "@/components/spaceship/HintTip";
import { requireAdminPage } from "@/lib/auth/admin";
import { getCashbackConfig, getRules, tierRate } from "@/lib/cashback/config";
import { lots, pct, usd } from "@/lib/cashback/format";
import { rows, scalar } from "@/lib/db";
import { ago } from "@/lib/format";
import { personLabel } from "@/lib/people";
import { can } from "@/lib/permissions";
import { setStatusAction, syncNowAction } from "../actions";

export const dynamic = "force-dynamic";
const PER_PAGE = 50;

type P = {
  id: string;
  person_id: string;
  email: string;
  client_id: string | null;
  name: string | null;
  status: string;
  eligible_lots: number;
  commission_total: number;
  cashback_total: number;
  rate_override: number | null;
  applied_rate: number | null;
  last_trade_check_at: string | null;
  force_check: number;
  last_error: string | null;
  created_at: string;
  full_name: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  pemail: string | null;
  balance: number | null;
  lifetime: number;
};

const SORTS = {
  joined: ["Newest", "cp.id DESC"],
  balance: ["Balance", "w.balance DESC, cp.id DESC"],
  cashback: ["Cashback", "cp.cashback_total DESC, cp.id DESC"],
  lots: ["Lots", "cp.eligible_lots DESC, cp.id DESC"],
  synced: ["Oldest sync", "cp.last_trade_check_at IS NOT NULL, cp.last_trade_check_at ASC"],
} as const;
type Sort = keyof typeof SORTS;

export default async function ParticipantsPage({ searchParams }: { searchParams: Promise<Awaited<Search> & { status?: string; sort?: string; page?: string }> }) {
  const [admin, sp] = await Promise.all([requireAdminPage(), searchParams]);
  const q = (sp.q ?? "").trim();
  const status = ["active", "paused", "left", "errors", "all"].includes(sp.status ?? "") ? sp.status! : "active";
  const sort: Sort = sp.sort && sp.sort in SORTS ? (sp.sort as Sort) : "joined";
  const page = Math.max(1, Number(sp.page) || 1);

  const where: string[] = [];
  const params: unknown[] = [];
  if (status === "errors") where.push("cp.status = 'active' AND cp.last_error IS NOT NULL");
  else if (status !== "all") (where.push("cp.status = ?"), params.push(status));
  if (q) {
    where.push("(cp.email LIKE ? OR cp.name LIKE ? OR p.full_name LIKE ? OR CAST(cp.client_id AS CHAR) = ? OR CAST(cp.person_id AS CHAR) = ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, q, q);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const [total, list, rules, cfg] = await Promise.all([
    scalar(`SELECT COUNT(*) FROM cashback_participants cp JOIN people p ON p.id = cp.person_id ${w}`, params),
    rows<P>(
      `SELECT cp.id, cp.person_id, cp.email, cp.client_id, cp.name, cp.status, cp.eligible_lots, cp.commission_total, cp.cashback_total, cp.rate_override, cp.applied_rate,
              cp.last_trade_check_at, cp.force_check, cp.last_error, cp.created_at,
              p.full_name, p.telegram_username, p.telegram_first_name, p.email AS pemail, w.balance,
              (SELECT COALESCE(SUM(t.amount), 0) FROM cashback_transactions t WHERE t.person_id = cp.person_id AND t.type IN ('add', 'audit')) AS lifetime
       FROM cashback_participants cp JOIN people p ON p.id = cp.person_id LEFT JOIN cashback_wallets w ON w.person_id = cp.person_id
       ${w} ORDER BY ${SORTS[sort][1]} LIMIT ? OFFSET ?`,
      [...params, PER_PAGE, (page - 1) * PER_PAGE],
    ),
    getRules(),
    getCashbackConfig(),
  ]);
  const edit = can(admin, "cashback.manage");
  const query = { q, status, sort: sort === "joined" ? "" : sort };
  const path = `/spaceship/cashback/participants?${new URLSearchParams(Object.entries({ ...query, page: page > 1 ? String(page) : "" }).filter(([, v]) => v) as [string, string][])}`;
  const cols = "minmax(0,1.4fr) 5rem 6.5rem 6.5rem 6.5rem 5.5rem 7.5rem 2rem";

  return (
    <AdminPage title="Participants" sub="Elefin accounts in cashback. One person can have several; the balance belongs to the person.">
      <Flash ok={sp.ok} err={sp.err} />
      <form method="get" className="flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={q} placeholder="Email, name, client or person ID" className={`${inlineCls} w-64`} />
        <Segmented
          name="status"
          aria-label="Status"
          defaultValue={status}
          submitOnChange
          options={[
            { value: "active", label: "Active" },
            { value: "paused", label: "Paused" },
            { value: "errors", label: "Sync errors" },
            { value: "left", label: "Removed" },
            { value: "all", label: "All" },
          ]}
        />
        <Select name="sort" label="Sort" defaultValue={sort} submitOnChange className={`${inlineCls} w-auto`}>
          {Object.entries(SORTS).map(([k, [label]]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
        <span className="ml-auto text-[12px] text-muted">{total.toLocaleString("en-US")} account{total === 1 ? "" : "s"}</span>
      </form>

      <Panel>
        <div className="-m-3.5">
          <List head={["Person · Elefin", "Lots", "Commission", "Cashback", "Balance", "Rate", "Last sync", ""]} cols={cols} empty={list.length === 0 && (q ? "No accounts match this search." : "No accounts here yet.")}>
            {list.map((p) => {
              const tier = tierRate(rules, Number(p.lifetime), cfg.defaultRate);
              const name = personLabel({ id: p.person_id, full_name: p.full_name || p.name, telegram_username: p.telegram_username, telegram_first_name: p.telegram_first_name, email: p.pemail });
              return (
                <Row key={p.id} cols={cols}>
                  <span className="min-w-0">
                    <Link href={`/spaceship/people/${p.person_id}`} className="block truncate font-medium hover:text-[#f97316]">
                      {name}
                    </Link>
                    <span className="block truncate text-[12px] text-muted">
                      {p.email}
                      {p.client_id ? ` · #${p.client_id}` : ""}
                    </span>
                  </span>
                  <span className="tabular-nums">{lots(p.eligible_lots)}</span>
                  <span className="tabular-nums text-muted">{usd(p.commission_total)}</span>
                  <span className="tabular-nums text-emerald-300">{usd(p.cashback_total)}</span>
                  <span className="tabular-nums">{usd(p.balance ?? 0)}</span>
                  <span className="flex items-center gap-1 tabular-nums">
                    {p.rate_override != null ? (
                      <>
                        <span className="text-[#f97316]">{pct(p.rate_override)}</span>
                        <HintTip text={`Custom rate. The rules would give ${pct(tier)}.`} />
                      </>
                    ) : (
                      pct(tier)
                    )}
                  </span>
                  <span className="min-w-0">
                    {p.status !== "active" ? (
                      <StatusPill status={p.status === "left" ? "revoked" : p.status} />
                    ) : p.last_error ? (
                      <span className="flex items-center gap-1">
                        <Pill text="Error" tone="bad" />
                        <HintTip text={p.last_error} />
                      </span>
                    ) : p.force_check ? (
                      <Pill text="Queued" tone="info" />
                    ) : (
                      <span className="text-muted">{p.last_trade_check_at ? ago(p.last_trade_check_at) : "not yet"}</span>
                    )}
                  </span>
                  <span className="flex justify-end">
                    <RowMenu label={`Actions for ${p.email}`}>
                      <Link href={`/spaceship/people/${p.person_id}`} data-menu-close className={menuItemCls}>
                        <ExternalLink className="size-4 text-muted" aria-hidden /> Open person
                      </Link>
                      {edit && (
                        <>
                          <div className="my-1 h-px bg-line" />
                          {p.status === "active" && (
                            <form action={syncNowAction}>
                              <input type="hidden" name="_path" value={path} />
                              <input type="hidden" name="id" value={p.id} />
                              <button type="submit" className={menuItemCls}>
                                <RefreshCw className="size-4 text-muted" aria-hidden /> Sync now
                              </button>
                            </form>
                          )}
                          <MenuEvent event={CB_EVENTS.rate} detail={{ id: p.id, email: p.email, rate: p.rate_override, tierRate: tier }}>
                            <Percent className="size-4 text-muted" aria-hidden /> Custom rate
                          </MenuEvent>
                          <MenuEvent event={CB_EVENTS.adjust} detail={{ personId: p.person_id, name, balance: Number(p.balance ?? 0) }}>
                            <Scale className="size-4 text-muted" aria-hidden /> Correct balance
                          </MenuEvent>
                          <div className="my-1 h-px bg-line" />
                          {p.status !== "active" ? (
                            <form action={setStatusAction}>
                              <input type="hidden" name="_path" value={path} />
                              <input type="hidden" name="id" value={p.id} />
                              <input type="hidden" name="status" value="active" />
                              <button type="submit" className={menuItemCls}>
                                <CirclePlay className="size-4 text-muted" aria-hidden /> {p.status === "left" ? "Add back" : "Resume"}
                              </button>
                            </form>
                          ) : (
                            <form action={setStatusAction}>
                              <input type="hidden" name="_path" value={path} />
                              <input type="hidden" name="id" value={p.id} />
                              <input type="hidden" name="status" value="paused" />
                              <button type="submit" className={menuItemCls}>
                                <CirclePause className="size-4 text-muted" aria-hidden /> Pause
                              </button>
                            </form>
                          )}
                          {p.status !== "left" && (
                            <form action={setStatusAction}>
                              <input type="hidden" name="_path" value={path} />
                              <input type="hidden" name="id" value={p.id} />
                              <input type="hidden" name="status" value="left" />
                              <ConfirmSubmit confirm="Click again to remove">
                                <UserMinus className="size-4" aria-hidden /> Remove from cashback
                              </ConfirmSubmit>
                            </form>
                          )}
                        </>
                      )}
                    </RowMenu>
                  </span>
                </Row>
              );
            })}
          </List>
          <Pager page={page} pages={Math.ceil(total / PER_PAGE)} base="/spaceship/cashback/participants" query={query} />
        </div>
      </Panel>
      {edit && <CashbackDialogs key={sp.ok ?? sp.err ?? ""} path={path} />}
    </AdminPage>
  );
}
