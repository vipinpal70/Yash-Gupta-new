import Link from "next/link";
import WorkerStatus from "@/components/spaceship/cashback/WorkerStatus";
import { AdminPage, Flash, Panel, StatusPill, ViewOnly, type Search } from "@/components/spaceship/kit";
import SettingsForm from "@/components/spaceship/SettingsForm";
import { requireAdminPage } from "@/lib/auth/admin";
import { getWorkerBeat } from "@/lib/cashback/heartbeat";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

const PATH = "/spaceship/cashback/settings";

export default async function CashbackSettingsPage({ searchParams }: { searchParams: Search }) {
  const [admin, sp, s, beat] = await Promise.all([requireAdminPage(), searchParams, getSettings(), getWorkerBeat()]);
  const edit = can(admin, "cashback.settings");
  const elefinReady = !!s["broker.elefin.api_base"] && !!s["broker.elefin.api_token"];

  return (
    <AdminPage title="Cashback settings" sub="Rates, payouts and the worker schedule.">
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <div className="grid gap-3">
          <Panel title="Program" right={!edit && <ViewOnly />}>
            <SettingsForm
              path={PATH}
              perm="cashback.settings"
              editable={edit}
              settings={s}
              fields={[
                { key: "cashback.enabled", label: "Open to new members", type: "bool", hint: "When off, /cashback can’t be joined. Members already in keep earning and can still withdraw." },
                { key: "cashback.default_rate", label: "Default rate (%)", type: "number" },
                { key: "cashback.min_withdrawal_usd", label: "Minimum payout (USD)", type: "number" },
                { key: "cashback.usd_inr_rate", label: "USD → INR rate", type: "number" },
              ]}
            />
          </Panel>
          <Panel title="Payout methods" right={!edit && <ViewOnly />}>
            <SettingsForm
              path={PATH}
              perm="cashback.settings"
              editable={edit}
              settings={s}
              fields={[
                { key: "cashback.method_usdt_trc20", label: "USDT · TRC20 (Tron)", type: "bool" },
                { key: "cashback.method_usdt_bep20", label: "USDT · BEP20 (BNB Smart Chain)", type: "bool" },
              ]}
            />
          </Panel>
        </div>
        <div className="grid gap-3">
          <WorkerStatus beat={beat} editable={can(admin, "cashback.manage")} path={PATH} />
          <Panel title="Worker schedule" right={!edit && <ViewOnly />}>
            <SettingsForm
              path={PATH}
              perm="cashback.settings"
              editable={edit}
              settings={s}
              fields={[
                { key: "cashback.worker_enabled", label: "Credit cashback", type: "bool", hint: "Off pauses crediting for everyone; nothing is lost, the next run picks up from each account’s last check." },
                { key: "cashback.check_interval_hours", label: "Check each account every (hours)", type: "number" },
                { key: "cashback.worker_sleep_minutes", label: "Pause between cycles (minutes)", type: "number" },
              ]}
            />
            <p className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[12px] text-muted">
              <StatusPill status={elefinReady ? "active" : "unverified"} />
              Elefin API base and token are in
              <Link href="/spaceship/integrations/brokers" className="text-ink underline decoration-zinc-600 underline-offset-2 hover:text-[#f97316]">
                Settings → Brokers
              </Link>
            </p>
          </Panel>
        </div>
      </div>
    </AdminPage>
  );
}
