import { ChevronDown, Search, Sparkles, UserRound } from "lucide-react";
import Link from "next/link";
import { AdminPage, Flash, Pager, Panel, Pill, type Search as SP } from "@/components/spaceship/kit";
import { cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows, scalar } from "@/lib/db";
import { ago, niceDateTime } from "@/lib/format";
import { chatMessages } from "@/lib/support/ai";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI chats · Spaceship" };

const PER_PAGE = 30;
type Chat = { id: string; person_id: string; title: string | null; message_count: number; handoff: number; updated_at: string; full_name: string | null; email: string | null };

async function Conversation({ id }: { id: string }) {
  const messages = await chatMessages(id, 200);
  return (
    <div className="grid gap-3">
      {messages.map((m) => {
        const member = m.role === "user";
        return (
          <div key={m.id} className={cn("flex flex-col gap-1", member ? "items-start" : "items-end")}>
            <span className="flex items-center gap-1.5 px-1 text-[11.5px] text-muted">
              {member ? <UserRound className="size-3" aria-hidden /> : <Sparkles className="size-3 text-sky-300" aria-hidden />}
              <span className="font-medium text-ink">{member ? "Member" : "AI assistant"}</span> · {niceDateTime(m.created_at)}
              {m.ai_model && <span className="font-mono text-[10.5px]">· {m.ai_model}{m.ai_tokens ? ` · ${m.ai_tokens} tokens` : ""}</span>}
              {!!Number(m.handoff) && <Pill text="Suggested a ticket" tone="warn" />}
            </span>
            <div className={cn("max-w-[85%] whitespace-pre-wrap break-words rounded-lg border px-3 py-2 text-[13px] leading-relaxed", member ? "border-line bg-white/[0.03]" : "border-sky-500/30 bg-sky-500/10")}>
              {m.body}
              {m.attachments.length > 0 && (
                <div className={cn("grid grid-cols-3 gap-1.5", m.body && "mt-2")}>
                  {m.attachments.map((a) => (
                    <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-md ring-1 ring-line">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={a.url} alt={a.name} className="aspect-square w-full object-cover" loading="lazy" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default async function SupportAiChatsPage({ searchParams }: { searchParams: Promise<Awaited<SP> & { page?: string; open?: string }> }) {
  const [sp] = await Promise.all([searchParams, requireAdminPage()]);
  const q = (sp.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Number(sp.page) || 1);
  const where = q ? "WHERE (c.title LIKE ? OR p.full_name LIKE ? OR p.email LIKE ?)" : "";
  const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];
  const JOIN = "FROM support_ai_chats c LEFT JOIN people p ON p.id = c.person_id";
  const [total, list, today] = await Promise.all([
    scalar(`SELECT COUNT(*) ${JOIN} ${where}`, params),
    rows<Chat>(`SELECT c.*, p.full_name, p.email ${JOIN} ${where} ORDER BY c.updated_at DESC LIMIT ? OFFSET ?`, [...params, PER_PAGE, (page - 1) * PER_PAGE]),
    scalar("SELECT COUNT(*) FROM support_ai_messages WHERE role = 'user' AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY"),
  ]);

  return (
    <AdminPage title="AI chats" sub="Every Ask AI conversation from the support widget, saved with the model and token use. Tickets are separate and answered by the team.">
      <Flash ok={sp.ok} err={sp.err} />
      <Panel
        title={`${total.toLocaleString("en-US")} conversation${total === 1 ? "" : "s"} · ${today} question${today === 1 ? "" : "s"} in the last 24 h`}
        right={
          <form className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input name="q" defaultValue={q} placeholder="Question, name, email" className="h-9 w-64 max-w-full rounded-xl border border-line bg-white pl-9 pr-3 text-sm outline-none focus:border-ink" />
          </form>
        }
        className="[&>div:last-child]:p-0"
      >
        {list.length === 0 && <p className="px-4 py-8 text-center text-[13px] text-muted">{q ? "No conversations match." : "No AI conversations yet."}</p>}
        <ul className="divide-y divide-line">
          {list.map((c) => (
            <li key={c.id}>
              <details className="group" open={sp.open === String(c.id)}>
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-white/[0.03]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">{c.title || "Conversation"}</span>
                    <span className="block truncate text-[12px] text-muted">
                      {c.full_name || c.email || `Person #${c.person_id}`} · {c.message_count} messages · {ago(c.updated_at)}
                    </span>
                  </span>
                  {!!Number(c.handoff) && <Pill text="Suggested a ticket" tone="warn" />}
                  <Link href={`/spaceship/people/${c.person_id}`} className="shrink-0 text-[12px] text-muted hover:text-ink">
                    Person
                  </Link>
                  <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <div className="border-t border-line bg-white/[0.02] px-4 py-4">
                  <Conversation id={c.id} />
                </div>
              </details>
            </li>
          ))}
        </ul>
        <Pager page={page} pages={Math.ceil(total / PER_PAGE)} base="/spaceship/support/ai" query={{ q: q || undefined }} />
      </Panel>
    </AdminPage>
  );
}
