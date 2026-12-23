"use client";

import { CheckCircle2, CircleX, MailCheck, Send } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { sendNowDialogAction, sendTestDialogAction, type DialogResult } from "@/app/spaceship/(panel)/newsletter/actions";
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

/** `pastDue`: when it was for, if that is more than the grace hours ago (an earlier or missed edition). */
export type SendNowTarget = { id: number; subject: string; recipients: number; pastDue: string | null; off: boolean };

/** "Send now" asks first: it emails every recipient. */
export function SendNowButton(p: SendNowTarget) {
  const d = useOpening();
  return (
    <>
      <button type="button" onClick={d.show} className={rowBtn} title="Send to every recipient now">
        <Send className="size-3.5" aria-hidden /> Send now
      </button>
      <Dialog open={d.open} title={`Send to ${p.recipients} member${p.recipients === 1 ? "" : "s"} now?`} sub={p.subject} onClose={d.close}>
        <SendNowBody key={d.key} {...p} onClose={d.close} />
      </Dialog>
    </>
  );
}

function SendNowBody({ id, recipients, pastDue, off, onClose }: SendNowTarget & { onClose: () => void }) {
  const [r, action, pending] = useActionState(sendNowDialogAction, {});
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-1.5 text-[13px] text-zinc-300">
        <p>
          It goes to every member with an email who hasn’t unsubscribed: {recipients} now. Only Stop on the edition can halt it once it has started.
        </p>
        {pastDue && <p className="text-amber-200">It was for {pastDue}: members get it now, as written for that week.</p>}
        {off && <p className="text-amber-200">This newsletter is switched off in Settings; Send now sends it anyway.</p>}
        <p className="text-[12px] text-zinc-400">If the daily limit is reached, the rest go out as room frees up, usually the next day.</p>
      </div>
      <Result r={r} />
      <div className="flex justify-end gap-2 border-t border-line pt-3">
        <button type="button" onClick={onClose} className={btnCls.outline}>
          {r.ok ? "Close" : "Cancel"}
        </button>
        {!r.ok && (
          <button type="submit" disabled={pending} className={`${btnCls.primary} disabled:opacity-50`}>
            {pending ? "Starting…" : `Send to ${recipients}`}
          </button>
        )}
      </div>
    </form>
  );
}
