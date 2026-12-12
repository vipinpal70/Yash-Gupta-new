import { AlertTriangle, ArrowUpRight, CheckCircle2, CircleSlash, ExternalLink, Loader2, RefreshCw, XCircle } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import CopyButton from "@/components/spaceship/CopyButton";
import { AdminPage, Flash, Panel, Submit, type Search } from "@/components/spaceship/kit";
import { cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { niceDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { getSetupStatus, type Check } from "@/lib/vip/setup";
import { enableVipIntent } from "../actions";

export const metadata = { title: "5X Traders setup · Spaceship" };

const ICON = {
  ok: <CheckCircle2 className="size-5 text-gain" aria-label="OK" />,
  warn: <AlertTriangle className="size-5 text-warn" aria-label="Warning" />,
  error: <XCircle className="size-5 text-loss" aria-label="Problem" />,
  off: <CircleSlash className="size-5 text-muted" aria-label="Off" />,
};

function CheckRow({ c, canFix }: { c: Check; canFix: boolean }) {
  return (
    <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-start">
      <span className="mt-0.5 shrink-0">{ICON[c.status]}</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{c.label}</div>
        <div className={cn("mt-0.5 break-words text-sm", c.status === "error" ? "text-loss" : c.status === "warn" ? "text-warn" : "text-body")}>{c.detail}</div>
        {c.extra && <div className="mt-1 break-words text-xs text-muted">{c.extra}</div>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
        {c.copy && <CopyButton value={c.copy} />}
        {c.action === "enable_intent" && canFix && (
          <form action={enableVipIntent}>
            <Submit variant="primary">Enable it</Submit>
          </form>
        )}
        {c.link && (
          <a
            href={c.link.href}
            target={c.link.external ? "_blank" : undefined}
            rel={c.link.external ? "noopener noreferrer" : undefined}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-xs font-semibold hover:border-ink"
          >
            {c.link.label} {c.link.external && <ExternalLink className="size-3.5" aria-hidden />}
          </a>
        )}
        {c.fix && c.status !== "ok" && (
          <Link href={c.fix.href} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 text-xs font-semibold text-white hover:bg-[#1f2a3d]">
            {c.fix.label} <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
    </div>
  );
}

async function Checks({ canFix }: { canFix: boolean }) {
  const status = await getSetupStatus();
  const { summary } = status;
  return (
    <>
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4 text-sm font-medium",
          summary.error ? "bg-loss-soft text-loss" : summary.warn ? "bg-warn-soft text-warn" : "bg-gain-soft text-gain",
        )}
      >
        <span>
          {summary.error
            ? `${summary.error} problem${summary.error === 1 ? "" : "s"} to fix`
            : summary.warn
              ? `Working, with ${summary.warn} warning${summary.warn === 1 ? "" : "s"}`
              : "Everything is set up and working"}
          {" · "}
          {summary.ok} OK
        </span>
        <span className="text-xs opacity-80">Checked {niceDateTime(status.checkedAt)}</span>
      </div>
      {status.groups.map((g) => (
        <Panel key={g.id} title={g.title} className="[&>div:last-child]:p-0">
          <div className="divide-y divide-line">
            {g.checks.map((c) => (
              <CheckRow key={c.id} c={c} canFix={canFix} />
            ))}
          </div>
        </Panel>
      ))}
      <p className="text-xs text-muted">
        The 5X Traders community bot runs as its own program (5x-traders-community-bot/). It reports its state every minute through the settings key <code className="font-mono">vip.bot_heartbeat</code>; if it stops, the
        checks above show it as offline. Discord and Telegram checks run live from this server.
      </p>
    </>
  );
}

function Loading() {
  return (
    <div className="flex items-center gap-3 rounded-3xl border border-line bg-white px-6 py-10 text-sm text-muted">
      <Loader2 className="size-5 animate-spin" aria-hidden /> Checking Discord, Telegram and the broker APIs… this takes a few seconds.
    </div>
  );
}

export default async function VipSetupPage({ searchParams }: { searchParams: Search }) {
  const { ok, err } = await searchParams;
  const admin = await requireAdminPage();
  return (
    <AdminPage
      title="Setup & status"
      sub="Live checks of everything the 5X Traders community needs (website Discord login, community bot, Telegram group), with links straight to whatever needs fixing."
      actions={
        <a href="/spaceship/vip/setup" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
          <RefreshCw className="size-4" aria-hidden /> Check again
        </a>
      }
    >
      <Flash ok={ok} err={err} />
      <Suspense fallback={<Loading />}>
        <Checks canFix={can(admin, "vip.settings")} />
      </Suspense>
    </AdminPage>
  );
}
