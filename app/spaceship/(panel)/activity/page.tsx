import Link from "next/link";
import { AdminPage, inlineCls, inputCls, Pager, Panel } from "@/components/spaceship/kit";
import { requireAdminPage } from "@/lib/auth/admin";
import { rows, scalar } from "@/lib/db";
import { niceDateTime } from "@/lib/format";
import { SOURCES, type Source } from "@/lib/incidentTypes";
import Select from "@/components/spaceship/Select";

export const dynamic = "force-dynamic";
const PER_PAGE = 60;

type Act = {
  id: string;
  source: Source;
  action: string;
  actor_type: string;
  actor_id: string | null;
  person_id: string | null;
  telegram_id: string | null;
  target: string | null;
  summary: string | null;
  details: string | null;
  ip: string | null;
  created_at: string;
};

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ q?: string; source?: string; actor?: string; person?: string; page?: string }> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where: string[] = [];
  const params: unknown[] = [];
  if (sp.source && sp.source in SOURCES) {
    where.push("source = ?");
    params.push(sp.source);
  }
  if (sp.actor === "admin" || sp.actor === "user" || sp.actor === "system") {
    where.push("actor_type = ?");
    params.push(sp.actor);
  }
  // ?person=<id>: everything logged for one person (also by their Telegram ID, as on their People page).
  const person = sp.person && /^\d+$/.test(sp.person) ? sp.person : null;
  if (person) {
    where.push("(person_id = ? OR (telegram_id IS NOT NULL AND telegram_id = (SELECT telegram_id FROM people WHERE id = ?)))");
    params.push(person, person);
  }
  if (sp.q) {
    const like = `%${sp.q.trim()}%`;
    where.push("(summary LIKE ? OR action LIKE ? OR actor_id LIKE ? OR target LIKE ? OR CAST(person_id AS CHAR) = ? OR CAST(telegram_id AS CHAR) = ?)");
    params.push(like, like, like, like, sp.q.trim(), sp.q.trim());
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [total, list] = await Promise.all([
    scalar(`SELECT COUNT(*) FROM activity_log ${w}`, params),
    rows<Act>(`SELECT * FROM activity_log ${w} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, PER_PAGE, (page - 1) * PER_PAGE]),
  ]);

  return (
    <AdminPage title="Activity log" sub="Every user step, system event and admin change, from every product.">
      <form className="flex flex-wrap gap-2">
        {person && (
          <>
            <input type="hidden" name="person" value={person} />
            <Link
              href={`/spaceship/activity?${new URLSearchParams(Object.entries({ q: sp.q, source: sp.source, actor: sp.actor }).filter((e): e is [string, string] => !!e[1]))}`}
              title="Show everyone"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-medium text-ink hover:bg-soft"
            >
              Person #{person} <span className="text-muted">✕</span>
            </Link>
          </>
        )}
        <input name="q" defaultValue={sp.q} placeholder="Search summary, action, admin, person or Telegram ID" className={`${inlineCls} min-w-60 flex-1`} />
        <Select name="source" defaultValue={sp.source ?? ""} className={`${inlineCls} w-auto`}>
          <option value="">All sources</option>
          {Object.entries(SOURCES).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select name="actor" defaultValue={sp.actor ?? ""} className={`${inlineCls} w-auto`}>
          <option value="">Anyone</option>
          <option value="admin">Admins</option>
          <option value="user">Users</option>
          <option value="system">System</option>
        </Select>
        <button className="h-8 rounded-md bg-[#f97316] px-3 text-[13px] font-medium text-white hover:bg-[#ea580c]">Filter</button>
      </form>
      <Panel>
        <ul className="-my-3 divide-y divide-line">
          {list.map((a) => (
            <li key={a.id} className="grid gap-1 py-3 text-sm sm:grid-cols-[11rem_1fr]">
              <span className="text-xs text-muted">{niceDateTime(a.created_at)}</span>
              <div className="min-w-0">
                <div className="font-medium">{a.summary || a.action}</div>
                <div className="flex flex-wrap gap-x-3 text-xs text-muted">
                  <span>{SOURCES[a.source] ?? a.source}</span>
                  <span className="font-mono">{a.action}</span>
                  <span>{a.actor_type === "admin" ? `admin ${a.actor_id}` : a.actor_type === "user" ? `user ${a.actor_id ?? ""}` : "system"}</span>
                  {a.person_id && <Link href={`/spaceship/people/${a.person_id}`} className="font-semibold text-ink underline">person #{a.person_id}</Link>}
                  {a.target && <span>{a.target}</span>}
                  {a.ip && <span>IP {a.ip}</span>}
                </div>
                {a.details && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs font-semibold text-muted">Details</summary>
                    <pre className="mt-1 max-h-48 overflow-auto rounded-xl bg-soft p-3 font-mono text-xs">{a.details}</pre>
                  </details>
                )}
              </div>
            </li>
          ))}
          {list.length === 0 && <li className="py-8 text-center text-muted">Nothing logged yet.</li>}
        </ul>
      </Panel>
      {total > PER_PAGE && (<div className="rounded-lg border border-line bg-white">
        <Pager page={page} pages={Math.ceil(total / PER_PAGE)} base="/spaceship/activity" query={{ q: sp.q, source: sp.source, actor: sp.actor, person: person ?? undefined }} />
      </div>)}
    </AdminPage>
  );
}
