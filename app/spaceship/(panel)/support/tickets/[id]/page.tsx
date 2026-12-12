import { ArrowLeft, CircleCheck, RotateCcw, UserRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPage, Flash, Panel, Pill, ViewOnly, type Search } from "@/components/spaceship/kit";
import SupportReply from "@/components/spaceship/SupportReply";
import ConfirmButton from "@/components/spaceship/videos/ConfirmButton";
import { cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { niceDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { getPerson, personLabel } from "@/lib/people";
import { getMessages, getTicket, setTicket, type Message } from "@/lib/support/tickets";
import { supportReply, supportTicketAction } from "../../actions";

export const dynamic = "force-dynamic";

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-ink">{children || "–"}</dd>
    </div>
  );
}

function Bubble({ m }: { m: Message }) {
  if (m.author_type === "system")
    return (
      <div className="flex justify-center">
        <span className="rounded-full border border-line px-3 py-0.5 text-[11.5px] text-muted">
          {m.body} · {niceDateTime(m.created_at)}
        </span>
      </div>
    );
  const member = m.author_type === "user";
  return (
    <div className={cn("flex flex-col gap-1", member ? "items-start" : "items-end")}>
      <span className="flex items-center gap-1.5 px-1 text-[11.5px] text-muted">
        <UserRound className="size-3" aria-hidden />
        <span className="font-medium text-ink">{member ? m.author_name || "Member" : m.author_type === "ai" ? "AI assistant" : m.author_name || "Team"}</span>
        · {niceDateTime(m.created_at)}
        {m.ai_model && <span className="font-mono text-[10.5px]">· {m.ai_model}{m.ai_tokens ? ` · ${m.ai_tokens} tokens` : ""}</span>}
      </span>
      <div
        className={cn(
          "max-w-[85%] whitespace-pre-wrap break-words rounded-lg border px-3 py-2 text-[13px] leading-relaxed",
          member ? "border-line bg-white/[0.03]" : m.author_type === "ai" ? "border-sky-500/30 bg-sky-500/10" : "border-orange-500/30 bg-orange-500/10",
        )}
      >
        {m.body}
        {m.attachments.length > 0 && (
          <div className={cn("grid grid-cols-3 gap-1.5", m.body && "mt-2")}>
            {m.attachments.map((a) => (
              <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-md ring-1 ring-line" title={a.name}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.url} alt={a.name} className="aspect-square w-full object-cover" loading="lazy" />
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default async function SupportTicketPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [admin, { id }, sp] = await Promise.all([requireAdminPage(), params, searchParams]);
  if (!/^\d+$/.test(id)) notFound();
  const t = await getTicket(id);
  if (!t) notFound();
  const [messages, p] = await Promise.all([getMessages(id), getPerson(t.person_id)]);
  await setTicket(id, "admin_seen_at = UTC_TIMESTAMP()");
  const edit = can(admin, "support.manage");
  const f = (action: string) => ({ id, action });

  const status =
    t.status === "closed" ? <Pill text="Closed" tone="muted" /> : t.status === "open" ? <Pill text="Needs reply" tone="warn" /> : <Pill text="Answered" tone="good" />;

  return (
    <AdminPage
      title={`#${t.id} · ${t.subject}`}
      sub="Support ticket"
      actions={
        <div className="flex flex-wrap gap-2">
          <Link href="/spaceship/support" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
            <ArrowLeft className="size-4" aria-hidden /> Tickets
          </Link>
          {p && (
            <Link href={`/spaceship/people/${p.id}`} className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
              <UserRound className="size-4" aria-hidden /> Open in People
            </Link>
          )}
        </div>
      }
    >
      <Flash ok={sp.ok} err={sp.err} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel title="Conversation" right={status}>
          <div className="grid gap-4">
            {messages.map((m) => (
              <Bubble key={m.id} m={m} />
            ))}
          </div>
          <div className="mt-5 border-t border-line pt-4">
            {edit ? <SupportReply key={t.message_count} id={id} action={supportReply} /> : <ViewOnly />}
          </div>
        </Panel>

        <div className="grid content-start gap-4">
          <Panel title="Member">
            {p ? (
              <dl className="grid gap-3 text-[13px]">
                <Item label="Name">{personLabel(p)}</Item>
                <Item label="Email">{p.email}</Item>
                <Item label="Phone">{p.contact_phone || p.phone}</Item>
                <Item label="Telegram">{p.telegram_username ? `@${p.telegram_username}` : p.telegram_id}</Item>
              </dl>
            ) : (
              <p className="text-[13px] text-muted">This person no longer exists.</p>
            )}
          </Panel>

          <Panel title="Ticket">
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              <Item label="Opened">{niceDateTime(t.created_at)}</Item>
              <Item label="Last activity">{niceDateTime(t.last_message_at)}</Item>
              <Item label="Messages">{String(t.message_count)}</Item>
              {t.closed_at && <Item label="Closed">{`${niceDateTime(t.closed_at)}${t.closed_by ? ` · ${t.closed_by}` : ""}`}</Item>}
            </dl>
            {edit && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3.5">
                {t.status !== "closed" ? (
                  <ConfirmButton action={supportTicketAction} fields={f("close")} title="Close this ticket?" message="The member sees it as closed. Writing again reopens it." confirmLabel="Close ticket">
                    <CircleCheck className="size-4" aria-hidden /> Close
                  </ConfirmButton>
                ) : (
                  <ConfirmButton action={supportTicketAction} fields={f("reopen")} title="Reopen this ticket?" message="It goes back to Needs reply." confirmLabel="Reopen">
                    <RotateCcw className="size-4" aria-hidden /> Reopen
                  </ConfirmButton>
                )}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </AdminPage>
  );
}
