import { ArrowLeft, Ban, CheckCircle2, LogOut } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { setPersonBlocked, savePersonNotes } from "@/app/spaceship/actions";
import { signOutEverywhere } from "@/app/spaceship/member-actions";
import { AdminPage, inlineCls, Field, Flash, inputCls, Panel, StatusPill, Submit, Table, ViewOnly, type Search } from "@/components/spaceship/kit";
import { DeletePerson, DisconnectBroker } from "@/components/spaceship/PersonRemoval";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows } from "@/lib/db";
import { fmt, niceDateTime } from "@/lib/format";
import { INCIDENT_TYPES, SOURCES, type Source } from "@/lib/incidentTypes";
import { getIndicatorRequest } from "@/lib/indicators";
import { memberSessions } from "@/lib/member/session";
import { can } from "@/lib/permissions";
import { BROKERS, getBrokerAccounts, getPerson, personLabel, type Access } from "@/lib/people";

export const dynamic = "force-dynamic";

/** "Chrome · Windows" from a user agent (good enough for an admin list). */
function deviceLabel(ua: string | null) {
  if (!ua) return "–";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Telegram/i.test(ua) ? "Telegram" : "Browser";
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}

const METHOD: Record<string, string> = { email: "Email", elefin: "Elefin", xm: "XM", coinswitch: "CoinSwitch", telegram: "Telegram" };

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 py-2 text-sm">
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 break-words font-medium">{v ?? "–"}</dd>
    </div>
  );
}

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const admin = await requireAdminPage();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const p = await getPerson(id);
  if (!p) notFound();
  const deletable = can(admin, "people.delete");
  const [accounts, access, discord, channel, checks, deliveries, incidents, activity, sessions, indicators] = await Promise.all([
    getBrokerAccounts(id),
    rows<Access & { revoked_reason: string | null; revoked_at: string | null }>("SELECT * FROM product_access WHERE person_id = ? ORDER BY product", [id]),
    rows<{ discord_user_id: string; username: string | null; status: string; joined_at: string | null; left_at: string | null; action_reason: string | null }>(
      "SELECT discord_user_id, username, status, joined_at, left_at, action_reason FROM discord_members WHERE person_id = ?",
      [id],
    ),
    rows<{ channel_id: string; status: string; joined_at: string | null; left_at: string | null; action_reason: string | null }>(
      "SELECT channel_id, status, joined_at, left_at, action_reason FROM channel_members WHERE person_id = ?",
      [id],
    ),
    rows<{ id: string; product: string; source: string; broker: string; account_ref: string; result: string; lots: number | null; reason: string | null; created_at: string }>(
      "SELECT id, product, source, broker, account_ref, result, lots, reason, created_at FROM verification_checks WHERE person_id = ? OR (telegram_id IS NOT NULL AND telegram_id = ?) ORDER BY id DESC LIMIT 30",
      [id, p.telegram_id],
    ),
    rows<{ id: string; title: string | null; channel: string; status: string; error: string | null; created_at: string }>(
      "SELECT d.id, v.title, d.channel, d.status, d.error, d.created_at FROM video_deliveries d LEFT JOIN videos v ON v.id = d.video_id WHERE d.person_id = ? ORDER BY d.id DESC LIMIT 30",
      [id],
    ),
    rows<{ id: string; source: Source; type: string; status: string; reason: string | null; occurrences: number; last_seen_at: string }>(
      "SELECT id, source, type, status, reason, occurrences, last_seen_at FROM incidents WHERE person_id = ? OR (telegram_id IS NOT NULL AND telegram_id = ?) ORDER BY id DESC LIMIT 20",
      [id, p.telegram_id],
    ),
    rows<{ id: string; source: Source; action: string; actor_type: string; actor_id: string | null; summary: string | null; created_at: string }>(
      "SELECT id, source, action, actor_type, actor_id, summary, created_at FROM activity_log WHERE person_id = ? OR (telegram_id IS NOT NULL AND telegram_id = ?) ORDER BY id DESC LIMIT 6",
      [id, p.telegram_id],
    ),
    memberSessions(id, 20),
    getIndicatorRequest(id),
  ]);
  const editable = can(admin, "people.manage");
  // Columns added for the two Telegram bots / Discord login (not on the shared Person type).
  const extra = p as typeof p & { video_bot_started_at?: string | null; community_bot_started_at?: string | null; discord_linked_at?: string | null };
  const now = Date.now();
  const utcMs = (v: string) => Date.parse(v.includes("T") ? v : `${v.replace(" ", "T")}Z`);
  const activeSessions = sessions.filter((x) => !x.revoked_at && utcMs(x.expires_at) > now).length;

  return (
    <AdminPage
      title={personLabel(p)}
      sub={`Person #${p.id} · first seen via ${SOURCES[p.first_source as Source] ?? p.first_source} · ${niceDateTime(p.created_at)}`}
      actions={
        <Link href="/spaceship/people" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
          <ArrowLeft className="size-4" /> All people
        </Link>
      }
    >
      <Flash ok={sp.ok} err={sp.err} />
      {!!p.is_blocked && (
        <div className="rounded-2xl bg-loss-soft px-5 py-4 text-sm text-loss">
          <b>Blocked everywhere</b> {p.blocked_reason ? `· ${p.blocked_reason}` : ""}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Identity">
          <dl className="-my-2 divide-y divide-line">
            <KV k="Name" v={p.full_name} />
            <KV k="Phone" v={p.phone ? <>{p.phone} {p.phone_verified_at && <StatusPill status="verified" />}</> : p.contact_phone} />
            {p.phone && p.contact_phone && p.contact_phone !== p.phone && <KV k="Contact phone" v={p.contact_phone} />}
            <KV k="Email" v={p.email ? <>{p.email} {p.email_verified_at && <StatusPill status="verified" />}</> : null} />
            <KV
              k="Telegram"
              v={
                p.telegram_id ? (
                  <>
                    {[p.telegram_first_name, p.telegram_last_name].filter(Boolean).join(" ")} {p.telegram_username && `@${p.telegram_username}`}{" "}
                    <span className="font-mono text-xs text-muted">{p.telegram_id}</span>
                  </>
                ) : null
              }
            />
            <KV
              k="Discord"
              v={
                p.discord_user_id ? (
                  <>
                    {p.discord_username ?? ""} <span className="font-mono text-xs text-muted">{p.discord_user_id}</span>
                    {extra.discord_linked_at && <span className="block text-xs font-normal text-muted">linked {niceDateTime(extra.discord_linked_at)}</span>}
                  </>
                ) : null
              }
            />
            <KV k="Video bot" v={extra.video_bot_started_at ? `Started ${niceDateTime(extra.video_bot_started_at)}` : "Not started"} />
            <KV k="Community bot" v={extra.community_bot_started_at ? `Started ${niceDateTime(extra.community_bot_started_at)}` : "Not started"} />
            <KV k="Country" v={p.country} />
            <KV k="Last seen" v={niceDateTime(p.last_seen_at)} />
          </dl>
        </Panel>
        <Panel title="Access">
          <div className="grid gap-3">
            {access.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-soft px-4 py-3">
                <div>
                  <div className="font-semibold">{a.product === "vip" ? "5X Traders community" : "Exclusive videos"}</div>
                  <div className="text-xs text-muted">
                    {a.broker ? BROKERS[a.broker] : "–"} · verified {niceDateTime(a.verified_at)}
                    {a.product === "videos" ? ` · ${a.deliveries_count} videos sent` : ""}
                    {a.revoked_reason && (a.status === "revoked" || a.status === "banned") ? ` · ${a.revoked_reason}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={a.status} />
                  <Link href={a.product === "vip" ? `/spaceship/vip/members?q=${p.telegram_id ?? p.id}` : `/spaceship/videos/members?q=${p.id}`} className="text-xs font-semibold underline">
                    Manage
                  </Link>
                </div>
              </div>
            ))}
            {discord.map((d) => (
              <div key={d.discord_user_id} className="flex items-center justify-between rounded-2xl border border-line px-4 py-3 text-sm">
                <span>Discord server {d.username ? `· ${d.username}` : ""}</span>
                <StatusPill status={d.status} />
              </div>
            ))}
            {channel.map((c) => (
              <div key={c.channel_id} className="flex items-center justify-between rounded-2xl border border-line px-4 py-3 text-sm">
                <span>Telegram group</span>
                <StatusPill status={c.status} />
              </div>
            ))}
            {access.length + discord.length + channel.length === 0 && <p className="text-sm text-muted">No product access yet.</p>}
          </div>
          <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-5">
            {editable ? (
              <form action={setPersonBlocked} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="block" value={p.is_blocked ? "0" : "1"} />
                {!p.is_blocked && <input name="reason" placeholder="Reason (optional)" className={`${inlineCls} w-56`} />}
                <Submit variant={p.is_blocked ? "outline" : "danger"}>
                  {p.is_blocked ? <CheckCircle2 className="size-4" /> : <Ban className="size-4" />} {p.is_blocked ? "Unblock" : "Block everywhere"}
                </Submit>
              </form>
            ) : (
              <ViewOnly />
            )}
          </div>
        </Panel>
      </div>

      <Panel
        title="Website logins"
        sub={`${activeSessions} active · one row per signed-in browser`}
        right={
          editable ? (
            activeSessions > 0 && (
              <form action={signOutEverywhere}>
                <input type="hidden" name="id" value={p.id} />
                <Submit variant="danger">
                  <LogOut className="size-4" /> Sign out everywhere
                </Submit>
              </form>
            )
          ) : (
            <ViewOnly />
          )
        }
      >
        <Table head={["Method", "Device", "IP", "Signed in", "Last seen", "Status"]} empty={sessions.length === 0 && "Never logged in on the website."}>
          {sessions.map((x) => {
            const expired = !x.revoked_at && utcMs(x.expires_at) <= now;
            return (
              <tr key={x.id}>
                <td className="font-semibold">{METHOD[x.method] ?? x.method}</td>
                <td title={x.user_agent ?? ""}>{deviceLabel(x.user_agent)}</td>
                <td className="font-mono text-xs">{x.ip ?? "–"}</td>
                <td className="text-xs text-muted">{niceDateTime(x.created_at)}</td>
                <td className="text-xs text-muted">{niceDateTime(x.last_seen_at)}</td>
                <td title={x.revoked_at ? `Revoked ${niceDateTime(x.revoked_at)}${x.revoked_by ? ` by ${x.revoked_by}` : ""}` : `Expires ${niceDateTime(x.expires_at)}`}>
                  {x.revoked_at ? (
                    <span className="inline-flex items-center gap-1.5">
                      <StatusPill status="revoked" /> <span className="text-xs text-muted">{x.revoked_by === "member" ? "logged out" : x.revoked_by ? `by ${x.revoked_by}` : ""}</span>
                    </span>
                  ) : expired ? (
                    <StatusPill status="closed" />
                  ) : (
                    <StatusPill status="active" />
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      </Panel>

      <Panel title="Broker accounts" sub="Each account belongs to one person only.">
        <Table head={["Broker", "Account", "Name", "Lots", "Net deposit", "Status", "Last check", "Verified", ""]} empty={accounts.length === 0 && "No broker accounts."}>
          {accounts.map((b) => (
            <tr key={b.id}>
              <td className="font-semibold">{BROKERS[b.broker]}</td>
              <td className="font-mono text-xs">{b.account_ref}</td>
              <td>{b.name ?? "–"}</td>
              <td className="tabular-nums">{b.lots == null ? "–" : fmt(Number(b.lots))}</td>
              <td className="tabular-nums">{b.net_deposit == null ? "–" : `$${fmt(Number(b.net_deposit))}`}</td>
              <td>{b.status ?? (b.affiliated ? "affiliated" : "–")}</td>
              <td className="text-xs text-muted">{niceDateTime(b.last_checked_at)}</td>
              <td className="text-xs text-muted">{niceDateTime(b.verified_at)}</td>
              <td className="text-right">
                {editable ? (
                  <DisconnectBroker
                    key={`${b.id}-${sp.ok ?? sp.err ?? ""}`}
                    personId={String(p.id)}
                    accountId={String(b.id)}
                    broker={BROKERS[b.broker]}
                    account={b.account_ref}
                    last={accounts.length === 1}
                    elefin={b.broker === "elefin"}
                    tradingView={indicators?.status === "granted" ? indicators.tradingview_username : null}
                  />
                ) : (
                  <ViewOnly />
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Broker checks">
          <Table head={["When", "Product", "Account", "Result"]} empty={checks.length === 0 && "No checks."}>
            {checks.map((c) => (
              <tr key={c.id}>
                <td className="text-xs text-muted">{niceDateTime(c.created_at)}</td>
                <td>{c.product === "vip" ? "Community" : "Videos"}</td>
                <td className="font-mono text-xs">{BROKERS[c.broker as keyof typeof BROKERS] ?? c.broker} · {c.account_ref}</td>
                <td title={c.reason ?? ""}><StatusPill status={c.result} /></td>
              </tr>
            ))}
          </Table>
        </Panel>
        <Panel title="Video deliveries">
          <Table head={["When", "Video", "Via", "Result"]} empty={deliveries.length === 0 && "No videos sent."}>
            {deliveries.map((d) => (
              <tr key={d.id}>
                <td className="text-xs text-muted">{niceDateTime(d.created_at)}</td>
                <td>{d.title ?? "Intro / outro"}</td>
                <td className="capitalize">{d.channel}</td>
                <td title={d.error ?? ""}><StatusPill status={d.status} /></td>
              </tr>
            ))}
          </Table>
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel
          title="Activity"
          sub={activity.length > 5 ? "Latest 5" : undefined}
          right={
            activity.length > 5 ? (
              <Link href={`/spaceship/activity?person=${p.id}`} className="text-[12px] font-medium text-muted hover:text-ink">
                View all →
              </Link>
            ) : undefined
          }
        >
          <ul className="-my-2 divide-y divide-line">
            {activity.slice(0, 5).map((a) => (
              <li key={a.id} className="flex justify-between gap-4 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{a.summary || a.action}</span>
                  <span className="text-xs text-muted">{SOURCES[a.source] ?? a.source} · {a.actor_type === "admin" ? `by ${a.actor_id}` : a.actor_type}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{niceDateTime(a.created_at)}</span>
              </li>
            ))}
            {activity.length === 0 && <li className="py-3 text-sm text-muted">Nothing yet.</li>}
          </ul>
        </Panel>
        <div className="grid content-start gap-6">
          <Panel title="Incidents">
            <ul className="-my-2 divide-y divide-line">
              {incidents.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block font-medium">{INCIDENT_TYPES[i.type as keyof typeof INCIDENT_TYPES]?.label ?? i.type}</span>
                    <span className="block truncate text-xs text-muted">{SOURCES[i.source]} · {i.reason ?? "–"} · ×{i.occurrences}</span>
                  </span>
                  <StatusPill status={i.status} />
                </li>
              ))}
              {incidents.length === 0 && <li className="py-3 text-sm text-muted">None.</li>}
            </ul>
          </Panel>
          <Panel title="Admin notes">
            {editable ? (
              <form action={savePersonNotes} className="grid gap-3">
                <input type="hidden" name="id" value={p.id} />
                <Field label="Only admins see this">
                  <textarea name="notes" defaultValue={p.admin_notes ?? ""} rows={4} className={`${inputCls} h-auto py-3`} />
                </Field>
                <div>
                  <Submit>Save notes</Submit>
                </div>
              </form>
            ) : (
              <p className="whitespace-pre-wrap text-sm text-body">{p.admin_notes || "–"}</p>
            )}
          </Panel>
        </div>
      </div>

      {deletable && (
        <Panel title="Delete user" className="border-red-500/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-[70ch] text-[13px] leading-relaxed text-muted">
              Erases this person and everything about them, for good. It doesn’t stop them from signing up again: to keep someone out, use Block everywhere.
            </p>
            <DeletePerson key={sp.ok ?? sp.err ?? ""} personId={String(p.id)} name={personLabel(p)} />
          </div>
        </Panel>
      )}
    </AdminPage>
  );
}
