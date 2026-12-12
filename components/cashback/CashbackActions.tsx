"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, CheckCircle2, ExternalLink, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import BrokerConnect, { type LoginOptions } from "../member/BrokerConnect";
import { emitToast, ErrorText, primaryBtn, smallBtn, smallOutlineBtn } from "../member/kit";
import { cn } from "../ui";
import { api, ApiError } from "../videos/api";
import { inr, METHODS, usd, type Method } from "@/lib/cashback/format";

/* The interactive parts of /cashback (the page itself is a server component). */

/* ---------------------------------------------------------------- connect Elefin (signed in, nothing linked yet) */

/** The site's own broker-connect flow, fixed to Elefin; refreshes /cashback once the account is linked. */
export function ConnectElefin({ options }: { options: LoginOptions }) {
  const router = useRouter();
  if (!options.brokers.includes("elefin")) {
    return <p className="rounded-2xl bg-soft px-4 py-4 text-sm text-body">Connecting Elefin isn’t available right now. Please check back a little later.</p>;
  }
  return (
    <BrokerConnect
      options={options}
      intent="connect"
      broker="elefin"
      next="/cashback"
      bare
      heading={{ title: "Connect your Elefin account", text: "Add the Elefin account you opened under Yash Gupta’s partner link to start earning cashback." }}
      notify={emitToast}
      onDone={() => {
        emitToast("Elefin connected. You can join cashback now.");
        router.refresh();
      }}
    />
  );
}

/* ---------------------------------------------------------------- join */

