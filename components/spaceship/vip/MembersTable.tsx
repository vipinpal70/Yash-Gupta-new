"use client";

import { Ban, ExternalLink, LogOut, MessageCircle, RotateCcw, Send, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { MemberRow } from "@/lib/vip/members";
import RowMenu, { menuItemCls } from "../RowMenu";
import { StatusPill } from "../kit";
import { Badge, cn } from "../../ui";
import ActionDialog from "./ActionDialog";
import { runVipAction, summarize, type VipAction } from "./runActions";

type Places = { discord: boolean; channel: boolean };

const day = (v: string | null) => {
  if (!v) return "–";
  const d = new Date(v.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? "" : "Z"));
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
const n2 = (v: number | null, d = 2) => (v == null ? "–" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d }));
const name = (r: MemberRow) =>
  r.full_name || [r.telegram_first_name, r.telegram_last_name].filter(Boolean).join(" ") || (r.telegram_username ? `@${r.telegram_username}` : null) || r.email || `Person #${r.id}`;

const where = (p: Places) => [p.discord && "the Discord server", p.channel && "the Telegram group"].filter(Boolean).join(" and ") || "the community";
const BODY: Record<VipAction, (p: Places) => string> = {
  kick: (p) =>
    `They’ll be removed from ${where(p)} (wherever they are) and told on Telegram. Their community access is reset, so they can rejoin by checking their broker account again (website or community bot), as long as they meet the join requirements.`,
  ban: (p) => `They’ll be removed from ${where(p)} and can’t join either place again, or get new join links, until you allow them.`,
  allow: () => "Lifts their kick or ban so they can check their broker account again and rejoin.",
};

function PlaceStatus({ status }: { status: string | null }) {
  if (!status) return <span className="text-xs text-muted">Not joined</span>;
  return <StatusPill status={status} />;
}

