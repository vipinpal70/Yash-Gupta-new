import { ArrowLeft, Ban, RefreshCw, RotateCcw, Send, ShieldCheck, Unlink, UserRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import ConfirmButton from "@/components/spaceship/videos/ConfirmButton";
import { AdminPage, Flash, Panel, StatusPill, Table, ViewOnly } from "@/components/spaceship/kit";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { niceDateTime, usd } from "@/lib/format";
import { can } from "@/lib/permissions";
import { getMember, brokerName, displayName, memberLabel, pendingVideoIds, telegramName } from "@/lib/videos/members";
import { accountsOf } from "@/lib/videos/verify";
import { memberAction } from "../../actions";

export const dynamic = "force-dynamic";

type Delivery = { id: string; created_at: string; status: string; channel: string; title: string | null; video_id: number | null; error: string | null; broadcast_id: string | null };
type Check = { id: string; created_at: string; broker: string; account_ref: string; result: string; lots: number | null; reason: string | null; source: string; ip: string | null };

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-sm">{children ?? "–"}</dd>
    </div>
  );
}

export default async function VideoMemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const [{ id }, { ok, err }, admin] = await Promise.all([params, searchParams, requireAdminPage()]);
  if (!/^\d+$/.test(id)) notFound();
  const m = await getMember(id);
  if (!m) notFound();
  const [deliveries, checks, accounts, otherProducts] = await Promise.all([
    rows<Delivery>(
      `SELECT d.id, d.created_at, d.status, d.channel, d.video_id, d.error, d.broadcast_id, v.title FROM video_deliveries d LEFT JOIN videos v ON v.id = d.video_id
       WHERE d.person_id = ? ORDER BY d.id DESC LIMIT 100`,
      [id],
    ),
    rows<Check>("SELECT id, created_at, broker, account_ref, result, lots, reason, source, ip FROM verification_checks WHERE product = 'videos' AND person_id = ? ORDER BY id DESC LIMIT 30", [id]),
    accountsOf(id),
    rows<{ product: string; status: string }>("SELECT product, status FROM product_access WHERE person_id = ? AND product <> 'videos'", [id]),
  ]);
  const edit = can(admin, "videos.members");
  const blocked = m.status === "banned";
  const pending = pendingVideoIds(m);
  const label = memberLabel(m);
  const path = `/spaceship/videos/members/${id}`;
  const k = ok ?? err ?? "none";
  const f = (action: string) => ({ id, action, _back: path });

  return (
    <AdminPage
      title={label}
      sub={`${brokerName(m.broker)} member${displayName(m) ? ` · ${displayName(m)}` : ""}`}
      actions={
        <div className="flex flex-wrap gap-2">
          <Link href="/spaceship/videos/members" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
            <ArrowLeft className="size-4" aria-hidden /> Members
          </Link>
          <Link href={`/spaceship/people/${id}`} className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
            <UserRound className="size-4" aria-hidden /> Open in People
          </Link>
        </div>
      }
    >
      <Flash ok={ok} err={err} />
      {!!m.person_blocked && (
        <div className="rounded-2xl bg-loss-soft px-4 py-3 text-sm text-loss">
          This person is blocked everywhere{m.blocked_reason ? `: ${m.blocked_reason}` : ""}. Unblock them in People to restore access.
        </div>
      )}

      <Panel title="Actions" sub={edit ? "Every action asks for confirmation and is recorded in the Activity log." : undefined}>
        {edit ? (
          <div className="flex flex-wrap gap-2">
            <ConfirmButton
              key={`send-${k}`}
              action={memberAction}
              fields={f("deliver")}
              variant="dark"
              tone="primary"
              title="Send videos now?"
              message="Every active video is sent to this member’s Telegram now, ignoring the re-delivery and cooldown rules."
              confirmLabel="Send videos"
            >
              <Send className="size-4" aria-hidden /> Send videos now
            </ConfirmButton>
            {m.broker !== "coinswitch" && (
              <ConfirmButton
                key={`refresh-${k}`}
                action={memberAction}
                fields={f("refresh")}
                title={`Refresh from ${brokerName(m.broker)}?`}
                message="Checks the account with the broker again and updates their eligibility with the current rules."
                confirmLabel="Refresh"
              >
                <RefreshCw className="size-4" aria-hidden /> Refresh from {brokerName(m.broker)}
              </ConfirmButton>
            )}
            <ConfirmButton
              key={`reset-${k}`}
              action={memberAction}
              fields={f("reset")}
              title="Reset delivery?"
              message="Earlier deliveries stay in the history but stop counting for the re-delivery rules, so the member can request every video again right away."
              confirmLabel="Reset delivery"
            >
              <RotateCcw className="size-4" aria-hidden /> Reset delivery
            </ConfirmButton>
            {m.telegram_id && (
              <ConfirmButton
                key={`unlink-${k}`}
                action={memberAction}
                fields={f("unlink")}
                tone="danger"
                title="Unlink Telegram?"
                message={
                  otherProducts.length || m.discord_user_id
                    ? "This person also uses the VIP bot, so their Telegram account is shared. Unlinking will be refused here; use People instead."
                    : "The member can connect a different Telegram account on the website. Videos waiting for a bot start are cleared."
                }
                confirmLabel="Unlink"
              >
                <Unlink className="size-4" aria-hidden /> Unlink Telegram
              </ConfirmButton>
            )}
            {blocked ? (
              <ConfirmButton key={`unblock-${k}`} action={memberAction} fields={f("unblock")} tone="primary" title="Unblock this member?" message="They’ll be able to verify and request videos again." confirmLabel="Unblock">
                <ShieldCheck className="size-4" aria-hidden /> Unblock
              </ConfirmButton>
            ) : (
              <ConfirmButton
                key={`block-${k}`}
                action={memberAction}
                fields={f("block")}
                variant="dangerOutline"
                tone="danger"
                title="Block this member?"
                message="They won’t be able to verify or receive videos (website, bot or bulk send) until you unblock them. This only affects exclusive videos."
                confirmLabel="Block"
                reason="Reason (optional)"
              >
                <Ban className="size-4" aria-hidden /> Block
              </ConfirmButton>
            )}
          </div>
        ) : (
          <ViewOnly>View only: you can’t change video members</ViewOnly>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Access">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Item label="Status">{blocked ? <StatusPill status="banned" /> : <StatusPill status={m.eligible && m.status === "active" ? "active" : m.status} />}</Item>
            <Item label="Eligible">{m.eligible ? "Yes" : "No"}</Item>
            <Item label="Verified">{niceDateTime(m.verified_at)}</Item>
            <Item label="Joined">{niceDateTime(m.access_created_at)}</Item>
            <Item label="Deliveries">{m.deliveries_count}× · last {niceDateTime(m.last_delivered_at)}</Item>
            <Item label="Delivery reset">{niceDateTime(m.delivery_reset_at)}</Item>
            <Item label="Waiting for bot start">{pending.length ? `${pending.length} video(s)` : "–"}</Item>
            {blocked && <Item label="Blocked by">{`${m.revoked_by ?? "–"}${m.revoked_reason ? ` · ${m.revoked_reason}` : ""}`}</Item>}
          </dl>
        </Panel>
        <Panel title="Telegram">
          {m.telegram_id ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
              <Item label="Name">{telegramName(m)}</Item>
              <Item label="Username">{m.telegram_username ? `@${m.telegram_username}` : "–"}</Item>
              <Item label="Telegram ID">
                <span className="font-mono">{m.telegram_id}</span>
              </Item>
              <Item label="Linked">{niceDateTime(m.telegram_linked_at)}</Item>
              <Item label="Other products">{otherProducts.length ? otherProducts.map((p) => `${p.product} (${p.status})`).join(", ") : "–"}</Item>
              <Item label="Email">{m.person_email ? `${m.person_email}${m.email_verified_at ? " · confirmed" : ""}` : "–"}</Item>
            </dl>
          ) : (
            <p className="text-sm text-muted">No Telegram account linked yet. The member connects it with Telegram Login on the website.</p>
          )}
        </Panel>
      </div>

      <Panel title={`${brokerName(m.broker)} account`} sub={m.last_checked_at ? `Last checked ${niceDateTime(m.last_checked_at)}` : undefined}>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <Item label="Account">{m.account_ref}</Item>
          <Item label="Client ID">{m.external_client_id}</Item>
          <Item label="Name">{m.account_name}</Item>
          <Item label="Country">{m.country}</Item>
          <Item label="Affiliated">{m.affiliated == null ? "–" : m.affiliated ? "Yes" : "No"}</Item>
          <Item label="Broker status">{m.account_status}</Item>
          <Item label="Lots">{m.lots == null ? "–" : Number(m.lots).toLocaleString("en-US", { maximumFractionDigits: 2 })}</Item>
          <Item label="Net deposit">{m.net_deposit == null ? "–" : usd(Number(m.net_deposit))}</Item>
          {m.account_phone && <Item label="Phone">{m.account_phone}</Item>}
        </dl>
        {accounts.length > 1 && (
          <p className="mt-4 text-xs text-muted">
            Other broker accounts of this person: {accounts.filter((a) => String(a.id) !== String(m.broker_account_id)).map((a) => `${brokerName(a.broker)} ${a.account_ref}`).join(", ")}
          </p>
        )}
      </Panel>

      <Panel title="Deliveries" sub="The last 100 messages sent to this member.">
        <Table head={["When (UTC)", "Video", "Channel", "Status", "Error"]} empty={deliveries.length === 0 && "Nothing sent yet."}>
          {deliveries.map((d) => (
            <tr key={d.id}>
              <td className="whitespace-nowrap text-muted">{niceDateTime(d.created_at)}</td>
              <td>{d.video_id ? (d.title ?? `Deleted video #${d.video_id}`) : <span className="text-muted">Intro / outro message</span>}</td>
              <td className="capitalize">{d.channel}{d.broadcast_id ? ` #${d.broadcast_id}` : ""}</td>
              <td>
                <StatusPill status={d.status} />
              </td>
              <td className="max-w-xs truncate text-xs text-loss" title={d.error ?? undefined}>
                {d.error}
              </td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Panel title="Eligibility checks">
        <Table head={["When (UTC)", "Account", "Result", "Lots", "Reason", "From"]} empty={checks.length === 0 && "No checks recorded."}>
          {checks.map((c) => (
            <tr key={c.id}>
              <td className="whitespace-nowrap text-muted">{niceDateTime(c.created_at)}</td>
              <td>
                {brokerName(c.broker as "elefin")} {c.account_ref}
              </td>
              <td>
                <StatusPill status={c.result} />
              </td>
              <td className="tabular-nums">{c.lots ?? "–"}</td>
              <td className="max-w-xs truncate text-xs text-muted" title={c.reason ?? undefined}>
                {c.reason}
              </td>
              <td className="text-xs text-muted">
                {c.source === "spaceship" ? "Admin" : "Website"}
                {c.ip ? ` · ${c.ip}` : ""}
              </td>
            </tr>
          ))}
        </Table>
      </Panel>
    </AdminPage>
  );
}
