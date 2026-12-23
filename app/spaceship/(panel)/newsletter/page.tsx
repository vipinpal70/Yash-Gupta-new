import { Ban, Eye, Hammer, MailCheck, Mails, RefreshCw, Send, Timer, UserMinus, Users } from "lucide-react";
import Link from "next/link";
import HintTip from "@/components/spaceship/HintTip";
import { AdminPage, btnCls, Flash, Panel, Pill, StatTile, ViewOnly, type PillTone, type Search } from "@/components/spaceship/kit";
import { requireAdminPage } from "@/lib/auth/admin";
import { ago } from "@/lib/format";
import { getOverview, getWorkerBeat, GRACE_HOURS, KIND_LABEL, listEditions, type Edition } from "@/lib/newsletter/admin";
import { fmtRange, fmtWhen } from "@/lib/newsletter/time.mjs";
import { can } from "@/lib/permissions";
import { buildNextAction, cancelAction, rebuildAction, sendNowAction, sendTestAction } from "./actions";

export const dynamic = "force-dynamic";

const utc = (v: string | null) => (v ? new Date(`${v.replace(" ", "T")}Z`) : null);
const when = (v: string | null) => (v ? fmtWhen(utc(v)!) : "–");

const STATUS: Record<string, [string, PillTone]> = {
  building: ["Building", "info"],
  rebuild: ["Rebuild queued", "info"],
  scheduled: ["Scheduled", "accent"],
  sending: ["Sending", "info"],
  sent: ["Sent", "good"],
  cancelled: ["Cancelled", "muted"],
  skipped: ["Skipped", "muted"],
  failed: ["Failed", "bad"],
};

function Act({ action, id, children, variant = "outline", title }: { action: (f: FormData) => Promise<void>; id: number; children: React.ReactNode; variant?: "outline" | "danger"; title?: string }) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={`${btnCls[variant]} h-7 px-2 text-[12px]`} title={title}>
        {children}
      </button>
    </form>
  );
}

