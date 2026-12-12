import { Check, ExternalLink, X } from "lucide-react";
import Link from "next/link";
import CashbackDialogs, { CB_EVENTS } from "@/components/spaceship/cashback/CashbackDialogs";
import CopyButton from "@/components/spaceship/CopyButton";
import HintTip from "@/components/spaceship/HintTip";
import { AdminPage, Flash, inlineCls, List, Pager, Panel, Pill, Row, type PillTone, type Search } from "@/components/spaceship/kit";
import RowMenu, { MenuEvent, menuItemCls } from "@/components/spaceship/RowMenu";
import { requireAdminPage } from "@/lib/auth/admin";
import { inr, maskAddress, METHODS, PAYOUT_STATUS, usd, type Method } from "@/lib/cashback/format";
import { rows, scalar } from "@/lib/db";
import { niceDateTime } from "@/lib/format";
import { personLabel } from "@/lib/people";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
const PER_PAGE = 50;

type W = {
  id: string;
  person_id: string;
  amount: number;
  inr_amount: number | null;
  method: Method;
  address: string;
  phone: string | null;
  status: string;
  reject_message: string | null;
  refund_status: number;
  tx_ref: string | null;
  processed_by: string | null;
  processed_at: string | null;
  created_at: string;
  full_name: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  email: string | null;
  balance: number | null;
};

const STATUSES = ["pending", "success", "reject", "cancelled", "all"] as const;
const TONE: Record<string, PillTone> = { pending: "warn", success: "good", reject: "bad", cancelled: "muted" };

