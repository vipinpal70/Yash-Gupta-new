"use client";

import { AlertTriangle, CheckCircle2, Loader2, Send, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { broadcastBatch, broadcastFinish, broadcastPlan, broadcastStart } from "@/app/spaceship/(panel)/videos/client-actions";
import type { ItemResult } from "@/lib/videos/broadcast";
import { cn } from "../../ui";
import Dialog, { btn } from "./Dialog";

type Plan = { items: [string, number][]; recipients: number; linkedMembers: number; videos: number };
type Phase = "setup" | "confirm" | "running" | "done";

const BATCH_SIZE = 20; // messages per batch
const BATCH_INTERVAL_MS = 1000; // one batch per second → 20 messages / second

const fmt = (n: number) => n.toLocaleString("en-US");
function duration(sec: number) {
  if (sec < 60) return `${Math.max(1, Math.round(sec))} s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m < 60 ? `${m} min${s ? ` ${s} s` : ""}` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/**
 * Bulk send: every eligible, unblocked member with Telegram gets their videos, sent from this browser tab in
 * batches of 20 per second with live progress. Leaving the page stops it (with a warning first).
 */
export default function BulkSend() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sendAll, setSendAll] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planError, setPlanError] = useState("");
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [phase, setPhase] = useState<Phase>("setup");
  const [done, setDone] = useState(0);
  const [counts, setCounts] = useState({ sent: 0, failed: 0, unreachable: 0, skipped: 0 });
  const [issues, setIssues] = useState<ItemResult[]>([]);
  const [stopped, setStopped] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [error, setError] = useState("");
  const [, tick] = useState(0);
  const stopRef = useRef(false);
  const running = phase === "running";

  const loadPlan = useCallback(async (all: boolean) => {
    setLoadingPlan(true);
    setPlanError("");
    const r = await broadcastPlan(all ? "all" : "new_only");
    if (r.ok) setPlan(r);
    else {
      setPlan(null);
      setPlanError(r.message);
    }
    setLoadingPlan(false);
  }, []);

  useEffect(() => {
    if (open && phase === "setup") void loadPlan(sendAll);
  }, [open, sendAll, phase, loadPlan]);

  // While sending: warn before closing the tab, and intercept the back button and in-app links.
  useEffect(() => {
    if (!running) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const ask = () => window.confirm("Sending is still in progress. Leaving now stops it, and the remaining members won’t get their videos. Stop and leave?");
    const onPopState = () => {
      window.history.pushState({ bulkSend: true }, "");
      if (ask()) {
        stopRef.current = true;
        window.history.go(-2);
      }
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (ask()) {
        stopRef.current = true;
        window.location.assign(a.href);
      }
    };
    window.history.pushState({ bulkSend: true }, "");
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onClick, true);
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick, true);
      clearInterval(timer);
    };
  }, [running]);

  function close() {
    if (running) return;
    setOpen(false);
    setPhase("setup");
    setPlan(null);
    setDone(0);
    setCounts({ sent: 0, failed: 0, unreachable: 0, skipped: 0 });
    setIssues([]);
    setStopped(false);
    setError("");
  }

  async function start() {
    if (!plan || !plan.items.length) return;
    setError("");
    const r = await broadcastStart(sendAll ? "all" : "new_only", plan.recipients, plan.items.length);
    if (!r.ok) {
      setError(r.message);
      setPhase("setup");
      return;
    }
    const id = r.id;
    stopRef.current = false;
    setStopping(false);
    setStopped(false);
    setDone(0);
    setCounts({ sent: 0, failed: 0, unreachable: 0, skipped: 0 });
    setIssues([]);
    setStartedAt(Date.now());
    setPhase("running");

    const items = plan.items;
    let halted = false;
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      if (stopRef.current) {
        halted = true;
        break;
      }
      const batchStart = Date.now();
      const batch = items.slice(i, i + BATCH_SIZE);
      let results: ItemResult[];
      const res = await broadcastBatch(id, batch).catch((e: unknown) => ({ ok: false as const, message: (e as Error).message }));
      if (res.ok) results = res.results;
      else results = batch.map(([personId, videoId]) => ({ personId, videoId, status: "failed" as const, error: res.message }));
      setDone((d) => d + batch.length);
      setCounts((c) => {
        const n = { ...c };
        for (const x of results) n[x.status]++;
        return n;
      });
      const bad = results.filter((x) => x.status !== "sent");
      if (bad.length) setIssues((list) => [...bad, ...list].slice(0, 50));
      const wait = BATCH_INTERVAL_MS - (Date.now() - batchStart);
      if (wait > 0 && i + BATCH_SIZE < items.length) await new Promise((r2) => setTimeout(r2, wait));
    }
    setStopped(halted);
    await broadcastFinish(id, halted).catch(() => {});
    setPhase("done");
    router.refresh();
  }

  const total = plan?.items.length ?? 0;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const elapsed = startedAt ? (Date.now() - startedAt) / 1000 : 0;
  const rate = elapsed > 0 ? done / elapsed : 0;
  const remaining = rate > 0 ? (total - done) / rate : 0;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.primary}>
        <Send className="size-4" aria-hidden /> Bulk send videos
      </button>
      <Dialog
        open={open}
        onClose={close}
        title="Bulk send videos"
        sub="Sends videos to every eligible, unblocked member who has Telegram linked."
        wide
        footer={
          phase === "setup" ? (
            <>
              <button type="button" className={btn.outline} onClick={close}>
                Cancel
              </button>
              <button type="button" className={btn.dark} onClick={() => setPhase("confirm")} disabled={loadingPlan || !plan || plan.items.length === 0}>
                <Send className="size-4" aria-hidden /> Review and send
              </button>
            </>
          ) : phase === "confirm" ? (
            <>
              <button type="button" className={btn.outline} onClick={() => setPhase("setup")}>
                Back
              </button>
              <button type="button" className={btn.primary} onClick={start}>
                Send to {fmt(plan?.recipients ?? 0)} member{plan?.recipients === 1 ? "" : "s"}
              </button>
            </>
          ) : phase === "running" ? (
            <button
              type="button"
              className={btn.danger}
              disabled={stopping}
              onClick={() => {
                if (window.confirm("Stop the bulk send? Messages already sent stay sent; the rest won’t go out from this run.")) {
                  stopRef.current = true;
                  setStopping(true);
                }
              }}
            >
              <Square className="size-3.5" aria-hidden /> {stopping ? "Stopping" : "Stop"}
            </button>
          ) : (
            <button type="button" className={btn.dark} onClick={close}>
              Close
            </button>
          )
        }
      >
        {phase === "setup" || phase === "confirm" ? (
          <div className="grid gap-4">
            {phase === "setup" ? (
              <label className="flex items-start justify-between gap-4 rounded-2xl border border-line px-4 py-3">
                <span>
                  <span className="block text-sm font-semibold">Send all videos</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                    {sendAll
                      ? "On: every active video goes to every member again, including ones they already received. Cooldowns are ignored."
                      : "Off: each member only gets the videos they haven’t received yet."}
                  </span>
                </span>
                <input type="checkbox" checked={sendAll} onChange={(e) => setSendAll(e.target.checked)} className="mt-1 size-4 accent-[#f7931a]" />
              </label>
            ) : (
              <div className="rounded-2xl bg-accent-soft px-4 py-3 text-sm leading-relaxed text-accent-ink">
                <strong>{fmt(plan?.recipients ?? 0)}</strong> member{plan?.recipients === 1 ? "" : "s"} will receive <strong>{fmt(total)}</strong> video message{total === 1 ? "" : "s"}
                {sendAll ? ", including videos they already received" : ", only videos they haven’t received yet"}. This takes about {duration(Math.ceil(total / BATCH_SIZE) * (BATCH_INTERVAL_MS / 1000))}. Keep this
                tab open until it finishes.
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-line">
              <div className="border-b border-line bg-soft px-4 py-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Who will receive videos</div>
              {loadingPlan ? (
                <div className="flex items-center gap-2 px-4 py-5 text-sm text-muted">
                  <Loader2 className="size-4 animate-spin" aria-hidden /> Counting recipients
                </div>
              ) : planError ? (
                <p className="px-4 py-5 text-sm text-loss">{planError}</p>
              ) : plan ? (
                <div className="grid grid-cols-2 divide-x divide-line sm:grid-cols-4">
                  {[
                    { label: "Members receiving", value: plan.recipients, strong: true },
                    { label: "Video messages", value: plan.items.length, strong: true },
                    { label: "Linked & eligible", value: plan.linkedMembers },
                    { label: "Active videos", value: plan.videos },
                  ].map((s) => (
                    <div key={s.label} className="px-4 py-3">
                      <div className="text-xs text-muted">{s.label}</div>
                      <div className={cn("mt-0.5 font-display text-2xl font-bold tabular-nums", !s.strong && "text-body")}>{fmt(s.value)}</div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {plan && !loadingPlan && plan.items.length === 0 && (
              <p className="text-sm text-muted">
                {plan.linkedMembers === 0 ? "No eligible members have Telegram linked yet." : "Everyone already has every video. Turn on Send all videos to send them again."}
              </p>
            )}
            {plan && plan.items.length > 0 && phase === "setup" && (
              <p className="text-xs leading-relaxed text-muted">
                Sent at {BATCH_SIZE} messages per second (about {duration(Math.ceil(plan.items.length / BATCH_SIZE))}). Members who haven’t started the bot are counted as “Bot not started”; they can still
                get their videos from the website.
              </p>
            )}
            {error && <p className="rounded-2xl bg-loss-soft px-4 py-3 text-sm text-loss">{error}</p>}
          </div>
        ) : (
          <div className="grid gap-4">
            {running && (
              <div className="flex items-start gap-2 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> Don’t close this tab or go back until sending finishes. Leaving stops the bulk send.
              </div>
            )}
            {phase === "done" && (
              <div className="flex items-start gap-2 rounded-2xl bg-gain-soft px-4 py-3 text-sm text-gain">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
                {stopped ? `Stopped after ${fmt(done)} of ${fmt(total)} messages.` : `Finished: ${fmt(total)} messages processed in ${duration(elapsed)}.`}
              </div>
            )}
            <div>
              <div className="mb-1.5 flex items-baseline justify-between text-sm">
                <span className="font-medium">
                  {fmt(done)} of {fmt(total)} messages
                </span>
                <span className="tabular-nums text-muted">
                  {pct}%{running && rate > 0 && ` · ${rate.toFixed(1)}/s · about ${duration(remaining)} left`}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-soft">
                <div className={cn("h-full rounded-full transition-all duration-500", phase === "done" ? "bg-gain" : "bg-accent")} style={{ width: `${pct}%` }} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Sent", value: counts.sent, cls: "text-gain" },
                { label: "Failed", value: counts.failed, cls: "text-loss" },
                { label: "Bot not started", value: counts.unreachable, cls: "text-warn" },
                { label: "Skipped", value: counts.skipped, cls: "text-body" },
              ].map((c) => (
                <div key={c.label} className="rounded-2xl bg-soft px-4 py-3">
                  <div className="text-xs text-muted">{c.label}</div>
                  <div className={cn("font-display text-2xl font-bold tabular-nums", c.cls)}>{fmt(c.value)}</div>
                </div>
              ))}
            </div>
            {issues.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-line">
                <div className="border-b border-line bg-soft px-4 py-2 text-xs font-semibold text-muted">Recent problems (full details in Deliveries &amp; checks)</div>
                <ul className="max-h-40 divide-y divide-line overflow-y-auto">
                  {issues.map((r, i) => (
                    <li key={i} className="px-4 py-1.5 text-xs">
                      <span className="font-medium">Person #{r.personId}</span> <span className="text-muted">· video #{r.videoId}</span>
                      <span className="ml-2 text-loss">{r.error ?? r.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