export function JoinCashback({ accounts, signupUrl }: { accounts: { id: string; email: string }[]; signupUrl: string }) {
  const router = useRouter();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; signup?: boolean } | null>(null);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ joined: string[]; notAffiliated: string[] }>("/api/cashback/join", { consent: true });
      emitToast(r.joined.length > 1 ? `${r.joined.length} accounts joined cashback.` : "You’ve joined cashback. Your trades are counted from now on.");
      if (r.notAffiliated.length) emitToast(`${r.notAffiliated.join(", ")} isn’t under the partner link and wasn’t added.`, "info");
      router.refresh();
    } catch (err) {
      const e = err as ApiError;
      setError({ text: e.message, signup: e.data?.code === "not_affiliated" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <ul className="mb-5 divide-y divide-line overflow-hidden rounded-2xl border border-line">
        {accounts.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-4 py-3 text-sm">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink font-mono text-[10px] font-bold text-white">EL</span>
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{a.email}</span>
          </li>
        ))}
      </ul>
      <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-body">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[#2563eb]" />
        <span>
          I agree to the cashback{" "}
          <Link href="/terms" className="font-semibold text-ink underline decoration-accent underline-offset-2">
            terms
          </Link>{" "}
          and allow my Elefin trading activity to be used to calculate it.
        </span>
      </label>
      <button type="button" onClick={join} disabled={!consent || busy} className={cn(primaryBtn, "mt-5")}>
        {busy ? "Checking with Elefin…" : "Join cashback"}
      </button>
      {error && (
        <>
          <ErrorText>{error.text}</ErrorText>
          {error.signup && signupUrl && (
            <a href={signupUrl} target="_blank" rel="noopener noreferrer" className={cn(smallOutlineBtn, "mt-3")}>
              Open an Elefin account <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- payout */

const fieldCls =
  "h-11 w-full rounded-xl border border-line bg-white px-3.5 text-[15px] text-ink outline-none transition-all placeholder:text-[#9aa1ad] focus:border-accent focus:ring-4 focus:ring-accent/15";

function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[200] grid place-items-center bg-[#0b1220]/45 p-4 backdrop-blur-[3px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-[1.75rem] border border-line bg-white p-6 shadow-[0_40px_90px_-40px_rgba(11,18,32,0.55)] sm:p-7"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <h2 className="font-display text-xl font-bold tracking-tight text-ink">{title}</h2>
              <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 grid size-8 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink">
                <X className="size-4" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function PayoutButton({
  balance,
  min,
  inrRate,
  methods,
  disabledReason,
  className,
}: {
  balance: number;
  min: number;
  inrRate: number;
  methods: Method[];
  disabledReason?: string | null;
  className?: string;
}) {
  const router = useRouter();
  const max = Math.floor(balance * 100) / 100;
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<Method>(methods[0] ?? "usdt_trc20");
  const [amount, setAmount] = useState(max.toFixed(2));
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);

  // Below the minimum (or paused) the button still opens the popup, which explains why instead of the form.
  const blocked = methods.length === 0 ? "Payouts are paused right now. Please check back a little later." : max < min ? `You can withdraw once your balance reaches ${usd(min)}.` : null;
  const value = Number(amount);

  function show() {
    setAmount(max.toFixed(2));
    setError(null);
    setDone(null);
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!Number.isFinite(value) || value < min) return setError(`The minimum payout is ${usd(min)}.`);
    if (value > max) return setError("That’s more than your available balance.");
    setBusy(true);
    try {
      await api("/api/cashback/withdraw", { amount: value, method, address: address.trim(), phone: phone.trim() });
      setDone(value);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={show} disabled={!!disabledReason} title={disabledReason ?? undefined} className={cn(smallBtn, "h-10 px-5", className)}>
        <ArrowUpRight className="size-4" aria-hidden /> Request payout
      </button>
      <Sheet open={open} title={done != null ? "Payout requested" : blocked ? "Not available yet" : "Request payout"} onClose={() => setOpen(false)}>
        {blocked && done == null ? (
          <div>
            <p className="text-sm leading-relaxed text-body">{blocked}</p>
            {methods.length > 0 && (
              <div className="mt-5 rounded-2xl bg-soft px-4 py-3.5">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-muted">Your balance</span>
                  <span className="font-semibold tabular-nums text-ink">
                    {usd(max)} <span className="font-normal text-muted">/ {usd(min)}</span>
                  </span>
                </div>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.max(2, (max / min) * 100))}%` }} />
                </div>
                <p className="mt-2 text-xs text-muted">{usd(Math.max(0, min - max))} to go. Cashback is added daily from your Elefin trades.</p>
              </div>
            )}
            <button type="button" onClick={() => setOpen(false)} className={cn(primaryBtn, "mt-6")}>
              Got it
            </button>
          </div>
        ) : done != null ? (
          <div className="text-center">
            <span className="mx-auto grid size-14 place-items-center rounded-full bg-gain-soft text-gain">
              <CheckCircle2 className="size-7" aria-hidden />
            </span>
            <p className="mt-5 font-display text-3xl font-bold tabular-nums tracking-tight text-ink">{usd(done)}</p>
            <p className="mt-1 text-sm text-muted">{inr(done * inrRate)}</p>
            <p className="mx-auto mt-5 max-w-[34ch] text-sm leading-relaxed text-body">
              The amount is on hold until we send it to your {METHODS[method].label} address. You can cancel any time before then.
            </p>
            <button type="button" onClick={() => setOpen(false)} className={cn(primaryBtn, "mt-6")}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="grid gap-4">
            <div className="flex items-center justify-between rounded-2xl bg-soft px-4 py-3">
              <span className="flex items-center gap-2 text-sm text-muted">
                <Wallet className="size-4" aria-hidden /> Available
              </span>
              <span className="text-right">
                <span className="block font-semibold tabular-nums text-ink">{usd(max)}</span>
                <span className="block text-xs tabular-nums text-muted">{inr(max * inrRate)}</span>
              </span>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-ink">Payout method</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {methods.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={method === m}
                    onClick={() => setMethod(m)}
                    className={cn(
                      "rounded-xl border px-3.5 py-2.5 text-left transition-all",
                      method === m ? "border-accent bg-accent-soft/60 ring-4 ring-accent/10" : "border-line hover:border-accent/40",
                    )}
                  >
                    <span className="block text-sm font-semibold text-ink">{METHODS[m].label}</span>
                    <span className="block text-xs text-muted">{METHODS[m].network}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <label className="grid gap-1.5 text-sm font-medium text-ink">
              Amount (USD)
              <div className="relative">
                <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={cn(fieldCls, "pr-16 tabular-nums")} aria-describedby="payout-inr" />
                <button type="button" onClick={() => setAmount(max.toFixed(2))} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2.5 py-1 text-xs font-semibold text-accent-ink hover:bg-accent-soft">
                  Max
                </button>
              </div>
              <span id="payout-inr" className="text-xs font-normal text-muted">
                {Number.isFinite(value) && value > 0 ? `≈ ${inr(value * inrRate)}` : `Minimum ${usd(min)}`}
              </span>
            </label>

            <label className="grid gap-1.5 text-sm font-medium text-ink">
              {METHODS[method].label} address
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={METHODS[method].placeholder} autoComplete="off" spellCheck={false} className={cn(fieldCls, "font-mono text-sm")} />
              <span className="text-xs font-normal text-muted">Check it carefully: crypto payouts can’t be reversed.</span>
            </label>

            <label className="grid gap-1.5 text-sm font-medium text-ink">
              Phone number
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" inputMode="tel" autoComplete="tel" className={fieldCls} />
            </label>

            {error && <ErrorText>{error}</ErrorText>}
            <button type="submit" disabled={busy} className={cn(primaryBtn, "mt-1")}>
              {busy ? "Submitting…" : `Request ${Number.isFinite(value) && value > 0 ? usd(value) : "payout"}`}
            </button>
          </form>
        )}
      </Sheet>
    </>
  );
}

export function CancelPayoutButton({ id }: { id: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        if (!armed) return setArmed(true);
        setBusy(true);
        try {
          await api("/api/cashback/withdraw/cancel", { id });
          emitToast("Payout cancelled. The amount is back in your balance.");
          router.refresh();
        } catch (err) {
          emitToast((err as Error).message, "error");
          setBusy(false);
          setArmed(false);
        }
      }}
      onBlur={() => setArmed(false)}
      className={cn(smallOutlineBtn, "h-8 px-3 text-xs", armed && "border-loss/40 text-loss")}
    >
      {busy ? "Cancelling…" : armed ? "Confirm cancel" : "Cancel"}
    </button>
  );
}
