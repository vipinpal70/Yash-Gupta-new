"use client";

import { Loader2, LogOut, PartyPopper, Search, UserMinus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { InactiveMember } from "@/lib/vip/cleanup";
import { inputCls, Panel, Tile } from "../kit";
import { Badge, cn } from "../../ui";
import ActionDialog from "./ActionDialog";
import { runVipAction, summarize } from "./runActions";

type Broker = "elefin" | "xm";
const LABEL: Record<Broker, string> = { elefin: "Elefin", xm: "XM" };
const PRESETS = [7, 14, 30, 60, 90];
const MAX_DAYS: Record<Broker, number> = { elefin: 3650, xm: 365 };

type Result = {
  broker: Broker;
  days: number;
  checked: number;
  members: InactiveMember[];
  syncedAt?: string;
  clientsSynced?: number;
  checkedAt?: string;
};

const utc = (v: string) => new Date(v.includes("T") ? v : v.replace(" ", "T") + "Z");
const day = (v: string | null) => (v ? utc(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–");
const when = (v: string) => utc(v).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
const n2 = (v: number | null, d = 2) => (v == null ? "–" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d }));
const personName = (m: InactiveMember) =>
  m.full_name || [m.telegram_first_name, m.telegram_last_name].filter(Boolean).join(" ") || (m.telegram_username ? `@${m.telegram_username}` : null) || m.discord_username || m.account_ref;

function LastTrade({ m, xm }: { m: InactiveMember; xm: boolean }) {
  if (m.missing) return <Badge tone="loss">Not in Elefin</Badge>;
  // XM only tells us about trades inside the period we asked for.
  if (!m.last_trade_at) return <Badge tone="warn">{xm ? "No trades in period" : "Never traded"}</Badge>;
  const ago = Math.floor((Date.now() - utc(m.last_trade_at).getTime()) / 86_400_000);
  return (
    <span>
      {day(m.last_trade_at)} <span className="text-xs text-muted">({ago}d ago)</span>
    </span>
  );
}

export default function CleanupView({ brokers, canKick, lastSync }: { brokers: Broker[]; canKick: boolean; lastSync: string | null }) {
  const [broker, setBroker] = useState<Broker>(brokers[0] ?? "elefin");
  const [days, setDays] = useState("30");
  const [includeMissing, setIncludeMissing] = useState(false);
  const [includeLowBalance, setIncludeLowBalance] = useState(false);
  const [searching, setSearching] = useState<{ done: number; total: number; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const label = LABEL[broker];
  const xm = result?.broker === "xm";

  async function find(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBanner(null);
    setSearching({ done: 0, total: 1, label: "Starting" });
    try {
      const res = await fetch("/api/spaceship/vip/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ broker, days: Number(days), includeMissing, includeLowBalance }),
      });
      if (res.status === 401) return window.location.assign("/spaceship/login");
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(data?.message ?? "Search failed.");
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let got = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const msg = JSON.parse(line) as { type: string; message?: string; done?: number; total?: number; label?: string } & Result;
          if (msg.type === "progress") setSearching({ done: msg.done ?? 0, total: msg.total ?? 1, label: msg.label ?? "Working" });
          else if (msg.type === "error") {
            got = true;
            setError(msg.message ?? "Search failed.");
          } else if (msg.type === "result") {
            got = true;
            setResult(msg);
            setSelected(new Set(msg.members.map((m) => m.key)));
          }
        }
      }
      if (!got) setError("The search stopped without an answer. Try again.");
    } catch (err) {
      setError(`Search failed: ${(err as Error).message}`);
    } finally {
      setSearching(null);
    }
  }

  function switchBroker(id: Broker) {
    if (id === broker || searching || progress) return;
    setBroker(id);
    setResult(null);
    setError(null);
    setSelected(new Set());
    if (Number(days) > MAX_DAYS[id]) setDays(String(MAX_DAYS[id]));
  }

  async function kick(reason: string) {
    if (!result) return;
    const chosen = result.members.filter((m) => selected.has(m.key) && m.person_id);
    const ids = [...new Set(chosen.map((m) => String(m.person_id)))];
    const s = await runVipAction({ action: "kick", personIds: ids, reason, source: "cleanup", onProgress: (done, total) => setProgress({ done, total }) });
    setProgress(null);
    setDialog(false);
    setBanner(summarize("kick", s));
    // Drop people who were removed everywhere they were.
    const gone = new Set(s.results.filter((r) => !r.failed.length).map((r) => r.personId));
    setResult((r) => (r ? { ...r, members: r.members.filter((m) => !(m.person_id && gone.has(String(m.person_id)))) } : r));
    setSelected(new Set());
  }

  const toggle = (k: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const all = !!result && result.members.length > 0 && result.members.every((m) => selected.has(m.key));
  const COLS = "2.25rem minmax(12rem,1.4fr) 7.5rem minmax(11rem,1.2fr) minmax(9rem,1fr) minmax(9rem,1fr)";

  return (
    <div className="grid gap-6">
      {brokers.length > 1 && (
        <div className="flex w-fit gap-1 rounded-xl bg-white p-1 text-sm ring-1 ring-line" role="tablist" aria-label="Broker">
          {brokers.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === broker}
              onClick={() => switchBroker(id)}
              className={cn("rounded-lg px-4 py-1.5 font-medium", id === broker ? "bg-ink text-white" : "text-muted hover:text-ink")}
            >
              {LABEL[id]}
            </button>
          ))}
        </div>
      )}

      <Panel title={`Find inactive ${label} members`} sub={broker === "xm" ? `Checks everyone who joined with an XM account against XM’s trade history (up to ${MAX_DAYS.xm} days).` : `Downloads the whole Elefin client list, then checks everyone who joined with Elefin.${lastSync ? ` Last download: ${when(lastSync)}.` : ""}`}>
        <form onSubmit={find} className="grid gap-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <span className="text-sm font-medium">No trades in the last</span>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 rounded-xl bg-soft p-1" role="group" aria-label="Quick periods">
                {PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={Number(days) === d}
                    onClick={() => setDays(String(d))}
                    className={cn("rounded-lg px-3 py-1.5 text-sm font-medium tabular-nums", Number(days) === d ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}
                  >
                    {d}d
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input type="number" min={1} max={MAX_DAYS[broker]} step={1} required value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days without a trade" className={`${inputCls} w-24`} />
                <span className="text-sm text-muted">days</span>
              </div>
            </div>
          </div>
          <label className="flex items-start gap-3 text-sm">
            {broker === "xm" ? (
              <>
                <input type="checkbox" checked={includeLowBalance} onChange={(e) => setIncludeLowBalance(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
                <span>
                  Also include low balance <span className="block text-xs text-muted">XM’s balance indicator: below the threshold agreed with XM.</span>
                </span>
              </>
            ) : (
              <>
                <input type="checkbox" checked={includeMissing} onChange={(e) => setIncludeMissing(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
                <span>
                  Include people no longer in Elefin <span className="block text-xs text-muted">Their Elefin account was closed or is no longer under your partner link.</span>
                </span>
              </>
            )}
          </label>
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <button type="submit" disabled={!!searching} className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-[#1f2a3d] disabled:opacity-60">
              {searching ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
              {searching ? `Checking ${label}…` : "Find inactive"}
            </button>
            <span className="text-xs text-muted">Nobody is removed until you review the list and confirm.</span>
          </div>
          {searching && (
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-soft">
                <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.max(4, Math.round((searching.done / Math.max(1, searching.total)) * 100))}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-muted">
                {searching.label}
                {searching.total > 1 ? ` · ${searching.done} of ${searching.total}` : ""}… this can take up to a minute.
              </p>
            </div>
          )}
        </form>
      </Panel>

      {error && (
        <div role="alert" className="rounded-2xl bg-loss-soft px-4 py-3 text-sm font-medium text-loss">
          {error}
        </div>
      )}
      {banner && (
        <div role="status" className={cn("rounded-2xl px-4 py-3 text-sm font-medium", banner.ok ? "bg-gain-soft text-gain" : "bg-loss-soft text-loss")}>
          {banner.text}
        </div>
      )}

      {!result && !searching && !error && (
        <div className="flex items-center gap-3 rounded-3xl border border-dashed border-line bg-white px-6 py-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-soft text-muted">
            <UserMinus className="size-5" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold">No search yet</p>
            <p className="text-sm text-muted">Pick a period and click “Find inactive”. You’ll review the list before anyone is kicked.</p>
          </div>
        </div>
      )}

      {result && (
        <Panel
          title="Results"
          sub={`${LABEL[result.broker]} members with no trades in the last ${result.days} days${xm && includeLowBalance ? ", or a low balance" : ""} (never-traded people included).`}
          right={
            result.members.length > 0 &&
            (canKick ? (
              <button
                type="button"
                disabled={!selected.size}
                onClick={() => setDialog(true)}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-loss px-4 text-sm font-semibold text-white hover:bg-[#a82820] disabled:opacity-50"
              >
                <LogOut className="size-4" aria-hidden /> Kick {selected.size} selected
              </button>
            ) : (
              <span className="inline-flex items-center rounded-full bg-soft px-2.5 py-1 text-xs font-semibold text-muted">View only</span>
            ))
          }
          className="[&>div:last-child]:p-0"
        >
          <div className="grid gap-3 border-b border-line p-5 sm:grid-cols-3">
            <Tile label="Inactive" value={result.members.length.toLocaleString("en-US")} hint={`out of ${result.checked.toLocaleString("en-US")} checked`} />
            <Tile label="Selected to kick" value={selected.size.toLocaleString("en-US")} hint="Untick anyone you want to keep" />
            {result.broker === "xm" ? (
              <Tile label="XM data" value={result.checked.toLocaleString("en-US")} hint={`accounts, checked ${result.checkedAt ? when(result.checkedAt) : ""}`} />
            ) : (
              <Tile label="Elefin data" value={(result.clientsSynced ?? 0).toLocaleString("en-US")} hint={`clients, downloaded ${result.syncedAt ? when(result.syncedAt) : ""}`} />
            )}
          </div>

          {result.members.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <PartyPopper className="mx-auto size-8 text-accent" aria-hidden />
              <p className="mt-2 text-sm font-semibold">{result.checked === 0 ? "Nobody to check yet" : "Everyone is active"}</p>
              <p className="mt-1 text-sm text-muted">
                {result.checked === 0
                  ? `People appear here once they verify with ${LABEL[result.broker]} and join the Discord server or Telegram group.`
                  : `Everyone who joined with ${LABEL[result.broker]} has traded in the last ${result.days} days.`}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[54rem]">
                <div className="grid items-center gap-4 border-b border-line px-5 py-2.5 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted" style={{ gridTemplateColumns: COLS }}>
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={all}
                    onChange={() => setSelected(all ? new Set() : new Set(result.members.map((m) => m.key)))}
                    className="size-4 accent-[var(--color-accent)]"
                  />
                  <span>Person</span>
                  <span>In</span>
                  <span>{xm ? "XM account" : "Elefin"}</span>
                  <span>Last trade</span>
                  <span>Totals</span>
                </div>
                <div className="divide-y divide-line">
                  {result.members.map((m) => (
                    <div key={m.key} className={cn("grid items-center gap-4 px-5 py-3 text-sm", selected.has(m.key) ? "bg-accent-soft/50" : "hover:bg-soft/60")} style={{ gridTemplateColumns: COLS }}>
                      <input type="checkbox" aria-label={`Select ${personName(m)}`} checked={selected.has(m.key)} onChange={() => toggle(m.key)} className="size-4 accent-[var(--color-accent)]" />
                      <div className="min-w-0">
                        {m.person_id ? (
                          <Link href={`/spaceship/people/${m.person_id}`} className="block truncate font-semibold hover:underline">
                            {personName(m)}
                          </Link>
                        ) : (
                          <span className="block truncate font-semibold">{personName(m)}</span>
                        )}
                        <div className="truncate text-xs text-muted">
                          {m.telegram_username ? `@${m.telegram_username}` : m.telegram_id ? `TG ${m.telegram_id}` : ""}
                          {m.discord_username ? ` · Discord @${m.discord_username}` : ""}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {m.in_discord && <Badge tone="accent">Discord</Badge>}
                        {m.in_channel && <Badge>Telegram</Badge>}
                      </div>
                      <div className="min-w-0">
                        {xm ? (
                          <span className="font-mono text-xs">MT5 {m.account_ref}</span>
                        ) : (
                          <>
                            <div className="truncate">{m.account_ref}</div>
                            {m.external_client_id && <div className="text-xs text-muted">Client #{m.external_client_id}</div>}
                          </>
                        )}
                      </div>
                      <div>
                        <LastTrade m={m} xm={xm} />
                      </div>
                      <div className="text-xs text-body">
                        {m.missing ? (
                          "–"
                        ) : (
                          <>
                            <div className="tabular-nums">
                              {n2(m.lots)} lots · {n2(m.trades, 0)} trades
                            </div>
                            {xm ? (
                              m.balance_ok !== null && <div className={m.balance_ok ? "text-muted" : "text-loss"}>Balance {m.balance_ok ? "above" : "below"} threshold</div>
                            ) : (
                              <div className="text-muted">
                                Bal {n2(m.balance)} · Dep {n2(m.deposits)}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Panel>
      )}

      <ActionDialog
        action={dialog ? "kick" : null}
        count={result ? new Set(result.members.filter((m) => selected.has(m.key) && m.person_id).map((m) => String(m.person_id))).size : 0}
        defaultReason={result ? `No trades in the last ${result.days} days` : ""}
        body={`They’ll be removed from the Discord server and/or the Telegram group (wherever they are) and told on Telegram. They can rejoin by verifying their ${result ? LABEL[result.broker] : ""} account again, as long as they meet the join requirements.`}
        progress={progress}
        onClose={() => !progress && setDialog(false)}
        onConfirm={kick}
      />
    </div>
  );
}
