"use client";

import { useCallback, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { adjustBalanceAction, approvePayoutAction, rejectPayoutAction, setRateAction } from "@/app/spaceship/(panel)/cashback/actions";
import Dialog from "../Dialog";
import { btnCls, Field, inputCls } from "../kit";
import Segmented from "../Segmented";

/*
 * The dialogs of Spaceship → Cashback, opened from ⋯ row menus with <MenuEvent event={CB_EVENTS.x} detail={…}>.
 * Render <CashbackDialogs path=… /> once per page.
 */

export const CB_EVENTS = { rate: "cb-rate", adjust: "cb-adjust", approve: "cb-approve", reject: "cb-reject" } as const;

export type RateDetail = { id: string; email: string; rate: number | null; tierRate: number };
export type AdjustDetail = { personId: string; name: string; balance: number };
export type PayoutDetail = { id: string; name: string; amount: number; method: string; address: string };

function useEvent<T>(name: string) {
  const [detail, setDetail] = useState<T | null>(null);
  useEffect(() => {
    const on = (e: Event) => setDetail((e as CustomEvent<T>).detail);
    window.addEventListener(name, on);
    return () => window.removeEventListener(name, on);
  }, [name]);
  return [detail, useCallback(() => setDetail(null), [])] as const;
}

function SubmitBtn({ children, tone = "primary" }: { children: React.ReactNode; tone?: "primary" | "danger" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={tone === "danger" ? "h-8 rounded-md bg-red-600 px-3 text-[13px] font-medium text-white hover:bg-red-500 disabled:opacity-50" : btnCls.primary}>
      {pending ? "Saving…" : children}
    </button>
  );
}

function Actions({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="flex justify-end gap-2 border-t border-line pt-3">
      <button type="button" onClick={onClose} className={btnCls.outline}>
        Cancel
      </button>
      {children}
    </div>
  );
}

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CashbackDialogs({ path }: { path: string }) {
  const [rate, closeRate] = useEvent<RateDetail>(CB_EVENTS.rate);
  const [adjust, closeAdjust] = useEvent<AdjustDetail>(CB_EVENTS.adjust);
  const [approve, closeApprove] = useEvent<PayoutDetail>(CB_EVENTS.approve);
  const [reject, closeReject] = useEvent<PayoutDetail>(CB_EVENTS.reject);

  return (
    <>
      <Dialog open={!!rate} title="Custom rate" sub={rate?.email} onClose={closeRate}>
        {rate && (
          <form action={setRateAction} className="grid gap-3">
            <input type="hidden" name="_path" value={path} />
            <input type="hidden" name="id" value={rate.id} />
            <Field label="Cashback rate (%)" hint={`Empty = follow the commission rules (currently ${rate.tierRate}% for this person).`}>
              <input name="rate" type="number" step="0.01" min={0} max={100} defaultValue={rate.rate ?? ""} placeholder={`${rate.tierRate}`} autoFocus className={inputCls} />
            </Field>
            <Actions onClose={closeRate}>
              <SubmitBtn>Save rate</SubmitBtn>
            </Actions>
          </form>
        )}
      </Dialog>

      <Dialog open={!!adjust} title="Correct balance" sub={adjust ? `${adjust.name} · balance ${usd(adjust.balance)}` : undefined} onClose={closeAdjust}>
        {adjust && (
          <form action={adjustBalanceAction} className="grid gap-3">
            <input type="hidden" name="_path" value={path} />
            <input type="hidden" name="person_id" value={adjust.personId} />
            <div className="flex items-end gap-3">
              <Segmented
                name="direction"
                defaultValue="add"
                aria-label="Direction"
                options={[
                  { value: "add", label: "Add" },
                  { value: "remove", label: "Remove" },
                ]}
              />
              <Field label="Amount (USD)" className="flex-1">
                <input name="amount" inputMode="decimal" required autoFocus placeholder="0.00" className={inputCls} />
              </Field>
            </div>
            <Field label="Note" hint="Saved in the ledger and the activity log.">
              <input name="note" required maxLength={255} placeholder="Why" className={inputCls} />
            </Field>
            <Actions onClose={closeAdjust}>
              <SubmitBtn>Save correction</SubmitBtn>
            </Actions>
          </form>
        )}
      </Dialog>

      <Dialog open={!!approve} title={approve ? `Mark ${usd(approve.amount)} as paid` : "Mark as paid"} sub={approve?.name} onClose={closeApprove}>
        {approve && (
          <form action={approvePayoutAction} className="grid gap-3">
            <input type="hidden" name="_path" value={path} />
            <input type="hidden" name="id" value={approve.id} />
            <div className="rounded-md border border-line bg-[#0a0a0a] px-3 py-2 text-[12.5px]">
              <div className="text-muted">{approve.method}</div>
              <div className="break-all font-mono text-ink">{approve.address}</div>
            </div>
            <Field label="Transaction hash or reference" hint="Optional. Shown to admins only.">
              <input name="tx_ref" maxLength={191} autoFocus className={inputCls} />
            </Field>
            <p className="text-[12.5px] text-zinc-400">Only confirm after the transfer has been sent.</p>
            <Actions onClose={closeApprove}>
              <SubmitBtn>Mark as paid</SubmitBtn>
            </Actions>
          </form>
        )}
      </Dialog>

      <Dialog open={!!reject} title={reject ? `Reject ${usd(reject.amount)} payout` : "Reject payout"} sub={reject?.name} onClose={closeReject}>
        {reject && (
          <form action={rejectPayoutAction} className="grid gap-3">
            <input type="hidden" name="_path" value={path} />
            <input type="hidden" name="id" value={reject.id} />
            <Field label="Reason" hint="The member sees this in their history.">
              <input name="reason" maxLength={500} required autoFocus placeholder="e.g. Invalid wallet address" className={inputCls} />
            </Field>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" name="refund" defaultChecked className="size-3.5 accent-[#f97316]" />
              Return {usd(reject.amount)} to their balance
            </label>
            <Actions onClose={closeReject}>
              <SubmitBtn tone="danger">Reject payout</SubmitBtn>
            </Actions>
          </form>
        )}
      </Dialog>
    </>
  );
}
