import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { AdminPage, btnCls, Flash, inlineCls, Pager, Panel, Pill, Table, type Search } from "@/components/spaceship/kit";
import Select from "@/components/spaceship/Select";
import { requireAdminPage } from "@/lib/auth/admin";
import { failedEditions, KIND_LABEL, listFailed } from "@/lib/newsletter/admin";
import { fmtRange } from "@/lib/newsletter/time.mjs";
import { can } from "@/lib/permissions";
import { retryFailedAction } from "../actions";

export const dynamic = "force-dynamic";
const PER_PAGE = 100;

const name = (e: { kind: string; period_start: string | null; period_end: string | null }) =>
  `${KIND_LABEL[e.kind] ?? e.kind}${e.period_start && e.period_end ? ` · ${fmtRange(e.period_start.slice(0, 10), e.period_end.slice(0, 10))}` : ""}`;

/** Who didn't get a newsletter and why, to send it to them again. Opens on the newest edition with failures. */
export default async function FailedEmailsPage({ searchParams }: { searchParams: Promise<Awaited<Search> & { edition?: string; page?: string }> }) {
  const [admin, sp, editions] = await Promise.all([requireAdminPage(), searchParams, failedEditions()]);
  const manage = can(admin, "newsletter.manage");
  const current = sp.edition === "all" ? null : (editions.find((e) => String(e.id) === sp.edition) ?? (sp.edition ? null : editions[0]) ?? null);
  // An edition asked for that has no failures left (they were just queued again) shows as an empty list.
  const editionId = current ? Number(current.id) : sp.edition && sp.edition !== "all" ? Number(sp.edition) || -1 : null;
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const { total, list } = await listFailed(editionId, PER_PAGE, (page - 1) * PER_PAGE);
  const failed = Number(current?.failed ?? 0);
  const selectable = manage && list.some((d) => d.status === "failed" && !d.blocked);

  return (
    <AdminPage title="Failed emails" sub="Members a newsletter couldn’t be delivered to. Sending again only reaches the ones marked failed.">
      <Flash ok={sp.ok} err={sp.err} />
      <form method="get" className="flex flex-wrap items-center gap-2">
        <Select key={editionId ?? "all"} name="edition" aria-label="Edition" defaultValue={editionId ?? "all"} submitOnChange className={`${inlineCls} min-w-[18rem]`}>
          {editionId !== null && !current && <option value={editionId}>This edition · none failed</option>}
          {editions.map((e) => (
            <option key={e.id} value={e.id}>
              {`${name(e)} · ${Number(e.failed)} failed${Number(e.retrying) ? `, ${Number(e.retrying)} retrying` : ""}`}
            </option>
          ))}
          <option value="all">All editions</option>
        </Select>
        <Link href="/spaceship/newsletter" className="text-[12px] font-medium text-[#f97316]">
          ← Editions
        </Link>
      </form>

      <form action={retryFailedAction}>
        <input type="hidden" name="edition" value={editionId ?? ""} />
        <Panel
          title={`${total} email${total === 1 ? "" : "s"}`}
          sub="If a member’s address was wrong, correct it on their profile first: a retry uses their current address."
          right={
            selectable && (
              <>
                <button type="submit" name="retry" value="selected" className={`${btnCls.outline} h-7 px-2 text-[12px]`}>
                  Retry ticked
                </button>
                {current && failed > 0 && (
                  <button type="submit" name="retry" value="all" className={`${btnCls.primary} h-7 px-2 text-[12px]`}>
                    <RefreshCw className="size-3.5" aria-hidden /> Retry all {failed}
                  </button>
                )}
              </>
            )
          }
        >
          <Table head={["", "Member", ...(current ? [] : ["Edition"]), "Why it failed", "Tries", "Status", ""]} empty={list.length === 0 && "No failed emails here."}>
            {list.map((d) => {
              const ready = manage && d.status === "failed" && !d.blocked;
              return (
                <tr key={d.id}>
                  <td className="w-8">{ready && <input type="checkbox" name="id" value={d.id} aria-label={`Select ${d.email}`} className="mt-1 accent-[#f97316]" />}</td>
                  <td className="max-w-[18rem] break-words">
                    {d.person_id && d.name ? (
                      <Link href={`/spaceship/people/${d.person_id}`} className="font-medium hover:underline">
                        {d.name}
                      </Link>
                    ) : null}
                    <div className="text-muted">
                      {d.person_id && !d.name ? (
                        <Link href={`/spaceship/people/${d.person_id}`} className="hover:underline">
                          {d.email}
                        </Link>
                      ) : (
                        d.email
                      )}
                    </div>
                    {d.now_email && <div className="text-[12px] text-emerald-300">Now {d.now_email}: a retry goes there</div>}
                  </td>
                  {!current && <td className="max-w-[14rem]">{name(d)}</td>}
                  <td className="max-w-[26rem] break-words">
                    {d.reason}
                    {d.error && <div className="text-[12px] text-muted">{d.error}</div>}
                    {d.blocked && <div className="text-[12px] text-amber-200">Can’t be sent again: {d.blocked}</div>}
                  </td>
                  <td className="tabular-nums">{d.attempts}</td>
                  <td>{d.status === "failed" ? <Pill text="Failed" tone="bad" /> : <Pill text="Retrying on its own" tone="warn" />}</td>
                  <td className="text-right">
                    {ready && (
                      <button type="submit" name="retry" value={d.id} className={`${btnCls.outline} h-7 px-2 text-[12px]`} aria-label={`Retry ${d.email}`}>
                        <RefreshCw className="size-3.5" aria-hidden /> Retry
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
          <div className="-mx-3.5 -mb-3.5 mt-3.5">
            <Pager page={page} pages={Math.ceil(total / PER_PAGE)} base="/spaceship/newsletter/failed" query={{ edition: editionId === null ? "all" : String(editionId) }} />
          </div>
        </Panel>
      </form>
    </AdminPage>
  );
}
