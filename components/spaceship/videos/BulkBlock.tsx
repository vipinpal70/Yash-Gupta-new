"use client";

import { Ban, CheckCircle2, Info, Loader2, RotateCcw, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { applyBulkBlock, bulkBlockMembers, csMemberLeads, csSyncPage, elefinClientsPage, xmBatch } from "@/app/spaceship/(panel)/videos/client-actions";
import type { BrokerClient, BulkMember, CsLeadData } from "@/lib/videos/bulkTypes";
import { cn } from "../../ui";
import Dialog, { btn } from "./Dialog";

type Mode = "block" | "unblock";
type Broker = "elefin" | "xm" | "coinswitch";
type Phase = "rules" | "collecting" | "review" | "applying" | "done";
type Match = "all" | "any";
type XmData = { lastTradeAt: string | null; balanceOk: boolean | null };
type Change = { member: BulkMember; lastTradeAt: string | null; lastDepositAt?: string | null; balanceOk?: boolean | null; cs?: CsLeadData };

const XM_BATCH = 50;
const XM_MAX_DAYS = 365;
const BROKER_NAME: Record<Broker, string> = { elefin: "Elefin", xm: "XM", coinswitch: "CoinSwitch" };

const fmt = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, word: string) => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;
const parseDays = (v: string, max = Infinity) => {
  const n = Number(v);
  return v.trim() !== "" && Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : null;
};
const toMs = (iso: string) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) || iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
/** True when the date falls inside the last `days` days. No date on record never counts as recent. */
const within = (iso: string | null, days: number) => !!iso && toMs(iso) >= Date.now() - days * 86_400_000;
/** Complete unless NOT_STARTED, PENDING, *PROGRESS*, false / 0 / no / none, or empty (same rule as the server). */
const isDone = (s: string | null | undefined) => !!s?.trim() && !/^[[{]/.test(s.trim()) && !/NOT[_\s-]?STARTED|PENDING|PROGRESS|^(false|0|no|none)$/i.test(s.trim());
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : toMs(a) >= toMs(b) ? a : b);
const day = (iso: string | null) => (iso ? new Date(toMs(iso)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "never");

function ruleSummary(mode: Mode, broker: Broker, trade: number | null, deposit: number | null, balance: boolean, csDeposit: boolean, csTrade: boolean, match: Match) {
  const block = mode === "block";
  const parts: string[] = [];
  if (trade !== null)
    parts.push(broker === "coinswitch" ? `${block ? "no activity" : "active"} in the last ${trade} days` : `${block ? "hasn’t traded" : "traded"} in the last ${trade} days`);
  if (deposit !== null) parts.push(`${block ? "hasn’t deposited" : "deposited"} in the last ${deposit} days`);
  if (balance) parts.push(block ? "balance below XM’s threshold" : "balance at or above XM’s threshold");
  if (csDeposit) parts.push(block ? "hasn’t deposited yet" : "has deposited");
  if (csTrade) parts.push(block ? "hasn’t traded yet" : "has traded");
  return `${BROKER_NAME[broker]} members who ${parts.join(match === "all" ? " and " : " or ")}`;
}

/**
 * Bulk block (inactive members) or bulk unblock (blocked members who are active again).
 * Elefin: trade / deposit dates from the funded client list. XM: trades and balance from the XM partners API.
 * CoinSwitch: last activity and step statuses from the synced lead list.
 */
export default function BulkBlock({ mode }: { mode: Mode }) {
  const router = useRouter();
  const isBlock = mode === "block";
  const [open, setOpen] = useState(false);
  const [broker, setBroker] = useState<Broker>("elefin");
  const [xmEnabled, setXmEnabled] = useState(false);
  const [csEnabled, setCsEnabled] = useState(false);
  const [csLastSyncAt, setCsLastSyncAt] = useState<string | null>(null);
  const [csDepositRule, setCsDepositRule] = useState(false);
  const [csTradeRule, setCsTradeRule] = useState(false);
  const [csData, setCsData] = useState<Record<string, CsLeadData>>({});
  const [csUsingSaved, setCsUsingSaved] = useState(false);
  const [tradeDays, setTradeDays] = useState("");
  const [depositDays, setDepositDays] = useState("");
  const [balanceRule, setBalanceRule] = useState(false);
  const [match, setMatch] = useState<Match>(isBlock ? "all" : "any");
  const [phase, setPhase] = useState<Phase>("rules");
  const [progress, setProgress] = useState({ done: 0, of: 0, items: 0, totalItems: 0 });
  const [error, setError] = useState("");
  const [clients, setClients] = useState<BrokerClient[]>([]);
  const [xmData, setXmData] = useState<Record<string, XmData>>({});
  const [xmCollected, setXmCollected] = useState<{ days: number | null; balance: boolean } | null>(null);
  const [members, setMembers] = useState<BulkMember[] | null>(null);
  const [changedCount, setChangedCount] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const cancelRef = useRef(false);
  const resumeFrom = useRef(1);

  const isXm = broker === "xm";
  const isCs = broker === "coinswitch";
  const trade = parseDays(tradeDays, isXm ? XM_MAX_DAYS : Infinity);
  const deposit = isXm || isCs ? null : parseDays(depositDays);
  const balance = isXm && balanceRule;
  const csDeposit = isCs && csDepositRule;
  const csTrade = isCs && csTradeRule;
  const ruleCount = [trade !== null, deposit !== null, balance, csDeposit, csTrade].filter(Boolean).length;
  const hasRule = ruleCount > 0;

  const brokerMembers = useMemo(() => (members ?? []).filter((m) => m.broker === broker), [members, broker]);
  const blockedHere = brokerMembers.filter((m) => m.blocked).length;
  const targets = useMemo(() => (isBlock ? brokerMembers : brokerMembers.filter((m) => m.blocked)), [isBlock, brokerMembers]);
  const nothingToCheck = members !== null && targets.length === 0;

  useEffect(() => {
    if (!open || members !== null) return;
    bulkBlockMembers().then((r) => {
      if (!r.ok) return setError(r.message);
      setMembers(r.members);
      setXmEnabled(r.xmEnabled);
      setCsEnabled(r.csEnabled);
      setCsLastSyncAt(r.csLastSyncAt);
    });
  }, [open, members]);

  function clearCollected() {
    setPhase("rules");
    setError("");
    setClients([]);
    setXmData({});
    setXmCollected(null);
    setCsData({});
    setCsUsingSaved(false);
    setConfirming(false);
    setProgress({ done: 0, of: 0, items: 0, totalItems: 0 });
    resumeFrom.current = 1;
  }

  function switchBroker(b: Broker) {
    if (b === broker || phase === "collecting" || phase === "applying") return;
    setBroker(b);
    clearCollected();
  }

  function close() {
    if (phase === "applying") return;
    if (phase === "collecting") cancelRef.current = true;
    clearCollected();
    setMembers(null);
    setOpen(false);
  }

  async function collect() {
    if (!hasRule || nothingToCheck) return;
    cancelRef.current = false;
    setError("");
    setPhase("collecting");
    try {
      if (isXm) await collectXm();
      else if (isCs) await collectCs();
      else await collectElefin();
      if (!cancelRef.current) setPhase("review");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function collectElefin() {
    let page = resumeFrom.current;
    let lastPage = Math.max(page, progress.of || page);
    while (page <= lastPage) {
      if (cancelRef.current) return;
      const r = await elefinClientsPage(page);
      if (!r.ok) throw new Error(r.message);
      lastPage = r.lastPage;
      setClients((list) => [...list, ...r.clients]);
      const p = page;
      setProgress((x) => ({ done: p, of: lastPage, items: x.items + r.clients.length, totalItems: r.total }));
      page++;
      resumeFrom.current = page;
    }
  }

  async function collectXm() {
    const ids = targets.map((m) => m.accountId!).filter(Boolean);
    const batches = Math.ceil(ids.length / XM_BATCH);
    if (resumeFrom.current === 1) {
      setXmData({});
      setProgress({ done: 0, of: batches, items: 0, totalItems: ids.length });
    }
    for (let b = resumeFrom.current; b <= batches; b++) {
      if (cancelRef.current) return;
      const chunk = ids.slice((b - 1) * XM_BATCH, b * XM_BATCH);
      const r = await xmBatch(chunk, trade, balance);
      if (!r.ok) throw new Error(r.message);
      setXmData((d) => {
        const next = { ...d };
        for (const id of chunk) next[id] = { lastTradeAt: r.lastTradeAt?.[id] ?? null, balanceOk: r.balance ? (r.balance[id] ?? null) : null };
        return next;
      });
      setProgress({ done: b, of: batches, items: Math.min(b * XM_BATCH, ids.length), totalItems: ids.length });
      resumeFrom.current = b + 1;
    }
    setXmCollected({ days: trade, balance });
  }

  async function collectCs() {
    let page = resumeFrom.current - 1;
    let totalPages = Math.max(page + 1, progress.of || page + 1);
    while (page < totalPages) {
      if (cancelRef.current) return;
      const r = await csSyncPage(page);
      if (!r.ok) throw new Error(r.message);
      totalPages = r.totalPages;
      page++;
      resumeFrom.current = page + 1;
      const p = page;
      setProgress((x) => ({ done: p, of: totalPages, items: x.items + r.count, totalItems: r.totalLeads }));
    }
    await loadCsLeads();
  }

  async function loadCsLeads() {
    const r = await csMemberLeads();
    if (!r.ok) throw new Error(r.message);
    setCsData(r.leads);
  }

  /** When CoinSwitch can't be reached (e.g. expired partner login), carry on with the lead list already saved. */
  async function useSavedLeads() {
    try {
      await loadCsLeads();
      setCsUsingSaved(true);
      setError("");
      setPhase("review");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const xmStale =
    isXm && phase === "review" && xmCollected !== null && ((trade !== null && (xmCollected.days === null || trade > xmCollected.days)) || (balance && !xmCollected.balance));

  // Classify members by the current rules. Runs live, so editing the rules on the review step recounts instantly.
  const result = useMemo(() => {
    const toChange: Change[] = [];
    let unchanged = 0;
    let alreadyBlocked = 0;
    let notRegistered = 0;
    let notInBrokerList = 0;
    const combine = (checks: boolean[]) => checks.length > 0 && (match === "all" ? checks.every(Boolean) : checks.some(Boolean));

    if (isCs) {
      for (const m of targets) {
        const d = csData[m.accountId ?? ""];
        if (!d) {
          notInBrokerList++;
          continue;
        }
        const checks: boolean[] = [];
        if (trade !== null) checks.push(isBlock ? !within(d.lastActivityAt, trade) : within(d.lastActivityAt, trade));
        if (csDeposit) checks.push(isBlock ? !isDone(d.deposit) : isDone(d.deposit));
        if (csTrade) checks.push(isBlock ? !isDone(d.trade) : isDone(d.trade));
        if (!combine(checks)) unchanged++;
        else if (isBlock && m.blocked) alreadyBlocked++;
        else toChange.push({ member: m, lastTradeAt: d.lastActivityAt, cs: d });
      }
      return { toChange, unchanged, alreadyBlocked, notRegistered, notInBrokerList, checked: targets.length };
    }

    if (isXm) {
      for (const m of targets) {
        const d = xmData[m.accountId ?? ""] ?? { lastTradeAt: null, balanceOk: null };
        const checks: boolean[] = [];
        if (trade !== null) checks.push(isBlock ? !within(d.lastTradeAt, trade) : within(d.lastTradeAt, trade));
        // An unknown balance (XM didn't return the account) never counts as a match.
        if (balance) checks.push(d.balanceOk === null ? false : isBlock ? !d.balanceOk : d.balanceOk);
        if (!combine(checks)) unchanged++;
        else if (isBlock && m.blocked) alreadyBlocked++;
        else toChange.push({ member: m, lastTradeAt: d.lastTradeAt, balanceOk: d.balanceOk });
      }
      return { toChange, unchanged, alreadyBlocked, notRegistered, notInBrokerList, checked: targets.length };
    }

    // Elefin: one record per email, using the most recent trade / deposit across duplicate client records.
    const byEmail = new Map<string, BrokerClient>();
    for (const c of clients) {
      if (!c.email) continue;
      const prev = byEmail.get(c.email);
      byEmail.set(c.email, prev ? { ...prev, lastTradeAt: later(prev.lastTradeAt, c.lastTradeAt), lastDepositAt: later(prev.lastDepositAt, c.lastDepositAt) } : c);
    }
    const matches = (c: BrokerClient) => {
      const checks: boolean[] = [];
      if (trade !== null) checks.push(isBlock ? !within(c.lastTradeAt, trade) : within(c.lastTradeAt, trade));
      if (deposit !== null) checks.push(isBlock ? !within(c.lastDepositAt, deposit) : within(c.lastDepositAt, deposit));
      return combine(checks);
    };
    if (isBlock) {
      const memberByEmail = new Map(brokerMembers.map((m) => [m.email, m]));
      for (const c of byEmail.values()) {
        const m = memberByEmail.get(c.email);
        if (!m) notRegistered++;
        else if (!matches(c)) unchanged++;
        else if (m.blocked) alreadyBlocked++;
        else toChange.push({ member: m, lastTradeAt: c.lastTradeAt, lastDepositAt: c.lastDepositAt });
      }
      notInBrokerList = brokerMembers.filter((m) => !byEmail.has(m.email)).length;
    } else {
      for (const m of targets) {
        const c = byEmail.get(m.email);
        if (!c) notInBrokerList++;
        else if (matches(c)) toChange.push({ member: m, lastTradeAt: c.lastTradeAt, lastDepositAt: c.lastDepositAt });
        else unchanged++;
      }
    }
    return { toChange, unchanged, alreadyBlocked, notRegistered, notInBrokerList, checked: byEmail.size };
  }, [isXm, isCs, xmData, csData, targets, brokerMembers, clients, trade, deposit, balance, csDeposit, csTrade, match, isBlock]);

  const summary = ruleSummary(mode, broker, trade, deposit, balance, csDeposit, csTrade, match);

  async function apply() {
    setConfirming(false);
    setPhase("applying");
    const r = await applyBulkBlock(
      result.toChange.map((x) => x.member.id),
      mode,
      summary,
    );
    if (!r.ok) {
      setError(r.message);
      setPhase("review");
      return;
    }
    setChangedCount(r.changed);
    setPhase("done");
    router.refresh();
  }

  const pct = progress.of ? Math.round((progress.done / progress.of) * 100) : 0;
  const verb = isBlock ? "Block" : "Unblock";
  const busy = phase === "collecting" || phase === "applying";
  const enabledBrokers = (["elefin", "xm", "coinswitch"] as const).filter((b) => b === "elefin" || (b === "xm" && xmEnabled) || (b === "coinswitch" && csEnabled));

  const toggleRow = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label key={label} className="flex items-center gap-3 rounded-2xl border border-line px-4 py-2.5">
      <span className="flex-1 text-sm">{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} disabled={busy} className="size-4 accent-[#f7931a]" />
    </label>
  );
  const dayRow = (label: string, value: string, set: (v: string) => void, max?: number) => (
    <label key={label} className="flex items-center gap-3 rounded-2xl border border-line px-4 py-2">
      <span className="flex-1 text-sm">{label}</span>
      <input
        type="number"
        min={1}
        max={max}
        placeholder="Off"
        value={value}
        onChange={(e) => set(e.target.value)}
        disabled={busy}
        className="h-9 w-24 rounded-xl border border-line bg-white px-3 text-right text-sm outline-none focus:border-ink"
      />
      <span className="w-8 text-sm text-muted">days</span>
    </label>
  );

  const stats = isBlock
    ? [
        { label: "Will be blocked", value: result.toChange.length, cls: "text-loss" },
        { label: "Safe (active)", value: result.unchanged, cls: "text-gain" },
        isCs
          ? { label: "Not in CoinSwitch leads", value: result.notInBrokerList, cls: "text-body" }
          : isXm
            ? { label: "XM members checked", value: result.checked, cls: "text-body" }
            : { label: "Not registered here", value: result.notRegistered, cls: "text-body" },
        { label: "Already blocked", value: result.alreadyBlocked, cls: "text-body" },
      ]
    : [
        { label: "Will be unblocked", value: result.toChange.length, cls: "text-gain" },
        { label: "Stay blocked", value: result.unchanged, cls: "text-loss" },
        isXm ? { label: "Blocked XM members", value: blockedHere, cls: "text-body" } : { label: `Not in ${BROKER_NAME[broker]} ${isCs ? "leads" : "list"}`, value: result.notInBrokerList, cls: "text-body" },
        { label: "Blocked in total", value: (members ?? []).filter((m) => m.blocked).length, cls: "text-body" },
      ];

  const notice = (content: React.ReactNode) => (
    <div className="flex items-start gap-2 rounded-2xl bg-info-soft px-4 py-3 text-sm text-info">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{content}</div>
    </div>
  );

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={isBlock ? btn.dangerOutline : btn.outline}>
        {isBlock ? <Ban className="size-4" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />} Bulk {mode}
      </button>
      <Dialog
        open={open}
        onClose={close}
        title={isBlock ? "Bulk block inactive members" : "Bulk unblock active members"}
        sub={isBlock ? "Blocks videos access for members who have gone inactive at their broker." : "Unblocks blocked members who are active at their broker again."}
        wide
        footer={
          phase === "rules" ? (
            <>
              <button type="button" className={btn.outline} onClick={close}>
                {nothingToCheck ? "Close" : "Cancel"}
              </button>
              {!nothingToCheck && (
                <button type="button" className={btn.dark} onClick={collect} disabled={!hasRule || members === null}>
                  Collect data from {BROKER_NAME[broker]}
                </button>
              )}
            </>
          ) : phase === "collecting" ? (
            <>
              <button type="button" className={btn.outline} onClick={close}>
                Cancel
              </button>
              {error && isCs && (
                <button type="button" className={btn.outline} onClick={useSavedLeads}>
                  Continue with saved lead list
                </button>
              )}
              {error && (
                <button type="button" className={btn.dark} onClick={collect}>
                  <RotateCcw className="size-4" aria-hidden /> Retry from {isXm ? "batch" : "page"} {isCs ? resumeFrom.current - 1 : resumeFrom.current}
                </button>
              )}
            </>
          ) : phase === "review" || phase === "applying" ? (
            <>
              <button type="button" className={btn.outline} onClick={confirming ? () => setConfirming(false) : close} disabled={phase === "applying"}>
                {confirming ? "Back" : "Cancel"}
              </button>
              {xmStale ? (
                <button
                  type="button"
                  className={btn.dark}
                  onClick={() => {
                    resumeFrom.current = 1;
                    void collect();
                  }}
                >
                  <RotateCcw className="size-4" aria-hidden /> Collect again
                </button>
              ) : confirming ? (
                <button type="button" className={isBlock ? btn.danger : btn.primary} onClick={apply}>
                  Yes, {verb.toLowerCase()} {plural(result.toChange.length, "member")}
                </button>
              ) : (
                <button type="button" className={isBlock ? btn.danger : btn.primary} onClick={() => setConfirming(true)} disabled={!hasRule || result.toChange.length === 0 || phase === "applying"}>
                  {phase === "applying" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : isBlock ? <Ban className="size-4" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
                  {verb} {plural(result.toChange.length, "member")}
                </button>
              )}
            </>
          ) : (
            <button type="button" className={btn.dark} onClick={close}>
              Close
            </button>
          )
        }
      >
        <div className="grid gap-4">
          {enabledBrokers.length > 1 && (
            <div className="flex gap-1 self-start rounded-xl bg-soft p-1 text-sm">
              {enabledBrokers.map((b) => (
                <button
                  key={b}
                  type="button"
                  disabled={busy}
                  onClick={() => switchBroker(b)}
                  className={cn("rounded-lg px-3 py-1.5 font-medium", broker === b ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}
                >
                  {BROKER_NAME[b]}
                </button>
              ))}
            </div>
          )}

          {members === null && !error ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Loading members
            </div>
          ) : nothingToCheck ? (
            notice(isBlock ? `There are no ${BROKER_NAME[broker]} members yet.` : `No ${BROKER_NAME[broker]} members are blocked, so there’s nobody to unblock.`)
          ) : phase === "done" ? (
            <div className="flex items-start gap-2 rounded-2xl bg-gain-soft px-4 py-3 text-sm text-gain">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> {plural(changedCount, "member")} {isBlock ? "blocked" : "unblocked"}. Every change is in the Activity log.
            </div>
          ) : (
            <>
              {(phase === "rules" || phase === "review") && (
                <div className="grid gap-2">
                  {dayRow(isCs ? (isBlock ? "No activity in the last" : "Active in the last") : isBlock ? "Hasn’t traded in the last" : "Traded in the last", tradeDays, setTradeDays, isXm ? XM_MAX_DAYS : undefined)}
                  {isCs ? (
                    <>
                      {toggleRow(isBlock ? "Hasn’t deposited yet" : "Has deposited", csDepositRule, setCsDepositRule)}
                      {toggleRow(isBlock ? "Hasn’t traded yet" : "Has traded", csTradeRule, setCsTradeRule)}
                    </>
                  ) : isXm ? (
                    toggleRow(isBlock ? "Balance is below XM’s threshold" : "Balance is at or above XM’s threshold", balanceRule, setBalanceRule)
                  ) : (
                    dayRow(isBlock ? "Hasn’t deposited in the last" : "Deposited in the last", depositDays, setDepositDays)
                  )}
                  {ruleCount >= 2 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line px-4 py-2.5">
                      <span className="text-sm">{verb} a member when</span>
                      <div className="flex gap-1 rounded-xl bg-soft p-1 text-xs">
                        {(
                          [
                            ["all", ruleCount > 2 ? "All rules match" : "Both rules match"],
                            ["any", ruleCount > 2 ? "Any rule matches" : "Either rule matches"],
                          ] as const
                        ).map(([k, l]) => (
                          <button key={k} type="button" onClick={() => setMatch(k)} className={cn("rounded-lg px-2.5 py-1 font-semibold", match === k ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>
                            {l}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <p className="text-xs leading-relaxed text-muted">
                    {isCs
                      ? `Leave the days empty or a switch off to skip that rule. At least one rule is required. CoinSwitch only shares the last activity date and step statuses. ${csLastSyncAt ? `Lead list last synced ${day(csLastSyncAt)}.` : "The lead list hasn’t been synced yet."}`
                      : isXm
                        ? `Leave the days empty or the balance rule off to skip it. At least one rule is required. Trading is checked over up to ${XM_MAX_DAYS} days. XM doesn’t share deposit history.`
                        : `Leave a rule empty to skip it. At least one rule is required. ${isBlock ? "Members with no trade or deposit on record count as inactive." : "Members with no trade or deposit on record don’t meet that rule."}`}
                  </p>
                </div>
              )}

              {phase === "collecting" && (
                <div className="grid gap-2">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="font-medium">
                      {isXm ? "Checking XM accounts" : isCs ? "Refreshing the CoinSwitch lead list" : "Loading Elefin’s funded clients"}
                      {!error && <Loader2 className="ml-2 inline size-3.5 animate-spin" aria-hidden />}
                    </span>
                    <span className="tabular-nums text-muted">
                      {fmt(progress.items)}
                      {progress.totalItems ? ` of ${fmt(progress.totalItems)}` : ""} · {pct}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-soft">
                    <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}

              {(phase === "review" || phase === "applying") && (
                <>
                  {xmStale && notice("The rules now need more XM data than was collected. Collect again to recount.")}
                  {csUsingSaved && notice(`Using the saved CoinSwitch lead list${csLastSyncAt ? ` from ${day(csLastSyncAt)}` : ""}, because CoinSwitch couldn’t be reached.`)}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {stats.map((s) => (
                      <div key={s.label} className="rounded-2xl bg-soft px-4 py-3">
                        <div className="text-xs text-muted">{s.label}</div>
                        <div className={cn("font-display text-2xl font-bold tabular-nums", s.cls)}>{fmt(s.value)}</div>
                      </div>
                    ))}
                  </div>
                  {result.toChange.length > 0 ? (
                    <div className="overflow-hidden rounded-2xl border border-line">
                      <div className="border-b border-line bg-soft px-4 py-2 text-xs font-semibold text-muted">
                        {isBlock ? "Will be blocked" : "Will be unblocked"} · {summary}
                      </div>
                      <ul className="max-h-56 divide-y divide-line overflow-y-auto">
                        {result.toChange.slice(0, 300).map((c) => (
                          <li key={c.member.id} className="flex items-center justify-between gap-3 px-4 py-2 text-xs">
                            <span className="min-w-0 truncate font-medium">{c.member.label}</span>
                            <span className="shrink-0 text-muted">
                              {isCs ? `last activity ${day(c.lastTradeAt)}` : `last trade ${day(c.lastTradeAt)}`}
                              {c.lastDepositAt !== undefined && ` · last deposit ${day(c.lastDepositAt ?? null)}`}
                              {c.balanceOk != null && ` · balance ${c.balanceOk ? "above" : "below"}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {result.toChange.length > 300 && <p className="border-t border-line px-4 py-2 text-xs text-muted">…and {fmt(result.toChange.length - 300)} more.</p>}
                    </div>
                  ) : (
                    notice(isBlock ? "Nobody matches these rules, so nobody will be blocked." : "No blocked member meets these rules yet.")
                  )}
                  {confirming && (
                    <div className={cn("rounded-2xl px-4 py-3 text-sm", isBlock ? "bg-loss-soft text-loss" : "bg-gain-soft text-gain")}>
                      {verb} {plural(result.toChange.length, "member")}? {isBlock ? "Blocked members can’t verify or receive videos until you unblock them." : "They’ll be able to verify and request videos again."}{" "}
                      {plural(result.unchanged, "member")} will {isBlock ? "stay active" : "stay blocked"}.
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {error && <p className="rounded-2xl bg-loss-soft px-4 py-3 text-sm text-loss">{error}</p>}
        </div>
      </Dialog>
    </>
  );
}
