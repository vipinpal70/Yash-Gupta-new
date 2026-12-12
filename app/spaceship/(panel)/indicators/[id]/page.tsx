import { ArrowLeft, Ban, Check, CheckCircle2, CircleX, TriangleAlert, UserRound, X } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPage, Flash, Panel, Pill, StatusPill, ViewOnly, type Search } from "@/components/spaceship/kit";
import ConfirmButton from "@/components/spaceship/videos/ConfirmButton";
import { requireAdminPage } from "@/lib/auth/admin";
import { one } from "@/lib/db";
import { ago, niceDateTime } from "@/lib/format";
import { getIndicatorRequest, INDICATOR_STATUS } from "@/lib/indicators";
import { memberOverview } from "@/lib/member/overview";
import { can } from "@/lib/permissions";
import { BROKERS, getPerson, personLabel, type Access } from "@/lib/people";
import { getSettings } from "@/lib/settings";
import { indicatorAction } from "../actions";

export const dynamic = "force-dynamic";

const STATUS_TONE = { pending: "warn", granted: "good", rejected: "muted", removed: "muted" } as const;

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-ink">{children ?? "–"}</dd>
    </div>
  );
}

export default async function IndicatorRequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [admin, { id }, sp] = await Promise.all([requireAdminPage(), params, searchParams]);
  if (!/^\d+$/.test(id)) notFound();
  const [r, p] = await Promise.all([getIndicatorRequest(id), getPerson(id)]);
  if (!r || !p) notFound();
  const [s, vipAccess] = await Promise.all([getSettings(), one<Access>("SELECT * FROM product_access WHERE person_id = ? AND product = 'vip'", [id])]);
  const { products, accounts } = await memberOverview(p, s);
  const vip = products.vip;
  const edit = can(admin, "indicators.manage");

  const vipGone = !!p.is_blocked || vipAccess?.status === "revoked" || vipAccess?.status === "banned";
  const needsRemoval = r.status === "granted" && vipGone;
  const k = `${r.status}-${r.requested_at}`;
  const f = (action: string) => ({ id, action });

  return (
    <AdminPage
      title={personLabel(p)}
      sub={`MTF indicators · TradingView @${r.tradingview_username}`}
      actions={
        <div className="flex flex-wrap gap-2">
          <Link href="/spaceship/indicators" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
            <ArrowLeft className="size-4" aria-hidden /> Requests
          </Link>
          <Link href={`/spaceship/people/${id}`} className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
            <UserRound className="size-4" aria-hidden /> Open in People
          </Link>
        </div>
      }
    >
      <Flash ok={sp.ok} err={sp.err} />

      {needsRemoval && (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-[13px] text-red-200">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-red-300" aria-hidden />
          <div>
            <div className="font-semibold text-red-100">5X Traders revoked: remove indicator access</div>
            <div className="mt-0.5">
              {p.is_blocked
                ? `This person is blocked everywhere${p.blocked_reason ? ` (${p.blocked_reason})` : ""}.`
                : `5X Traders access was ${vipAccess?.status === "banned" ? "banned" : "revoked"}${vipAccess?.revoked_at ? ` ${ago(vipAccess.revoked_at)}` : ""}${vipAccess?.revoked_by ? ` by ${vipAccess.revoked_by}` : ""}${vipAccess?.revoked_reason ? `: ${vipAccess.revoked_reason}` : ""}.`}{" "}
              Remove @{r.tradingview_username} from the indicators on TradingView, then mark the access removed here.
            </div>
          </div>
        </div>
      )}

      <Panel title="Actions" sub={edit ? "Access is given on TradingView by hand. These buttons record what you did; each asks for confirmation and is logged." : undefined}>
        {edit ? (
          <div className="flex flex-wrap gap-2">
            {r.status !== "granted" && (
              <ConfirmButton
                key={`grant-${k}`}
                action={indicatorAction}
                fields={f("grant")}
                variant="dark"
                tone="primary"
                title="Mark access as granted?"
                message={
                  <>
                    Add <b>@{r.tradingview_username}</b> to the invite-only indicators on TradingView first.
                    {!vip.eligible && " Note: this person isn’t eligible for 5X Traders right now."}
                  </>
                }
                confirmLabel="Mark granted"
              >
                <Check className="size-4" aria-hidden /> Mark granted
              </ConfirmButton>
            )}
            {r.status === "pending" && (
              <ConfirmButton key={`reject-${k}`} action={indicatorAction} fields={f("reject")} tone="danger" title="Reject this request?" message="The member sees the reason on My account and can request again." reason="Reason (shown to the member, optional)" confirmLabel="Reject">
                <X className="size-4" aria-hidden /> Reject
              </ConfirmButton>
            )}
            {r.status === "granted" && (
              <ConfirmButton
                key={`remove-${k}`}
                action={indicatorAction}
                fields={f("remove")}
                variant={needsRemoval ? "dark" : "outline"}
                tone="danger"
                title="Mark indicator access removed?"
                message={
                  <>
                    Remove <b>@{r.tradingview_username}</b> from the indicators on TradingView first. The member sees that their access was removed.
                  </>
                }
                reason="Reason (shown to the member, optional)"
                confirmLabel="Mark removed"
              >
                <Ban className="size-4" aria-hidden /> Mark access removed
              </ConfirmButton>
            )}
          </div>
        ) : (
          <ViewOnly />
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Contact">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3.5 text-[13px]">
            <Item label="Name">{p.full_name || r.name}</Item>
            <Item label="Phone number">{p.contact_phone || r.phone}</Item>
            <Item label="Email">{p.email || r.email}</Item>
            <Item label="Telegram">{p.telegram_username ? `@${p.telegram_username}` : p.telegram_id}</Item>
            <Item label="Discord">{p.discord_username}</Item>
            <Item label="Member since">{niceDateTime(p.created_at)}</Item>
          </dl>
        </Panel>

        <Panel title="Request" right={<Pill text={INDICATOR_STATUS[r.status]} tone={needsRemoval ? "bad" : STATUS_TONE[r.status]} />}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3.5 text-[13px]">
            <Item label="TradingView">@{r.tradingview_username}</Item>
            <Item label="Requested">{niceDateTime(r.requested_at)}</Item>
            {r.decided_at && <Item label={r.status === "rejected" ? "Rejected" : "Granted"}>{`${niceDateTime(r.decided_at)}${r.decided_by ? ` · ${r.decided_by}` : ""}`}</Item>}
            {r.reject_reason && <Item label="Reject reason">{r.reject_reason}</Item>}
            {r.removed_at && <Item label="Removed">{`${niceDateTime(r.removed_at)}${r.removed_by ? ` · ${r.removed_by}` : ""}`}</Item>}
            {r.removed_reason && <Item label="Remove reason">{r.removed_reason}</Item>}
          </dl>
        </Panel>
      </div>

      <Panel
        title="Eligibility"
        sub="Indicator access follows the 5X Traders community’s eligibility"
        right={vipGone ? <StatusPill status={p.is_blocked ? "blocked" : vipAccess?.status} /> : <StatusPill status={vip.eligible ? "eligible" : "ineligible"} />}
      >
        <div className="grid gap-3 text-[13px]">
          <p className="text-body">
            {vip.eligible
              ? `Eligible${vip.grantedBy ? ` with ${BROKERS[vip.grantedBy.broker]} ${vip.grantedBy.ref}` : ""}.`
              : vipGone
                ? `5X Traders access ${p.is_blocked ? "is blocked" : `was ${vipAccess?.status}`}${vipAccess?.revoked_reason ? `: ${vipAccess.revoked_reason}` : ""}.`
                : vip.reason || vip.hint?.text || "Not eligible yet."}
          </p>
          {vip.results.length > 0 && (
            <ul className="grid gap-1.5 rounded-md border border-line p-3">
              {vip.results.map((x) => (
                <li key={x.key} className="flex items-start gap-2">
                  {x.passed ? <CheckCircle2 className="mt-px size-4 shrink-0 text-emerald-400" aria-hidden /> : <CircleX className="mt-px size-4 shrink-0 text-red-400" aria-hidden />}
                  <span className="min-w-0 flex-1 text-body">{x.label}</span>
                  <span className={x.passed ? "text-muted" : "text-red-300"}>{x.actual}</span>
                </li>
              ))}
            </ul>
          )}
          {accounts.length > 0 && (
            <ul className="divide-y divide-line rounded-md border border-line">
              {accounts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{a.brokerName}</span> <span className="text-muted">· {a.ref}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-[12px] text-muted">
                    {a.products.vip.checkedAt ? `checked ${ago(a.products.vip.checkedAt)}` : "not checked"}
                    <StatusPill status={a.products.vip.passed == null ? undefined : a.products.vip.passed ? "passed" : "failed"} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>
    </AdminPage>
  );
}
