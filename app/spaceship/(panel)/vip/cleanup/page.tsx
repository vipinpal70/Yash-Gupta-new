import Link from "next/link";
import IndicatorRemovalNotice from "@/components/spaceship/IndicatorRemovalNotice";
import { AdminPage, Panel } from "@/components/spaceship/kit";
import CleanupView from "@/components/spaceship/vip/CleanupView";
import { requireAdminPage } from "@/lib/auth/admin";
import { can } from "@/lib/permissions";
import { getVipConfig } from "@/lib/vip/config";
import { lastElefinSync } from "@/lib/vip/stats";

export const metadata = { title: "Inactivity cleanup · Spaceship" };

export default async function VipCleanupPage() {
  const admin = await requireAdminPage();
  const [config, sync] = await Promise.all([getVipConfig(), lastElefinSync()]);
  // Brokers that are on, plus any broker that's off but may still have members who joined earlier.
  const brokers: ("elefin" | "xm")[] = [];
  if (config.brokers.elefin) brokers.push("elefin");
  if (config.brokers.xm) brokers.push("xm");
  if (!brokers.length) brokers.push("elefin", "xm");

  return (
    <AdminPage title="Inactivity cleanup" sub="Find people who stopped trading and remove them from the Discord server and the Telegram group in one go.">
      <IndicatorRemovalNotice />
      {!config.discord.enabled && !(config.channel.enabled && config.channel.channelId) && (
        <Panel>
          <p className="text-sm text-body">
            The Discord server and the Telegram group are both turned off, so there is nobody to remove. Turn one on in{" "}
            <Link href="/spaceship/vip/settings" className="font-semibold underline">
              5X Traders community → Settings
            </Link>
            .
          </p>
        </Panel>
      )}
      <CleanupView brokers={brokers} canKick={can(admin, "vip.cleanup")} lastSync={sync?.status === "ok" ? (sync.finished_at ?? sync.started_at) : null} />
    </AdminPage>
  );
}
