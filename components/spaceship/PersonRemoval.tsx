"use client";

import { Loader2, Trash2, TriangleAlert, Unplug } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { deletePersonForever, disconnectBrokerAccount } from "@/app/spaceship/member-actions";
import type { Footprint } from "@/lib/member/remove";
import Dialog from "./Dialog";
import { btnCls, Field, inputCls } from "./kit";

/*
 * The two "take away" dialogs on a person's page: disconnect one broker account, and delete the person for good.
 * Give both a `key` that changes with the flash message, so they close after the action comes back.
 */

const solidDanger = "inline-flex h-8 items-center gap-1.5 rounded-md bg-red-600 px-3 text-[13px] font-medium text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50";

function Confirm({ children, busy, disabled }: { children: React.ReactNode; busy: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || disabled} className={solidDanger}>
      {pending ? busy : children}
    </button>
  );
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] leading-relaxed text-amber-200">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function Check({ name, children, required }: { name: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label className="flex items-start gap-2 text-[13px] leading-snug">
      <input type="checkbox" name={name} value="1" required={required} className="mt-0.5 size-3.5 shrink-0 accent-[#f97316]" />
      <span>{children}</span>
    </label>
  );
}

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ---------------------------------------------------------------- disconnect */

export function DisconnectBroker({
  personId,
  accountId,
  broker,
  account,
  last,
  elefin,
  tradingView,
}: {
  personId: string;
  accountId: string;
  broker: string;
  account: string;
  /** Their only broker account. */
  last: boolean;
  elefin: boolean;
  /** TradingView username with indicator access, if any. */
  tradingView: string | null;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Disconnect ${broker} ${account}`} className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border border-red-500/40 px-2 text-[12px] font-medium text-red-300 hover:bg-red-500/10">
        <Unplug className="size-3.5" aria-hidden /> Disconnect
      </button>
      <Dialog open={open} onClose={close} title={`Disconnect ${broker}?`} sub={account}>
        <form action={disconnectBrokerAccount} className="grid gap-3.5">
          <input type="hidden" name="id" value={personId} />
          <input type="hidden" name="account_id" value={accountId} />
          <p className="leading-relaxed text-zinc-300">
            This only removes the link to this person. <b className="font-semibold text-white">The account at {broker} isn’t deleted</b>, and anyone who can prove it’s theirs can connect it again.
          </p>
          <ul className="grid list-disc gap-1 pl-4 text-[12.5px] leading-relaxed text-zinc-400">
            <li>{last ? "It’s their only broker account, so 5X Traders, exclusive videos and indicator eligibility end." : "Their other accounts are checked again now. They keep whatever those qualify for."}</li>
            {elefin && <li>Cashback stops for this account. Their balance and history stay, but they need an account in cashback to withdraw.</li>}
            <li>Profile, tickets and website logins don’t change.</li>
          </ul>
          <Warning>
            {tradingView ? (
              <>
                They have MTF indicator access as <b>@{tradingView}</b>. Spaceship can’t take that away: if they no longer qualify, remove them in TradingView by hand, then mark it removed in MTF indicators.
              </>
            ) : (
              "Spaceship can’t remove TradingView access. If they were ever given the indicators, remove them in TradingView by hand."
            )}
          </Warning>
          <Check name="kick">
            Also remove from community
            <span className="block text-[12px] text-zinc-500">Kicks them from the Discord server and Telegram group. They can come back after verifying again.</span>
          </Check>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={close} className={btnCls.outline}>
              Cancel
            </button>
            <Confirm busy="Disconnecting…">Disconnect</Confirm>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/* ---------------------------------------------------------------- delete */


type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; footprint: Footprint };

/** The record counts come from /api/spaceship/people/[id]/footprint when the dialog opens, not with the page. */
export function DeletePerson({ personId, name }: { personId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const request = useRef(0);

  const fetchFootprint = useCallback(async () => {
    const mine = ++request.current;
    setLoad({ state: "loading" });
    const res = await fetch(`/api/spaceship/people/${personId}/footprint`, { cache: "no-store" }).catch(() => null);
    if (res?.status === 401) {
      window.location.assign("/spaceship/login");
      return;
    }
    const body = (await res?.json().catch(() => null)) as { message?: string; footprint?: Footprint } | null;
    if (mine !== request.current) return; // closed or reopened meanwhile
    if (!res?.ok || !body?.footprint) setLoad({ state: "error", message: body?.message ?? "Couldn’t count what would be deleted. Check your connection and try again." });
    else setLoad({ state: "ready", footprint: body.footprint });
  }, [personId]);

  const show = () => {
    setOpen(true);
    void fetchFootprint();
  };
  const close = useCallback(() => {
    request.current++;
    setOpen(false);
    setTyped("");
  }, []);

  const f = load.state === "ready" ? load.footprint : null;
  const payoutWaiting = !!f && f.pendingPayouts > 0;
  return (
    <>
      <button type="button" onClick={show} className={btnCls.danger}>
        <Trash2 className="size-4" aria-hidden /> Delete user permanently
      </button>
      <Dialog open={open} onClose={close} title="Delete user permanently?" sub={`${name} · person #${personId}`} size="lg">
        <form action={deletePersonForever} className="grid gap-3.5">
          <input type="hidden" name="id" value={personId} />
          <p className="leading-relaxed text-zinc-300">
            Erases this person and every record below, and removes them from the Discord server and Telegram group. <b className="font-semibold text-white">This can’t be undone.</b>
          </p>
          {load.state === "loading" && (
            <p role="status" className="flex items-center gap-2 rounded-md border border-line bg-[#0a0a0a] px-3 py-2 text-[12.5px] text-zinc-400">
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> Counting what would be deleted…
            </p>
          )}
          {load.state === "error" && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-300">
              <span>{load.message}</span>
              <button type="button" onClick={() => void fetchFootprint()} className={btnCls.outline}>
                Try again
              </button>
            </div>
          )}
          {f && (
            <>
              {f.counts.length > 0 && (
                <dl className="grid gap-x-6 rounded-md border border-line bg-[#0a0a0a] px-3 py-2 text-[12.5px] sm:grid-cols-2">
                  {f.counts.map((c) => (
                    <div key={c.label} className="flex justify-between gap-3 py-1">
                      <dt className="text-zinc-400">{c.label}</dt>
                      <dd className="font-medium tabular-nums">{c.n.toLocaleString("en-US")}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <Warning>
                Deleting doesn’t keep them out. They can sign up again, and the bots create a new person if they write to them.{" "}
                {f.blocked ? "This person is blocked or banned, and deleting them forgets that." : "To stop someone coming back, use Block everywhere instead."}
              </Warning>
              <Warning>
                {f.tradingView ? (
                  <>
                    They have MTF indicator access as <b>@{f.tradingView}</b>. Remove them in TradingView by hand, and note the username now: it’s deleted too.
                  </>
                ) : (
                  "Spaceship can’t remove TradingView access. If they were ever given the indicators, remove them in TradingView by hand."
                )}
              </Warning>

              {payoutWaiting ? (
                <p role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12.5px] leading-relaxed text-red-300">
                  A cashback payout is waiting for review, so this person can’t be deleted yet. Pay or reject it in Cashback → Payouts first.
                </p>
              ) : (
                <>
                  {f.balance !== 0 && (
                    <Check name="accept_balance" required>
                      Their cashback balance of <b>{usd(f.balance)}</b> will be lost. I’ve checked that it doesn’t need to be paid.
                    </Check>
                  )}
                  {f.inCommunity && (
                    <Check name="ignore_community_errors">
                      Delete even if removing them from Discord or Telegram fails
                      <span className="block text-[12px] text-zinc-500">Otherwise nothing is deleted until that works.</span>
                    </Check>
                  )}
                  <Field label={`Type ${personId} to confirm`}>
                    <input name="confirm_id" value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" autoComplete="off" placeholder={personId} className={`${inputCls} font-mono`} />
                  </Field>
                </>
              )}
            </>
          )}
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={close} className={btnCls.outline}>
              Cancel
            </button>
            <Confirm busy="Deleting…" disabled={!f || payoutWaiting || typed.trim() !== personId}>
              Delete permanently
            </Confirm>
          </div>
        </form>
      </Dialog>
    </>
  );
}
