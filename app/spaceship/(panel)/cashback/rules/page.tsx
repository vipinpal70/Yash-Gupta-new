import { Trash2, X } from "lucide-react";
import Link from "next/link";
import Modal from "@/components/spaceship/Modal";
import HintTip from "@/components/spaceship/HintTip";
import { AdminPage, Field, Flash, inputCls, List, Panel, Row, Submit, ViewOnly, type Search } from "@/components/spaceship/kit";
import RowMenu, { ConfirmSubmit } from "@/components/spaceship/RowMenu";
import { requireAdminPage } from "@/lib/auth/admin";
import { getCashbackConfig, getRules } from "@/lib/cashback/config";
import { pct, usd } from "@/lib/cashback/format";
import { rows, scalar } from "@/lib/db";
import { niceDate } from "@/lib/format";
import { personLabel } from "@/lib/people";
import { can } from "@/lib/permissions";
import { addRuleAction, clearRateAction, deleteRuleAction } from "../actions";

export const dynamic = "force-dynamic";

type Custom = { id: string; person_id: string; email: string; rate_override: number; full_name: string | null; name: string | null; telegram_username: string | null; telegram_first_name: string | null; updated_at: string };

export default async function RulesPage({ searchParams }: { searchParams: Search }) {
  const [admin, sp] = await Promise.all([requireAdminPage(), searchParams]);
  const [rules, cfg, custom] = await Promise.all([
    getRules(),
    getCashbackConfig(),
    rows<Custom>(
      `SELECT cp.id, cp.person_id, cp.email, cp.rate_override, cp.name, cp.updated_at, p.full_name, p.telegram_username, p.telegram_first_name
       FROM cashback_participants cp JOIN people p ON p.id = cp.person_id
       WHERE cp.rate_override IS NOT NULL AND cp.status <> 'left' ORDER BY cp.rate_override DESC, cp.id`,
    ),
  ]);
  // People whose lifetime cashback has reached the first rule.
  const onRule = rules.length
    ? await scalar(
        "SELECT COUNT(*) FROM (SELECT person_id, SUM(amount) AS s FROM cashback_transactions WHERE type IN ('add', 'audit') GROUP BY person_id) x WHERE x.s >= ?",
        [Number(rules[0].threshold)],
      )
    : 0;
  const edit = can(admin, "cashback.manage");
  const cols = "minmax(0,1.4fr) minmax(0,1.2fr) 6rem 7rem 2rem";

  return (
    <AdminPage
      title="Commission rules"
      sub="A person’s cashback rate rises once their total cashback earned reaches a rule’s amount. Below the first rule the default rate applies."
      actions={
        edit && (
          <Modal key={sp.ok ?? sp.err} trigger="Add rule" title="Add commission rule" sub="Applies from the next credit">
            <form action={addRuleAction} className="grid gap-3 sm:grid-cols-2">
              <Field label="Total earned (USD)" hint="Lifetime trading cashback plus corrections, across all of the person’s accounts.">
                <input name="threshold" type="number" step="0.01" min={0} required placeholder="100" className={inputCls} />
              </Field>
              <Field label="New rate (%)">
                <input name="percentage" type="number" step="0.01" min={0} max={100} required placeholder="60" className={inputCls} />
              </Field>
              <div className="sm:col-span-2">
                <Submit>Save rule</Submit>
              </div>
            </form>
          </Modal>
        )
      }
    >
      <Flash ok={sp.ok} err={sp.err} />

      <Panel
        title="Rate ladder"
        sub={`${rules.length} rule${rules.length === 1 ? "" : "s"}${rules.length ? ` · ${onRule} ${onRule === 1 ? "person has" : "people have"} reached the first` : ""}`}
        right={!edit && <ViewOnly />}
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          <div className="rounded-md border border-dashed border-line px-3 py-2">
            <div className="flex items-center gap-1 text-[11px] text-muted">
              Default · from $0 <HintTip text="Change it in Cashback → Settings." />
            </div>
            <div className="mt-0.5 text-[15px] font-semibold tabular-nums">{pct(cfg.defaultRate)}</div>
          </div>
          {rules.map((r) => (
            <div key={r.id} className="relative rounded-md border border-line bg-[#0a0a0a] px-3 py-2">
              <div className="text-[11px] text-muted">Earned ≥ {usd(r.threshold, 0)}</div>
              <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-[#f97316]">{pct(r.percentage)}</div>
              {edit && (
                <div className="absolute right-1 top-1">
                  <RowMenu label={`Actions for the ${usd(r.threshold, 0)} rule`}>
                    <form action={deleteRuleAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <ConfirmSubmit confirm="Click again to delete">
                        <Trash2 className="size-4" aria-hidden /> Delete rule
                      </ConfirmSubmit>
                    </form>
                  </RowMenu>
                </div>
              )}
            </div>
          ))}
        </div>
        {rules.length === 0 && <p className="mt-3 text-[12.5px] text-muted">No rules yet: everyone earns the default rate.</p>}
      </Panel>

      <Panel title="Custom rates" sub="Accounts with their own rate, which wins over the ladder. Set one from Participants → ⋯ → Custom rate.">
        <div className="-m-3.5">
          <List head={["Person", "Elefin", "Rate", "Set", ""]} cols={cols} empty={custom.length === 0 && "No custom rates."}>
            {custom.map((c) => (
              <Row key={c.id} cols={cols}>
                <Link href={`/spaceship/people/${c.person_id}`} className="truncate font-medium hover:text-[#f97316]">
                  {personLabel({ id: c.person_id, full_name: c.full_name || c.name, telegram_username: c.telegram_username, telegram_first_name: c.telegram_first_name, email: c.email })}
                </Link>
                <span className="truncate text-muted">{c.email}</span>
                <span className="font-semibold tabular-nums text-[#f97316]">{pct(c.rate_override)}</span>
                <span className="text-muted">{niceDate(c.updated_at)}</span>
                <span className="flex justify-end">
                  {edit && (
                    <RowMenu label={`Actions for ${c.email}`}>
                      <form action={clearRateAction}>
                        <input type="hidden" name="_path" value="/spaceship/cashback/rules" />
                        <input type="hidden" name="id" value={c.id} />
                        <ConfirmSubmit confirm="Click again to remove">
                          <X className="size-4" aria-hidden /> Remove custom rate
                        </ConfirmSubmit>
                      </form>
                    </RowMenu>
                  )}
                </span>
              </Row>
            ))}
          </List>
        </div>
      </Panel>
    </AdminPage>
  );
}