export default async function NewsletterPage({ searchParams }: { searchParams: Search }) {
  const [admin, sp, o, beat, editions] = await Promise.all([requireAdminPage(), searchParams, getOverview(), getWorkerBeat(), listEditions()]);
  const manage = can(admin, "newsletter.manage");
  const enabled = new Set(o.kinds.filter((k) => k.enabled).map((k) => k.kind));
  const daysToSend = Math.ceil(o.recipients / Math.max(1, o.dailyLimit));

  const setup: { ok: boolean; text: React.ReactNode }[] = [
    { ok: o.smtpReady, text: o.smtpReady ? <>SMTP mailbox: {o.smtpUser}</> : <>SMTP isn’t set up: add SENDER_EMAIL, EMAIL_PASSWORD, SMTP_SERVER and SMTP_PORT to the server’s .env</> },
    { ok: o.unsubscribeReady, text: o.unsubscribeReady ? "Unsubscribe links are signed" : "SESSION_SECRET is missing on the server, so unsubscribe links can’t be made and nothing will send" },
    { ok: o.previewEmails.length > 0, text: o.previewEmails.length ? <>Previews go to {o.previewEmails.join(", ")}</> : <>No preview address: set one in <Link className="underline" href="/spaceship/newsletter/settings">Settings</Link></> },
    { ok: o.aiReady, text: o.aiReady ? <>AI commentary: {o.aiModel}</> : <>No AI key (Support → AI & settings), so the week ahead uses standard text</> },
    { ok: daysToSend <= 1, text: daysToSend <= 1 ? `${o.recipients} recipient${o.recipients === 1 ? "" : "s"} fit${o.recipients === 1 ? "s" : ""} in the daily limit of ${o.dailyLimit}` : `${o.recipients} recipients need ${daysToSend} days at ${o.dailyLimit} a day: the week ahead would arrive late for some. Raise the limit if your mailbox allows it.` },
  ];

  const beatText: [string, PillTone] = !beat.at ? ["Never started", "muted"] : !beat.online ? ["Offline", "bad"] : beat.state === "sending" ? ["Sending", "info"] : beat.state === "waiting" ? ["Waiting for daily limit", "warn"] : beat.state === "error" ? ["Error", "bad"] : ["Online", "good"];

  return (
    <AdminPage title="Newsletter" sub="Weekly trade results and week-ahead emails, built from live data and sent by the newsletter worker.">
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Recipients" value={o.recipients.toLocaleString("en-US")} hint="Members with an email, not unsubscribed" icon={Users} />
        <StatTile label="Sent · last 24 h" value={`${o.sentToday} / ${o.dailyLimit}`} hint="Daily SMTP limit" icon={MailCheck} tone={o.sentToday >= o.dailyLimit ? "warn" : "good"} />
        <StatTile label="Unsubscribed" value={o.unsubscribed.toLocaleString("en-US")} hint="Never emailed again" icon={UserMinus} tone="teal" />
        <StatTile label="Editions" value={editions.length} hint={editions[0] ? `Latest for ${when(editions[0].scheduled_for)}` : "None yet"} icon={Mails} tone="accent" />
      </div>

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel title="Schedule" right={<Link href="/spaceship/newsletter/settings" className="text-[12px] font-medium text-[#f97316]">Settings →</Link>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {o.kinds.map((k) => (
              <div key={k.kind} className="rounded-lg border border-line p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{k.label}</span>
                  <Pill text={k.enabled ? "On" : "Off"} tone={k.enabled ? "good" : "muted"} />
                </div>
                <div className="mt-2 grid gap-1 text-[12.5px] text-muted">
                  <div className="flex items-center gap-1.5">
                    <Timer className="size-3.5" aria-hidden /> Next send <span className="text-ink">{fmtWhen(new Date(k.nextSend))}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Hammer className="size-3.5" aria-hidden /> Built and previewed from <span className="text-ink">{fmtWhen(new Date(k.buildAt))}</span>
                  </div>
                  {!k.enabled && <div>Switched off: nothing is built or sent unless you build it here and press Send now.</div>}
                </div>
                {manage && (
                  <form action={buildNextAction} className="mt-3">
                    <input type="hidden" name="kind" value={k.kind} />
                    <button type="submit" className={btnCls.outline}>
                      <Hammer className="size-3.5" aria-hidden /> Build next edition now
                    </button>
                  </form>
                )}
              </div>
            ))}
          </div>
        </Panel>

        <div className="grid gap-3">
          <Panel title={<>Worker <HintTip text="scripts/newsletter-worker.mjs under pm2 as yash-gupta-newsletter-worker. It writes a heartbeat every minute; offline means none for 3 minutes." /></>}>
            <div className="grid gap-2 text-[13px]">
              <div className="flex items-center gap-2">
                <Pill text={beatText[0]} tone={beatText[1]} />
                <span className="text-muted">{beat.at ? `heartbeat ${ago(beat.at)}` : "no heartbeat yet"}</span>
              </div>
              {beat.smtpPausedUntil && Date.parse(beat.smtpPausedUntil) > Date.now() && <div className="text-amber-300">SMTP paused until {fmtWhen(new Date(beat.smtpPausedUntil))}</div>}
              {beat.error && <div className="break-words text-red-300">{beat.error}</div>}
              {!beat.at && (
                <div className="text-muted">
                  Start it on the server: <code className="font-mono text-ink">pm2 start npm --name yash-gupta-newsletter-worker -- run newsletter:worker</code>
                </div>
              )}
            </div>
          </Panel>
          <Panel title="Setup">
            <ul className="grid gap-1.5 text-[12.5px]">
              {setup.map((x, i) => (
                <li key={i} className="flex gap-2">
                  <span className={x.ok ? "text-emerald-400" : "text-amber-300"}>{x.ok ? "✓" : "!"}</span>
                  <span className={x.ok ? "text-muted" : "text-amber-200"}>{x.text}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <Panel title="Editions" sub="Newest first. Preview opens the email as members will see it.">
        {editions.length === 0 ? (
          <p className="py-6 text-center text-muted">No editions yet. Switch a newsletter on in Settings, or build one now above.</p>
        ) : (
          <div className="-m-3.5 divide-y divide-line">
            {editions.map((e: Edition) => {
              const [text, tone] = STATUS[e.status] ?? [e.status, "muted" as PillTone];
              const off = e.status === "scheduled" && !enabled.has(e.kind) && !e.force_send;
              const missed = e.status === "scheduled" && !e.force_send && !off && (utc(e.send_at)?.getTime() ?? 0) < Date.now() - GRACE_HOURS * 3_600_000;
              return (
                <div key={e.id} className="grid gap-2 px-3.5 py-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{KIND_LABEL[e.kind] ?? e.kind}</span>
                      {e.period_start && e.period_end && <span className="text-muted">{fmtRange(e.period_start.slice(0, 10), e.period_end.slice(0, 10))}</span>}
                      <Pill text={text} tone={tone} />
                      {off && <Pill text="Newsletter off: won’t send" tone="warn" />}
                      {missed && <Pill text={`Missed its send time by over ${GRACE_HOURS} h: Send now or Cancel`} tone="warn" />}
                    </div>
                    {e.subject && <div className="mt-0.5 truncate text-ink">{e.subject}</div>}
                    <div className="mt-0.5 text-[12px] text-muted">
                      {e.status === "sent" || e.status === "sending"
                        ? `${e.sent_count} of ${e.recipients} sent${e.failed_count ? `, ${e.failed_count} failed` : ""} · started ${when(e.started_at)}${e.finished_at ? ` · finished ${when(e.finished_at)}` : ""}`
                        : `Sends ${when(e.send_at)}${e.preview_sent_at ? ` · preview emailed ${ago(e.preview_sent_at)}` : ""}${e.changed_by ? ` · last changed by ${e.changed_by}` : ""}`}
                    </div>
                    {e.error && <div className="mt-1 break-words text-[12px] text-red-300">{e.error}{e.next_build_at && e.status === "failed" ? ` · retrying ${when(e.next_build_at)}` : ""}</div>}
                    {e.notes && <div className="mt-1 whitespace-pre-line break-words text-[12px] text-amber-200/90">{e.notes}</div>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {e.subject && (
                      <a href={`/api/spaceship/newsletter/${e.id}`} target="_blank" rel="noopener noreferrer" className={`${btnCls.outline} h-7 px-2 text-[12px]`}>
                        <Eye className="size-3.5" aria-hidden /> Preview
                      </a>
                    )}
                    {manage ? (
                      <>
                        {e.subject && ["scheduled", "sending", "sent"].includes(e.status) && (
                          <Act action={sendTestAction} id={e.id} title="Email it to the preview addresses now">
                            <MailCheck className="size-3.5" aria-hidden /> Send test
                          </Act>
                        )}
                        {e.status === "scheduled" && (
                          <Act action={sendNowAction} id={e.id} title="Send to every recipient now">
                            <Send className="size-3.5" aria-hidden /> Send now
                          </Act>
                        )}
                        {["scheduled", "failed", "cancelled", "skipped"].includes(e.status) && (
                          <Act action={rebuildAction} id={e.id} title="Build again from fresh data and email a new preview">
                            <RefreshCw className="size-3.5" aria-hidden /> Rebuild
                          </Act>
                        )}
                        {["building", "scheduled", "failed", "rebuild", "sending"].includes(e.status) && (
                          <Act action={cancelAction} id={e.id} variant="danger" title={e.status === "sending" ? "Stop: whoever hasn’t had it yet won’t get it" : "Don’t send this edition"}>
                            <Ban className="size-3.5" aria-hidden /> {e.status === "sending" ? "Stop" : "Cancel"}
                          </Act>
                        )}
                      </>
                    ) : (
                      <ViewOnly />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </AdminPage>
  );
}