export default function MembersTable({ rows, places, canManage }: { rows: MemberRow[]; places: Places; canManage: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{ action: VipAction; ids: string[] } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const cols = ["2.25rem", "minmax(13rem,1.6fr)", places.discord && "minmax(10rem,1.1fr)", places.channel && "8.5rem", "minmax(11rem,1.2fr)", "minmax(8rem,0.9fr)", "8rem", "2.5rem"]
    .filter(Boolean)
    .join(" ");
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function confirm(reason: string) {
    if (!dialog) return;
    const s = await runVipAction({ action: dialog.action, personIds: dialog.ids, reason, onProgress: (done, total) => setProgress({ done, total }) });
    setProgress(null);
    setBanner(summarize(dialog.action, s));
    setDialog(null);
    setSelected(new Set());
    router.refresh();
  }

  const head = ["", "Person", places.discord && "Discord", places.channel && "Telegram", "Broker account", "Activity", "Access", ""].filter((h) => h !== false) as string[];

  return (
    <div>
      {banner && (
        <div className={cn("mx-5 mt-4 flex items-start justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium", banner.ok ? "bg-gain-soft text-gain" : "bg-loss-soft text-loss")} role="status">
          <span>{banner.text}</span>
          <button type="button" className="shrink-0 text-xs underline" onClick={() => setBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      {selected.size > 0 && (
        <div className="mx-5 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-sm">
          <span className="font-semibold text-accent-ink">
            {selected.size} selected
            <button type="button" onClick={() => setSelected(new Set())} className="ml-3 font-medium underline">
              Clear
            </button>
          </span>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setDialog({ action: "allow", ids: [...selected] })} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 font-semibold hover:border-ink">
                <RotateCcw className="size-4" aria-hidden /> Allow rejoin
              </button>
              <button type="button" onClick={() => setDialog({ action: "kick", ids: [...selected] })} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-loss/30 bg-white px-3.5 font-semibold text-loss hover:bg-loss-soft">
                <LogOut className="size-4" aria-hidden /> Kick
              </button>
              <button type="button" onClick={() => setDialog({ action: "ban", ids: [...selected] })} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-loss px-3.5 font-semibold text-white hover:bg-[#a82820]">
                <Ban className="size-4" aria-hidden /> Ban
              </button>
            </div>
          ) : (
            <span className="text-accent-ink">Your account can view members but not change them.</span>
          )}
        </div>
      )}

      <div className="mt-2 overflow-x-auto">
        <div className="min-w-[62rem]">
          <div className="grid items-center gap-4 border-b border-line px-5 py-2.5 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted" style={{ gridTemplateColumns: cols }}>
            {head.map((h, i) =>
              i === 0 ? (
                <input
                  key="all"
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={allOnPage}
                  onChange={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      for (const r of rows) {
                        if (allOnPage) next.delete(r.id);
                        else next.add(r.id);
                      }
                      return next;
                    })
                  }
                  className="size-4 accent-[var(--color-accent)]"
                />
              ) : (
                <span key={i}>{h}</span>
              ),
            )}
          </div>
          <div className="divide-y divide-line">
            {rows.map((r) => {
              const tgName = [r.telegram_first_name, r.telegram_last_name].filter(Boolean).join(" ");
              const removable = r.discord_status === "member" || r.channel_status === "member" || r.access_status === "active";
              const allowable = ["kicked", "banned"].includes(r.discord_status ?? "") || ["kicked", "banned"].includes(r.channel_status ?? "") || r.access_status === "banned";
              return (
                <div key={r.id} className={cn("grid items-center gap-4 px-5 py-3 text-sm transition-colors", selected.has(r.id) ? "bg-accent-soft/50" : "hover:bg-soft/60")} style={{ gridTemplateColumns: cols }}>
                  <input type="checkbox" aria-label={`Select ${name(r)}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="size-4 accent-[var(--color-accent)]" />
                  <div className="min-w-0">
                    <Link href={`/spaceship/people/${r.id}`} className="block truncate font-semibold hover:underline">
                      {name(r)}
                    </Link>
                    <div className="truncate text-xs text-muted">
                      {r.telegram_username ? `@${r.telegram_username}` : tgName || (r.telegram_id ? `TG ${r.telegram_id}` : "No Telegram")}
                      {r.phone ? ` · ${r.phone}` : ""}
                      {r.is_blocked ? " · blocked" : ""}
                    </div>
                  </div>
                  {places.discord && (
                    <div className="min-w-0">
                      {r.discord_user_id ? (
                        <>
                          <div className="flex items-center gap-2">
                            <a href={`https://discord.com/users/${r.discord_user_id}`} target="_blank" rel="noopener noreferrer" className="truncate font-medium hover:underline">
                              {r.discord_name || r.discord_username || r.discord_user_id}
                            </a>
                            {r.discord_status !== "member" && <PlaceStatus status={r.discord_status} />}
                          </div>
                          <div className="truncate text-xs text-muted" title={r.discord_reason ?? undefined}>
                            {r.discord_status === "member" ? `Joined ${day(r.discord_joined_at)}` : r.discord_reason || (r.discord_username ? `@${r.discord_username}` : "")}
                          </div>
                        </>
                      ) : (
                        <PlaceStatus status={null} />
                      )}
                    </div>
                  )}
                  {places.channel && (
                    <div title={r.channel_reason ?? undefined}>
                      <PlaceStatus status={r.channel_status} />
                    </div>
                  )}
                  <div className="min-w-0">
                    {r.account_ref ? (
                      <>
                        <div className="flex min-w-0 items-center gap-1.5">
                          {r.broker && <Badge tone={r.broker === "xm" ? "warn" : "accent"}>{r.broker === "xm" ? "XM" : "Elefin"}</Badge>}
                          <span className="truncate font-mono text-xs">{r.broker === "xm" ? `MT5 ${r.account_ref}` : r.account_ref}</span>
                        </div>
                        {r.external_client_id && <div className="text-xs text-muted">Client #{r.external_client_id}</div>}
                      </>
                    ) : (
                      <span className="text-xs text-muted">–</span>
                    )}
                  </div>
                  <div className="text-xs text-body">
                    {r.activity_from ? (
                      <>
                        <div className="tabular-nums">
                          {n2(r.lots)} lots{r.trades != null ? ` · ${n2(r.trades, 0)} trades` : ""}
                        </div>
                        <div className="text-muted">Last trade {day(r.last_trade_at)}</div>
                      </>
                    ) : (
                      <span className="text-muted">{r.broker === "xm" ? "Checked in cleanup" : "–"}</span>
                    )}
                  </div>
                  <div>
                    <StatusPill status={r.access_status ?? "none"} />
                    <div className="mt-0.5 text-xs text-muted">{r.access_status === "active" ? day(r.verified_at) : r.revoked_at ? day(r.revoked_at) : ""}</div>
                  </div>
                  <div className="flex justify-end">
                    <RowMenu label={`Actions for ${name(r)}`}>
                      <Link href={`/spaceship/people/${r.id}`} data-menu-close className={menuItemCls}>
                        <UserRound className="size-4 text-muted" aria-hidden /> Open person
                      </Link>
                      {r.telegram_username && (
                        <a href={`https://t.me/${r.telegram_username}`} target="_blank" rel="noopener noreferrer" data-menu-close className={menuItemCls}>
                          <Send className="size-4 text-muted" aria-hidden /> Open in Telegram
                        </a>
                      )}
                      {r.discord_user_id && (
                        <a href={`https://discord.com/users/${r.discord_user_id}`} target="_blank" rel="noopener noreferrer" data-menu-close className={menuItemCls}>
                          <MessageCircle className="size-4 text-muted" aria-hidden /> Discord profile <ExternalLink className="ml-auto size-3.5 text-muted" aria-hidden />
                        </a>
                      )}
                      {canManage && (
                        <>
                          <div className="my-1 h-px bg-line" />
                          {allowable && (
                            <button type="button" data-menu-close className={menuItemCls} onClick={() => setDialog({ action: "allow", ids: [r.id] })}>
                              <RotateCcw className="size-4 text-muted" aria-hidden /> Allow rejoin
                            </button>
                          )}
                          {removable && (
                            <button type="button" data-menu-close className={cn(menuItemCls, "text-loss hover:bg-loss-soft")} onClick={() => setDialog({ action: "kick", ids: [r.id] })}>
                              <LogOut className="size-4" aria-hidden /> Kick
                            </button>
                          )}
                          {r.access_status !== "banned" && (
                            <button type="button" data-menu-close className={cn(menuItemCls, "text-loss hover:bg-loss-soft")} onClick={() => setDialog({ action: "ban", ids: [r.id] })}>
                              <Ban className="size-4" aria-hidden /> Ban
                            </button>
                          )}
                        </>
                      )}
                    </RowMenu>
                  </div>
                </div>
              );
            })}
          </div>
          {rows.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted">No members match these filters.</p>}
        </div>
      </div>

      <ActionDialog
        action={dialog?.action ?? null}
        count={dialog?.ids.length ?? 0}
        body={dialog ? BODY[dialog.action](places) : ""}
        progress={progress}
        onClose={() => !progress && setDialog(null)}
        onConfirm={confirm}
      />
    </div>
  );
}
