import { ArrowRight, Clock3, HandCoins, PiggyBank, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { TrendArea, type Point } from "@/components/spaceship/Charts";
import WorkerStatus from "@/components/spaceship/cashback/WorkerStatus";
import { AdminPage, Flash, List, Panel, Row, StatTile, type Search } from "@/components/spaceship/kit";
import { requireAdminPage } from "@/lib/auth/admin";
import { getCashbackConfig } from "@/lib/cashback/config";
import { lots, pct, TX_LABEL, usd } from "@/lib/cashback/format";
import { getWorkerBeat } from "@/lib/cashback/heartbeat";
import { one, rows } from "@/lib/db";
import { ago } from "@/lib/format";
import { personLabel } from "@/lib/people";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const DAYS = 30;
const n = (v: unknown) => Number(v ?? 0) || 0;

type Day = { d: string; k: string; v: number };
type Tx = { id: string; person_id: string; type: string; amount: number; lots: number | null; rate: number | null; note: string | null; email: string | null; created_by: string | null; created_at: string; full_name: string | null; telegram_username: string | null; telegram_first_name: string | null; pemail: string | null };

function series(list: Day[], keys: string[]): Point[] {
  const fmtDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const out: Point[] = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const date = new Date(Date.now() - i * 86_400_000);
    const iso = date.toISOString().slice(0, 10);
    const p: Point = { label: fmtDay.format(date) };
    for (const k of keys) p[k] = Math.round(list.filter((r) => r.d === iso && r.k === k).reduce((s, r) => s + n(r.v), 0) * 100) / 100;
    out.push(p);
  }
  return out;
}