export default async function PayoutsPage({ searchParams }: { searchParams: Promise<Awaited<Search> & { status?: string; page?: string }> }) {
  const [admin, sp] = await Promise.all([requireAdminPage(), searchParams]);
  const status = STATUSES.find((s) => s === sp.status) ?? "pending";
  const q = (sp.q ?? "").trim();
  const page = Math.max(1, Number(sp.page) || 1);

  const where: string[] = [];
  const params: unknown[] = [];
  if (status !== "all") (where.push("w.status = ?"), params.push(status));
  if (q) {
    where.push("(p.full_name LIKE ? OR p.email LIKE ? OR w.address = ? OR w.phone LIKE ? OR CAST(w.person_id AS CHAR) = ? OR EXISTS (SELECT 1 FROM cashback_participants cp WHERE cp.person_id = w.person_id AND cp.email LIKE ?))");
    params.push(`%${q}%`, `%${q}%`, q, `%${q}%`, q, `%${q}%`);
  }
  const wh = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const [total, list, counts] = await Promise.all([
    scalar(`SELECT COUNT(*) FROM cashback_withdrawals w JOIN people p ON p.id = w.person_id ${wh}`, params),
    rows<W>(
      `SELECT w.*, p.full_name, p.telegram_username, p.telegram_first_name,
              COALESCE(p.email, (SELECT cp.email FROM cashback_participants cp WHERE cp.person_id = w.person_id ORDER BY cp.id LIMIT 1)) AS email, cw.balance
       FROM cashback_withdrawals w JOIN people p ON p.id = w.person_id LEFT JOIN cashback_wallets cw ON cw.person_id = w.person_id
       ${wh} ORDER BY w.status = 'pending' DESC, w.id ${status === "pending" ? "ASC" : "DESC"} LIMIT ? OFFSET ?`,
      [...params, PER_PAGE, (page - 1) * PER_PAGE],
    ),
    rows<{ status: string; n: number; s: number }>("SELECT status, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM cashback_withdrawals GROUP BY status"),
  ]);
  const count = (s: string) => Number(counts.find((c) => c.status === s)?.n ?? 0);
  const pendingSum = Number(counts.find((c) => c.status === "pending")?.s ?? 0);
  const edit = can(admin, "cashback.payouts");
  const query = { status, q };
  const path = `/spaceship/cashback/payouts?${new URLSearchParams(Object.entries({ ...query, page: page > 1 ? String(page) : "" }).filter(([, v]) => v) as [string, string][])}`;
  const cols = "minmax(0,1.2fr) 7rem minmax(0,1.3fr) 8.5rem 7rem 2rem";

  const tab = (value: string, label: string) => (
    <Link
      key={value}
      href={`/spaceship/cashback/payouts?status=${value}`}
      className={`h-7 rounded-md px-2.5 text-[12.5px] leading-7 ${status === value ? "bg-[#1c1c1c] font-medium text-ink shadow-sm" : "text-muted hover:text-ink"}`}
    >
      {label}
      {value !== "all" && <span className="ml-1 tabular-nums opacity-60">{count(value)}</span>}
    </Link>
  );

  return (
    <AdminPage title="Payouts" sub="Payout requests. The amount leaves the member’s balance when they request it and comes back if you reject with refund.">
      <Flash ok={sp.ok} err={sp.err} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-lg border border-line bg-[#0a0a0a] p-0.5">
          {tab("pending", "Pending")}
          {tab("success", "Paid")}
          {tab("reject", "Rejected")}
          {tab("cancelled", "Cancelled")}
          {tab("all", "All")}
        </div>
        <form method="get" className="flex items-center gap-2">
          <input type="hidden" name="status" value={status} />
          <input name="q" defaultValue={q} placeholder="Name, email, phone or address" className={`${inlineCls} w-64`} />
        </form>
      </div>
      {status === "pending" && count("pending") > 0 && (
        <p className="text-[12.5px] text-muted">
          {count("pending")} waiting · <span className="text-ink">{usd(pendingSum)}</span> to send
        </p>
      )}

      <Panel>
        <div className="-m-3.5">
          <List head={["Person", "Amount", "Pay to", "Requested", "Status", ""]} cols={cols} empty={list.length === 0 && (status === "pending" ? "No payouts waiting." : "Nothing here.")}>
            {list.map((w) => {
              const name = personLabel({ id: w.person_id, full_name: w.full_name, telegram_username: w.telegram_username, telegram_first_name: w.telegram_first_name, email: w.email });
              const detail = { id: w.id, name, amount: Number(w.amount), method: METHODS[w.method]?.label ?? w.method, address: w.address };
              return (
                <Row key={w.id} cols={cols}>
                  <span className="min-w-0">
                    <Link href={`/spaceship/people/${w.person_id}`} className="block truncate font-medium hover:text-[#f97316]">
                      {name}
                    </Link>
                    <span className="block truncate text-[12px] text-muted">
                      {w.phone ?? w.email ?? ""} · balance {usd(w.balance ?? 0)}
                    </span>
                  </span>
                  <span className="tabular-nums">
                    <span className="block font-semibold">{usd(w.amount)}</span>
                    <span className="block text-[12px] text-muted">{inr(w.inr_amount ?? 0)}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] text-muted">{METHODS[w.method]?.label ?? w.method}</span>
                    <span className="flex items-center gap-1">
                      <span className="truncate font-mono text-[12.5px]" title={w.address}>
                        {maskAddress(w.address)}
                      </span>
                      <CopyButton value={w.address} />
                    </span>
                  </span>
                  <span className="text-[12px] text-muted">{niceDateTime(w.created_at)}</span>
                  <span className="flex min-w-0 items-center gap-1">
                    <Pill text={PAYOUT_STATUS[w.status] ?? w.status} tone={TONE[w.status] ?? "muted"} />
                    {w.status === "reject" && <HintTip text={`${w.reject_message || "No reason given"}${w.refund_status ? " · amount returned" : " · not refunded"}${w.processed_by ? ` · by ${w.processed_by}` : ""}`} />}
                    {w.status === "success" && <HintTip text={`Paid ${niceDateTime(w.processed_at)}${w.processed_by ? ` by ${w.processed_by}` : ""}${w.tx_ref ? ` · ${w.tx_ref}` : ""}`} />}
                  </span>
                  <span className="flex justify-end">
                    <RowMenu label={`Actions for payout ${w.id}`}>
                      <Link href={`/spaceship/people/${w.person_id}`} data-menu-close className={menuItemCls}>
                        <ExternalLink className="size-4 text-muted" aria-hidden /> Open person
                      </Link>
                      {edit && w.status === "pending" && (
                        <>
                          <div className="my-1 h-px bg-line" />
                          <MenuEvent event={CB_EVENTS.approve} detail={detail}>
                            <Check className="size-4 text-emerald-400" aria-hidden /> Mark as paid
                          </MenuEvent>
                          <MenuEvent event={CB_EVENTS.reject} detail={detail}>
                            <X className="size-4 text-red-400" aria-hidden /> Reject
                          </MenuEvent>
                        </>
                      )}
                    </RowMenu>
                  </span>
                </Row>
              );
            })}
          </List>
          <Pager page={page} pages={Math.ceil(total / PER_PAGE)} base="/spaceship/cashback/payouts" query={query} />
        </div>
      </Panel>
      {edit && <CashbackDialogs key={sp.ok ?? sp.err ?? ""} path={path} />}
    </AdminPage>
  );
}
