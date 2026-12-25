"use client";

import { CheckCircle2, CircleX, MailCheck, Send } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { sendDialogAction, sendRestAction, sendTestDialogAction, type DialogResult } from "@/app/spaceship/(panel)/newsletter/actions";
import Dialog from "../Dialog";
import { btnCls, Field, inputCls } from "../kit";

/*
 * The dialogs of Spaceship → Newsletter's edition rows. Their actions return a result (no redirect), so it shows in
 * the open dialog; the page behind refreshes. Each opening starts afresh (the body is keyed by the opening).
 */

const rowBtn = `${btnCls.outline} h-7 px-2 text-[12px]`;

function Result({ r }: { r: DialogResult }) {
  if (!r.ok && !r.err) return null;
  return (
    <div role="status" className={`flex items-start gap-2 rounded-md border px-2.5 py-2 text-[12.5px] ${r.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-red-500/30 bg-red-500/10 text-red-200"}`}>
      {r.ok ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <CircleX className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
      <span className="min-w-0 break-words">{r.ok ?? r.err}</span>
    </div>
  );
}

function useOpening() {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(0);
  return {
    open,
    key: n,
    show: () => {
      setN((x) => x + 1);
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}

export type TestTarget = { id: number; subject: string; scheduled: boolean; saved: string[]; sentToday: number; dailyLimit: number; maxAddresses: number };

/** "Send test": the edition to addresses typed here, or to the saved preview addresses (with the preview banner). */
export function SendTestButton(p: TestTarget) {
  const d = useOpening();
  return (
    <>
      <button type="button" onClick={d.show} className={rowBtn} title="Email it to yourself or the preview addresses">
        <MailCheck className="size-3.5" aria-hidden /> Send test
      </button>
      <Dialog open={d.open} title="Send a test" sub={p.subject} onClose={d.close}>
        <SendTestBody key={d.key} {...p} onClose={d.close} />
      </Dialog>
    </>
  );
}

function SendTestBody({ id, scheduled, saved, sentToday, dailyLimit, maxAddresses, onClose }: TestTarget & { onClose: () => void }) {
  const [r, action, pending] = useActionState(sendTestDialogAction, {});
  const [to, setTo] = useState("");
  return (
    <div className="grid gap-4">
      <form action={action} className="grid gap-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="mode" value="to" />
        <Field label="Send a test email to">
          <input
            name="to"
            type="text"
            inputMode="email"
            autoComplete="email"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="you@example.com"
            autoFocus
            className={inputCls}
          />
        </Field>
        <div className="flex items-start justify-between gap-3">
          <p className="text-[12px] text-zinc-400">
            Exactly as members get it, with [Test] in the subject. Up to {maxAddresses} addresses, separated by commas.
          </p>
          <button type="submit" disabled={pending || !to.trim()} className={`${btnCls.primary} shrink-0 disabled:opacity-50`}>
            {pending ? "Sending…" : "Send test"}
          </button>
        </div>
      </form>

      <form action={action} className="grid gap-2 border-t border-line pt-3">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="mode" value="saved" />
        <div className="text-[12px] font-medium text-muted">{scheduled ? "Send the preview to the saved addresses" : "Send a copy to the saved addresses"}</div>
        {saved.length ? (
          <div className="break-words text-ink">{saved.join(", ")}</div>
        ) : (
          <div className="text-amber-200">
            No addresses saved yet. Add them in{" "}
            <Link href="/spaceship/newsletter/settings" className="underline">
              Newsletter → Settings
            </Link>
            .
          </div>
        )}
        <div className="flex items-start justify-between gap-3">
          <p className="text-[12px] text-zinc-400">
            {scheduled ? "With the yellow banner saying who gets it and when, like the preview the worker emails after each build." : "It has been sent or stopped, so it goes without the preview banner, with [Test] in the subject."}
          </p>
          <button type="submit" disabled={pending || !saved.length} className={`${btnCls.outline} shrink-0 disabled:opacity-50`}>
            {pending ? "Sending…" : scheduled ? "Send preview" : "Send copy"}
          </button>
        </div>
      </form>

      <Result r={r} />

      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
        <p className="text-[12px] text-zinc-500">
          Tests use the same mailbox, so they count toward its daily limit ({sentToday} of {dailyLimit} newsletter emails in the last 24 h).
        </p>
        <button type="button" onClick={onClose} className={`${btnCls.outline} shrink-0`}>
          Close
        </button>
      </div>
    </div>
  );
}

/**
 * `already`: how many got it before it was stopped and rebuilt. `pastDue`: when it was for, if that is more than the
 * grace hours ago (an earlier or missed edition). `goesOut`: when it goes out as things stand, or null if it doesn't on its own. `suggest`: the time offered, "YYYY-MM-DDTHH:MM" IST.
 */
export type SendTarget = { id: number; subject: string; recipients: number; already: number; pastDue: string | null; off: boolean; goesOut: string | null; suggest: string };

/** "Send": to every recipient, now or at a chosen time. */
export function SendButton(p: SendTarget) {
  const d = useOpening();
  return (
    <>
      <button type="button" onClick={d.show} className={`${btnCls.primary} h-7 px-2 text-[12px]`} title="Send to every recipient, now or at a time you pick">
        <Send className="size-3.5" aria-hidden /> Send…
      </button>
      <Dialog open={d.open} title={`Send to ${p.recipients} member${p.recipients === 1 ? "" : "s"}`} sub={p.subject} onClose={d.close}>
        <SendBody key={d.key} {...p} onClose={d.close} />
      </Dialog>
    </>
  );
}

const optionCls = "flex cursor-pointer items-start gap-2.5 rounded-md border border-line p-3 has-[:checked]:border-accent has-[:checked]:bg-white/5";

function SendBody({ id, recipients, already, pastDue, off, goesOut, suggest, onClose }: SendTarget & { onClose: () => void }) {
  const [r, action, pending] = useActionState(sendDialogAction, {});
  const [mode, setMode] = useState<"now" | "at">("now");
  const [at, setAt] = useState(suggest);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="when" value={mode} />
      <p className="text-zinc-300">
        It goes to every member with an email who can get newsletters: {recipients} now. {goesOut ? `As it stands, it goes out ${goesOut}.` : "As it stands, it isn’t sent on its own."}
      </p>
      {!r.ok && (
        <fieldset className="grid gap-2">
          <legend className="sr-only">When to send it</legend>
          <label className={optionCls}>
            <input type="radio" name="choice" checked={mode === "now"} onChange={() => setMode("now")} className="mt-0.5 accent-[#f97316]" />
            <span>
              <span className="block font-medium">Send now</span>
              <span className="text-[12px] text-zinc-400">Starts within a minute. Once it has started, only Stop on the edition can halt it.</span>
            </span>
          </label>
          <div className={optionCls}>
            <input id={`send-at-${id}`} type="radio" name="choice" checked={mode === "at"} onChange={() => setMode("at")} className="mt-0.5 accent-[#f97316]" />
            <div className="grid min-w-0 flex-1 gap-1.5">
              <label htmlFor={`send-at-${id}`} className="cursor-pointer font-medium">
                Send at a scheduled time
              </label>
              <input
                type="datetime-local"
                name="at"
                aria-label="Date and time, IST"
                value={at}
                onChange={(e) => {
                  setAt(e.target.value);
                  setMode("at");
                }}
                className={`${inputCls} [color-scheme:dark]`}
              />
              <span className="text-[12px] text-zinc-400">Indian time (IST). You can change it or cancel until it goes out.</span>
            </div>
          </div>
        </fieldset>
      )}
      {already > 0 && <p className="text-amber-200">{already} got this edition before it was stopped. They don’t get it again, even if it was rebuilt.</p>}
      {pastDue && <p className="text-amber-200">It was for {pastDue}: members get it as written for that week.</p>}
      {off && <p className="text-amber-200">This newsletter is switched off in Settings; this edition is sent anyway.</p>}
      <p className="text-[12px] text-zinc-400">If the daily limit is reached, the rest go out as room frees up, usually the next day.</p>
      <Result r={r} />
      <div className="flex justify-end gap-2 border-t border-line pt-3">
        <button type="button" onClick={onClose} className={btnCls.outline}>
          {r.ok ? "Close" : "Cancel"}
        </button>
        {!r.ok && (
          <button type="submit" disabled={pending || (mode === "at" && !at)} className={`${btnCls.primary} disabled:opacity-50`}>
            {pending ? "Saving…" : mode === "now" ? `Send to ${recipients} now` : "Schedule"}
          </button>
        )}
      </div>
    </form>
  );
}

/** `left`: members a Stop left out. `already`: those who got it. `room`: emails left in the daily limit now. */
export type RestTarget = { id: number; subject: string; left: number; already: number; room: number };

/** "Send to the other N": finishes an edition that was stopped part-way. */
export function SendRestButton(p: RestTarget) {
  const d = useOpening();
  return (
    <>
      <button type="button" onClick={d.show} className={`${btnCls.primary} h-7 px-2 text-[12px]`} title="Send it to the members it hadn’t reached when it was stopped">
        <Send className="size-3.5" aria-hidden /> Send to the other {p.left}
      </button>
      <Dialog open={d.open} title={`Send to the other ${p.left} member${p.left === 1 ? "" : "s"}`} sub={p.subject} onClose={d.close}>
        <SendRestBody key={d.key} {...p} onClose={d.close} />
      </Dialog>
    </>
  );
}

function SendRestBody({ id, left, already, room, onClose }: RestTarget & { onClose: () => void }) {
  const [r, action, pending] = useActionState(sendRestAction, {});
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={id} />
      <p className="text-zinc-300">
        This edition was stopped before it reached {left} member{left === 1 ? "" : "s"}. They get it as it is now; the {already} who already have it don’t get it again.
      </p>
      {left > room && (
        <p className="text-amber-200">
          The daily limit leaves room for {room} now. The rest go out as room frees up, usually the next day.
        </p>
      )}
      <p className="text-[12px] text-zinc-400">Anyone who has unsubscribed or been blocked since is left out.</p>
      <Result r={r} />
      <div className="flex justify-end gap-2 border-t border-line pt-3">
        <button type="button" onClick={onClose} className={btnCls.outline}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={`${btnCls.primary} disabled:opacity-50`}>
          {pending ? "Starting…" : "Send now"}
        </button>
      </div>
    </form>
  );
}
