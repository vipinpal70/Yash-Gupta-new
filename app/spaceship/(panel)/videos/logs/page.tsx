import { Search } from "lucide-react";
import Link from "next/link";
import { AdminPage, Pager, Panel, StatusPill, Table } from "@/components/spaceship/kit";
import { cn } from "@/components/ui";
import { rows, scalar } from "@/lib/db";
import { niceDateTime } from "@/lib/format";
import Select from "@/components/spaceship/Select";

export const dynamic = "force-dynamic";

const TABS = { deliveries: "Deliveries", checks: "Eligibility checks", broadcasts: "Bulk sends" } as const;
type Tab = keyof typeof TABS;
const LIMIT = 50;

type DeliveryRow = {
  id: string;
  created_at: string;
  status: string;
  channel: string;
  broadcast_id: string | null;
  video_id: number | null;
  title: string | null;
  person_id: string;
  telegram_id: string;
  telegram_username: string | null;
  account_ref: string | null;
  broker: string | null;
  error: string | null;
};
type CheckRow = { id: string; created_at: string; broker: string; account_ref: string; result: string; lots: number | null; reason: string | null; ip: string | null; source: string; person_id: string | null };
type BroadcastRow = { id: string; mode: string | null; started_by: string | null; status: string; recipients: number; sent: number; failed: number; not_started: number; skipped: number; started_at: string; finished_at: string | null };

const who = (r: { broker: string | null; account_ref: string | null; person_id: string | null }) =>
  r.broker === "xm" ? `XM ${r.account_ref}` : r.broker === "coinswitch" ? `CoinSwitch ${r.account_ref}` : (r.account_ref ?? (r.person_id ? `Person #${r.person_id}` : "–"));

