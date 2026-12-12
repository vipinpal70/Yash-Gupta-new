import { Download, Search, UserMinus } from "lucide-react";
import Link from "next/link";
import { AdminPage, Flash, inputCls, Pager, Panel, Tile } from "@/components/spaceship/kit";
import MembersTable from "@/components/spaceship/vip/MembersTable";
import { btnClass } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { can } from "@/lib/permissions";
import { getVipConfig, placesOf } from "@/lib/vip/config";
import { BROKER_FILTERS, listMembers, memberCounts, parseFilters, STATUS_FILTERS } from "@/lib/vip/members";
import Select from "@/components/spaceship/Select";

export const metadata = { title: "5X Traders members · Spaceship" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function VipMembersPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const admin = await requireAdminPage();
  const filters = parseFilters(sp);
  const config = await getVipConfig();
  const places = placesOf(config);
  const [list, counts] = await Promise.all([listMembers(filters, config.channel.channelId), memberCounts(config.channel.channelId)]);
  const query = { q: filters.q || undefined, broker: filters.broker || undefined, status: filters.status || undefined };
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v) as [string, string][]).toString();
  const ok = typeof sp.ok === "string" ? sp.ok : undefined;
  const err = typeof sp.err === "string" ? sp.err : undefined;
  const filterHref = (status: string) => `/spaceship/vip/members${status ? `?status=${status}` : ""}`;

  return (
    <AdminPage
      title="Community members"
      sub="Everyone who came through the 5X Traders community (website or bot), with where they are now: Discord server, Telegram group and community access."
      actions={
        <div className="flex flex-wrap gap-2">
          <Link href="/spaceship/vip/cleanup" className={btnClass("outline")}>
            <UserMinus className="size-4" aria-hidden /> Remove inactive
          </Link>
          {can(admin, "people.export") && (
            <a href={`/api/spaceship/vip/members/export${qs ? `?${qs}` : ""}`} className={btnClass("dark")}>
              <Download className="size-4" aria-hidden /> Export CSV
            </a>
          )}
        </div>
      }
    >
      <Flash ok={ok} err={err} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Verified" value={counts.verified.toLocaleString("en-US")} hint="Community access active" href={filterHref("verified")} />
        <Tile label="In the Discord server" value={places.discord ? counts.inDiscord.toLocaleString("en-US") : "Off"} hint={places.discord ? "Joined through the website or bot" : "Discord is turned off"} href={filterHref("in_discord")} />
        <Tile label="In the Telegram group" value={places.channel ? counts.inChannel.toLocaleString("en-US") : "Off"} hint={places.channel ? "Joined with a personal link" : "Group is turned off"} href={filterHref("in_channel")} />
        <Tile label="Kicked or banned" value={counts.removed.toLocaleString("en-US")} hint="Anywhere" href={filterHref("removed")} />
      </div>

      <Panel
        title={`Members · ${list.total.toLocaleString("en-US")}`}
        sub="Click a name to open the person. Select rows to kick, ban or allow several people at once."
        className="[&>div:last-child]:p-0"
      >
        <form method="get" className="flex flex-col gap-3 border-b border-line px-5 py-4 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input name="q" type="search" defaultValue={filters.q} placeholder="Name, @username, phone, email, MT5 ID, Telegram or Discord ID…" aria-label="Search members" className={`${inputCls} pl-10`} />
          </div>
          <Select name="broker" defaultValue={filters.broker} aria-label="Broker" className={`${inputCls} md:w-40`}>
            {Object.entries(BROKER_FILTERS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
          <Select name="status" defaultValue={filters.status} aria-label="Status" className={`${inputCls} md:w-60`}>
            {Object.entries(STATUS_FILTERS)
              .filter(([k]) => (places.discord || !k.includes("discord")) && (places.channel || !k.includes("channel")))
              .map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
          </Select>
          <div className="flex gap-2">
            <button type="submit" className="inline-flex h-11 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-[#1f2a3d]">
              Apply
            </button>
            {qs && (
              <Link href="/spaceship/vip/members" className="inline-flex h-11 items-center rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
                Reset
              </Link>
            )}
          </div>
        </form>

        <MembersTable key={`${qs}-${filters.page}`} rows={list.rows} places={places} canManage={can(admin, "vip.members")} />
        <Pager page={filters.page} pages={list.pages} base="/spaceship/vip/members" query={query} />
      </Panel>

      <p className="text-xs text-muted">
        Only people who came through the community (website or bot) are listed. Elefin activity is from the latest Elefin client download (run from Inactivity cleanup) or from their last
        verification; XM activity is checked live in Inactivity cleanup. Kicks and bans call Discord and Telegram right away and are recorded in the{" "}
        <Link href="/spaceship/activity" className="underline">
          activity log
        </Link>
        ; failures show up in{" "}
        <Link href="/spaceship/incidents?source=vip_bot" className="underline">
          Incidents
        </Link>
        .
      </p>
    </AdminPage>
  );
}