export default async function CashbackOverview({ searchParams }: { searchParams: Search }) {
  const [admin, sp] = await Promise.all([requireAdminPage(), searchParams]);
  const since = `UTC_DATE() - INTERVAL ${DAYS - 1} DAY`;
  const [totals, days, recent, beat, cfg] = await Promise.all([
    one<Record<string, unknown>>(`
      SELECT
        (SELECT COUNT(*) FROM cashback_participants WHERE status = 'active') AS active,
        (SELECT COUNT(*) FROM cashback_participants WHERE status = 'paused') AS paused,
        (SELECT COUNT(*) FROM cashback_participants WHERE created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS new7,
        (SELECT COUNT(*) FROM cashback_participants WHERE last_error IS NOT NULL AND status = 'active') AS errors,
        (SELECT COALESCE(SUM(balance), 0) FROM cashback_wallets) AS owed,
        (SELECT COALESCE(SUM(earned_total), 0) FROM cashback_wallets) AS earned,
        (SELECT COALESCE(SUM(withdrawn_total), 0) FROM cashback_wallets) AS paid,
        (SELECT COALESCE(SUM(amount), 0) FROM cashback_transactions WHERE type = 'add' AND created_at > UTC_TIMESTAMP() - INTERVAL ${DAYS} DAY) AS earned30,
        (SELECT COALESCE(SUM(lots), 0) FROM cashback_transactions WHERE type = 'add' AND created_at > UTC_TIMESTAMP() - INTERVAL ${DAYS} DAY) AS lots30,
        (SELECT COUNT(*) FROM cashback_withdrawals WHERE status = 'pending') AS pending,
        (SELECT COALESCE(SUM(amount), 0) FROM cashback_withdrawals WHERE status = 'pending') AS pending_amount`),
    rows<Day>(`
      SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, 'credited' AS k, SUM(amount) AS v FROM cashback_transactions WHERE type = 'add' AND created_at >= ${since} GROUP BY d
      UNION ALL
      SELECT DATE_FORMAT(processed_at, '%Y-%m-%d') AS d, 'paid' AS k, SUM(amount) AS v FROM cashback_withdrawals WHERE status = 'success' AND processed_at >= ${since} GROUP BY d`),
    rows<Tx>(`
      SELECT t.id, t.person_id, t.type, t.amount, t.lots, t.rate, t.note, cp.email, t.created_by, t.created_at,
             p.full_name, p.telegram_username, p.telegram_first_name, p.email AS pemail
      FROM cashback_transactions t
      LEFT JOIN cashback_participants cp ON cp.id = t.participant_id
      LEFT JOIN people p ON p.id = t.person_id
      ORDER BY t.id DESC LIMIT 12`),
    getWorkerBeat(),
    getCashbackConfig(),
  ]);
  const t = totals ?? {};
  const data = series(days, ["credited", "paid"]);
  const cols = "minmax(0,1.3fr) 9rem minmax(0,1fr) 6.5rem 6rem";

  return (
    <AdminPage title="Cashback" sub="Elefin fee cashback: participants, wallets, payouts and the worker that credits them.">
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Participants" value={n(t.active).toLocaleString("en-US")} hint={`${n(t.new7)} new this week${n(t.paused) ? ` · ${n(t.paused)} paused` : ""}`} icon={Users} href="/spaceship/cashback/participants" />
        <StatTile label={`Credited · ${DAYS}d`} value={usd(n(t.earned30))} hint={`${lots(n(t.lots30))} lots`} icon={HandCoins} tone="good" />
        <StatTile label="Owed to members" value={usd(n(t.owed))} hint="Available balances" icon={Wallet} tone="warn" />
        <StatTile label="Paid out" value={usd(n(t.paid))} hint={`${usd(n(t.earned))} earned in total`} icon={PiggyBank} tone="teal" />
        <StatTile
          label="Pending payouts"
          value={n(t.pending).toLocaleString("en-US")}
          hint={n(t.pending) ? usd(n(t.pending_amount)) : "Nothing to review"}
          icon={Clock3}
          tone={n(t.pending) ? "accent" : "default"}
          href="/spaceship/cashback/payouts"
        />
      </div>

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel title={`Credited and paid · last ${DAYS} days`}>
          <div className="h-60">
            <TrendArea
              money
              data={data}
              series={[
                { key: "credited", name: "Credited", color: "#22c55e" },
                { key: "paid", name: "Paid out", color: "#f97316" },
              ]}
            />
          </div>
        </Panel>
        <div className="grid gap-3">
          <WorkerStatus beat={beat} editable={can(admin, "cashback.manage")} path="/spaceship/cashback" />
          <Panel title="Rates" right={<Link href="/spaceship/cashback/rules" className="inline-flex items-center gap-1 text-[12px] font-medium text-[#f97316]">Rules <ArrowRight className="size-3.5" /></Link>}>
            <div className="grid gap-1.5 text-[13px]">
              <div className="flex justify-between"><span className="text-muted">Default rate</span><span className="tabular-nums">{pct(cfg.defaultRate)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Minimum payout</span><span className="tabular-nums">{usd(cfg.minWithdrawal)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Checked every</span><span className="tabular-nums">{cfg.intervalHours} h</span></div>
              {n(t.errors) > 0 && (
                <Link href="/spaceship/cashback/participants?status=errors" className="flex justify-between text-amber-300 hover:underline">
                  <span>Accounts with sync errors</span>
                  <span className="tabular-nums">{n(t.errors)}</span>
                </Link>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <Panel title="Latest ledger entries">
        <div className="-m-3.5">
          <List head={["Person", "Type", "Detail", "Amount", "When"]} cols={cols} empty={recent.length === 0 && "No cashback yet. Credits appear here once the worker runs for joined members."}>
            {recent.map((x) => (
              <Row key={x.id} cols={cols}>
                <Link href={`/spaceship/people/${x.person_id}`} className="truncate font-medium hover:text-[#f97316]">
                  {personLabel({ id: x.person_id, full_name: x.full_name, telegram_username: x.telegram_username, telegram_first_name: x.telegram_first_name, email: x.pemail })}
                </Link>
                <span className="text-muted">{TX_LABEL[x.type] ?? x.type}</span>
                <span className="truncate text-muted">{x.type === "add" ? `${lots(x.lots)} lots at ${pct(x.rate)} · ${x.email ?? ""}` : (x.note ?? (x.created_by && x.created_by !== "member" ? `by ${x.created_by}` : ""))}</span>
                <span className={`tabular-nums ${Number(x.amount) >= 0 ? "text-emerald-300" : "text-ink"}`}>{usd(x.amount)}</span>
                <span className="text-muted">{ago(x.created_at)}</span>
              </Row>
            ))}
          </List>
        </div>
      </Panel>
    </AdminPage>
  );
}