export default async function VideoLogsPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; page?: string; status?: string }> }) {
  const sp = await searchParams;
  const tab: Tab = sp.tab && sp.tab in TABS ? (sp.tab as Tab) : "deliveries";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const status = sp.status && /^[a-z_]+$/.test(sp.status) ? sp.status : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const offset = (page - 1) * LIMIT;
  const like = `%${q.replace(/^@/, "")}%`;

  let total = 0;
  let deliveries: DeliveryRow[] = [];
  let checks: CheckRow[] = [];
  let broadcasts: BroadcastRow[] = [];

  if (tab === "deliveries") {
    const where = ["d.video_id IS NOT NULL"];
    const params: unknown[] = [];
    if (q) {
      where.push("(b.account_ref LIKE ? OR p.telegram_username LIKE ? OR v.title LIKE ? OR CAST(d.telegram_id AS CHAR) = ? OR CAST(d.person_id AS CHAR) = ?)");
      params.push(like, like, like, q, q);
    }
    if (status === "sent" || status === "failed") {
      where.push("d.status = ?");
      params.push(status);
    }
    if (["website", "bot", "broadcast", "admin"].includes(status)) {
      where.push("d.channel = ?");
      params.push(status);
    }
    const from = `FROM video_deliveries d
      LEFT JOIN videos v ON v.id = d.video_id
      LEFT JOIN people p ON p.id = d.person_id
      LEFT JOIN product_access a ON a.person_id = d.person_id AND a.product = 'videos'
      LEFT JOIN broker_accounts b ON b.id = a.broker_account_id
      WHERE ${where.join(" AND ")}`;
    [total, deliveries] = await Promise.all([
      scalar(`SELECT COUNT(*) ${from}`, params),
      rows<DeliveryRow>(
        `SELECT d.id, d.created_at, d.status, d.channel, d.broadcast_id, d.video_id, v.title, d.person_id, d.telegram_id, p.telegram_username, b.account_ref, a.broker, d.error
         ${from} ORDER BY d.id DESC LIMIT ? OFFSET ?`,
        [...params, LIMIT, offset],
      ),
    ]);
  } else if (tab === "checks") {
    const where = ["product = 'videos'"];
    const params: unknown[] = [];
    if (q) {
      where.push("(account_ref LIKE ? OR ip = ? OR reason LIKE ?)");
      params.push(like, q, like);
    }
    if (["passed", "failed", "not_found", "taken", "error"].includes(status)) {
      where.push("result = ?");
      params.push(status);
    }
    const w = `WHERE ${where.join(" AND ")}`;
    [total, checks] = await Promise.all([
      scalar(`SELECT COUNT(*) FROM verification_checks ${w}`, params),
      rows<CheckRow>(`SELECT id, created_at, broker, account_ref, result, lots, reason, ip, source, person_id FROM verification_checks ${w} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, LIMIT, offset]),
    ]);
  } else {
    [total, broadcasts] = await Promise.all([
      scalar("SELECT COUNT(*) FROM broadcasts WHERE kind = 'videos'"),
      rows<BroadcastRow>("SELECT * FROM broadcasts WHERE kind = 'videos' ORDER BY id DESC LIMIT ? OFFSET ?", [LIMIT, offset]),
    ]);
  }
  const pages = Math.max(1, Math.ceil(total / LIMIT));
  const statusOptions: Record<Tab, [string, string][]> = {
    deliveries: [["", "All"], ["sent", "Sent"], ["failed", "Failed"], ["website", "Website"], ["bot", "Bot"], ["broadcast", "Bulk send"], ["admin", "Admin"]],
    checks: [["", "All"], ["passed", "Passed"], ["failed", "Failed"], ["not_found", "Not found"], ["taken", "Taken"], ["error", "Error"]],
    broadcasts: [],
  };

  return (
    <AdminPage title="Deliveries & checks" sub="Every video sent (with Telegram’s error when it failed), every eligibility check from the page, and every bulk send. Times are UTC.">
      <div className="flex gap-1 self-start rounded-xl bg-white p-1 text-sm ring-1 ring-line">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link key={t} href={`/spaceship/videos/logs?tab=${t}`} className={cn("rounded-lg px-3.5 py-1.5 font-medium", tab === t ? "bg-ink text-white" : "text-muted hover:text-ink")}>
            {TABS[t]}
          </Link>
        ))}
      </div>

      <Panel
        title={`${total.toLocaleString("en-US")} ${tab === "deliveries" ? "messages" : tab === "checks" ? "checks" : "bulk sends"}`}
        right={
          tab !== "broadcasts" && (
            <form className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="tab" value={tab} />
              <Select name="status" defaultValue={status} className="h-9 rounded-xl border border-line bg-white px-2.5 text-sm outline-none focus:border-ink">
                {statusOptions[tab].map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <input
                  name="q"
                  defaultValue={q}
                  placeholder={tab === "deliveries" ? "Account, @username, video, Telegram ID" : "Account, IP, reason"}
                  className="h-9 w-64 max-w-full rounded-xl border border-line bg-white pl-9 pr-3 text-sm outline-none focus:border-ink"
                />
              </div>
              <button type="submit" className="h-9 rounded-xl bg-ink px-3 text-sm font-semibold text-white">
                Filter
              </button>
            </form>
          )
        }
        className="[&>div:last-child]:p-0"
      >
        <div className="p-3.5">
          {tab === "deliveries" && (
            <Table head={["When", "Member", "Video", "Channel", "Status", "Error"]} empty={deliveries.length === 0 && "Nothing here yet."}>
              {deliveries.map((d) => (
                <tr key={d.id}>
                  <td className="whitespace-nowrap text-muted">{niceDateTime(d.created_at)}</td>
                  <td className="max-w-[14rem]">
                    <Link href={`/spaceship/videos/members/${d.person_id}`} className="block truncate font-medium hover:underline">
                      {who(d)}
                    </Link>
                    <span className="block truncate text-xs text-muted">{d.telegram_username ? `@${d.telegram_username}` : d.telegram_id}</span>
                  </td>
                  <td className="max-w-[14rem] truncate">{d.title ?? `Deleted video #${d.video_id}`}</td>
                  <td className="capitalize">
                    {d.channel === "broadcast" ? "Bulk send" : d.channel}
                    {d.broadcast_id ? ` #${d.broadcast_id}` : ""}
                  </td>
                  <td>
                    <StatusPill status={d.status} />
                  </td>
                  <td className="max-w-[16rem] truncate text-xs text-loss" title={d.error ?? undefined}>
                    {d.error}
                  </td>
                </tr>
              ))}
            </Table>
          )}
          {tab === "checks" && (
            <Table head={["When", "Account", "Result", "Lots", "Reason", "From"]} empty={checks.length === 0 && "No checks yet."}>
              {checks.map((c) => (
                <tr key={c.id}>
                  <td className="whitespace-nowrap text-muted">{niceDateTime(c.created_at)}</td>
                  <td className="max-w-[16rem]">
                    {c.person_id ? (
                      <Link href={`/spaceship/videos/members/${c.person_id}`} className="block truncate font-medium hover:underline">
                        {who(c)}
                      </Link>
                    ) : (
                      <span className="block truncate">{who(c)}</span>
                    )}
                  </td>
                  <td>
                    <StatusPill status={c.result} />
                  </td>
                  <td className="tabular-nums">{c.lots ?? "–"}</td>
                  <td className="max-w-[18rem] truncate text-xs text-muted" title={c.reason ?? undefined}>
                    {c.reason}
                  </td>
                  <td className="whitespace-nowrap text-xs text-muted">
                    {c.source === "spaceship" ? "Admin" : "Website"}
                    {c.ip ? ` · ${c.ip}` : ""}
                  </td>
                </tr>
              ))}
            </Table>
          )}
          {tab === "broadcasts" && (
            <Table head={["Started", "By", "Mode", "Status", "Members", "Sent", "Failed", "Bot not started", "Skipped"]} empty={broadcasts.length === 0 && "No bulk sends yet. Start one from Members → Bulk send videos."}>
              {broadcasts.map((b) => (
                <tr key={b.id}>
                  <td className="whitespace-nowrap">
                    <Link href={`/spaceship/videos/logs?tab=deliveries&q=&status=broadcast`} className="font-medium">
                      #{b.id}
                    </Link>{" "}
                    <span className="text-muted">{niceDateTime(b.started_at)}</span>
                  </td>
                  <td>{b.started_by ?? "–"}</td>
                  <td>{b.mode === "all" ? "All videos" : "New only"}</td>
                  <td>
                    <StatusPill status={b.status === "done" ? "ok" : b.status === "running" ? "open" : b.status} />
                  </td>
                  <td className="tabular-nums">{b.recipients}</td>
                  <td className="tabular-nums text-gain">{b.sent}</td>
                  <td className="tabular-nums text-loss">{b.failed}</td>
                  <td className="tabular-nums text-warn">{b.not_started}</td>
                  <td className="tabular-nums text-muted">{b.skipped}</td>
                </tr>
              ))}
            </Table>
          )}
        </div>
        <Pager page={page} pages={pages} base="/spaceship/videos/logs" query={{ tab, q: q || undefined, status: status || undefined }} />
      </Panel>
    </AdminPage>
  );
}
