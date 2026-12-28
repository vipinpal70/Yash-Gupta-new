"use client";

import { ArrowRight, AtSign, BadgeCheck, CheckCircle2, Clock3, Loader2, Lock, Phone, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../videos/api";
import { cn } from "../ui";
import SiteModal from "./SiteModal";

/*
 * "Request access" for the MTF indicators, wherever it appears (homepage, My account). One <IndicatorAccessHost/>
 * per page owns the modal; any <IndicatorAccessButton/> opens it. After logging in from the modal the visitor comes
 * back to /?request=indicators and the modal opens again by itself.
 */

const OPEN_EVENT = "yg-indicators-open";
const RETURN_PATH = "/?request=indicators#indicators";

type State = {
  signedIn: boolean;
  eligible?: boolean;
  hint?: string | null;
  status?: "pending" | "granted" | "rejected" | "removed" | null;
  tradingview?: string | null;
  rejectReason?: string | null;
  removedReason?: string | null;
  name?: string | null;
  phone?: string | null;
};

export function IndicatorAccessButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))} className={className}>
      {children}
    </button>
  );
}

export const fieldCls =
  "h-12 w-full rounded-xl border border-line bg-white pl-11 pr-4 text-[15px] text-ink outline-none transition placeholder:text-[#9aa1ad] focus:border-accent focus:ring-4 focus:ring-accent/15";
export const primary = "btn-grad inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold disabled:opacity-55";
const secondary = "inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-line px-6 text-[15px] font-semibold text-ink transition-colors hover:bg-soft";

export function Field({ icon: Icon, label, error, ...props }: { icon: React.ComponentType<{ className?: string }>; label: string; error?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[13px] font-medium text-ink">{label}</span>
      <span className="relative">
        <Icon className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
        <input {...props} className={cn(fieldCls, error && "border-loss focus:border-loss focus:ring-loss/15")} />
      </span>
    </label>
  );
}

function Message({ icon: Icon, tone = "accent", title, children }: { icon: React.ComponentType<{ className?: string }>; tone?: "accent" | "gain" | "warn" | "muted"; title: string; children: React.ReactNode }) {
  const tones = { accent: "bg-accent-soft text-accent-ink", gain: "bg-gain-soft text-gain", warn: "bg-[#fff4dc] text-[#9a6700]", muted: "bg-soft text-muted" };
  return (
    <div className="text-center">
      <span className={cn("mx-auto grid size-14 place-items-center rounded-2xl", tones[tone])}>
        <Icon className="size-6" />
      </span>
      <h3 className="mt-5 font-display text-[1.45rem] font-bold tracking-[-0.03em] text-ink">{title}</h3>
      <div className="mx-auto mt-2 max-w-[36ch] text-[15px] leading-relaxed text-body">{children}</div>
    </div>
  );
}

export function IndicatorAccessHost() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tv, setTv] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState(null);
    setLoadError("");
    try {
      const res = await fetch("/api/member/indicators", { cache: "no-store" });
      const s = (await res.json()) as State & { ok: boolean };
      setState(s);
      setTv(s.tradingview ?? "");
    } catch {
      setLoadError("We couldn’t load your access right now. Please try again.");
    }
  }, []);

  const show = useCallback(() => {
    setOpen(true);
    setDone(null);
    setError(null);
    void load();
  }, [load]);

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, show);
    // Back from logging in through the modal: open it again and tidy the address bar.
    const url = new URL(window.location.href);
    // While ProfileGate asks for the name and phone, leave the address alone: it reloads the page once they're saved.
    if (url.searchParams.get("request") === "indicators" && !document.querySelector("[data-profile-gate]")) {
      url.searchParams.delete("request");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      show();
    }
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, [show]);

  const close = useCallback(() => {
    setOpen(false);
    if (done) router.refresh();
  }, [done, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ tradingview: string }>("/api/member/indicators", { tradingview: tv, name, phone });
      setDone(r.tradingview);
      router.refresh();
    } catch (err) {
      const field = err instanceof ApiError ? (err.data.field as string | undefined) : undefined;
      setError({ text: (err as Error).message, field });
      if (err instanceof ApiError && ["pending", "granted", "not_eligible"].includes(String(err.data.code))) void load();
    } finally {
      setBusy(false);
    }
  }

  let body: React.ReactNode;
  if (done) {
    body = (
      <>
        <Message icon={CheckCircle2} tone="gain" title="Request sent">
          We’ll add <b className="text-ink">@{done}</b> to the indicators on TradingView. You can follow the status in My account.
        </Message>
        <div className="mt-7 grid gap-2.5 sm:grid-cols-2">
          <a href="/account#products" className={secondary}>
            My account
          </a>
          <button type="button" onClick={close} className={primary}>
            Done
          </button>
        </div>
      </>
    );
  } else if (loadError) {
    body = (
      <>
        <Message icon={Lock} tone="muted" title="Something went wrong">
          {loadError}
        </Message>
        <button type="button" onClick={load} className={cn(primary, "mt-7")}>
          Try again
        </button>
      </>
    );
  } else if (!state) {
    body = (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Checking your access
      </div>
    );
  } else if (!state.signedIn) {
    body = (
      <>
        <Message icon={Lock} title="Log in to request access">
          The indicators are for 5X Traders members. Log in, then connect the broker account you opened under Yash Gupta’s partner link.
        </Message>
        <a href={`/login?next=${encodeURIComponent(RETURN_PATH)}`} className={cn(primary, "mt-7")}>
          Log in <ArrowRight className="size-4" aria-hidden />
        </a>
      </>
    );
  } else if (state.status === "granted") {
    body = (
      <Message icon={BadgeCheck} tone="gain" title="You have access">
        TradingView <b className="text-ink">@{state.tradingview}</b> has the indicators. In TradingView, open Indicators → Invite-only scripts.
      </Message>
    );
  } else if (state.status === "pending") {
    body = (
      <Message icon={Clock3} tone="warn" title="Request received">
        We’re adding <b className="text-ink">@{state.tradingview}</b> on TradingView. You can follow the status in My account.
      </Message>
    );
  } else if (!state.eligible) {
    body = (
      <>
        <Message icon={Lock} tone="muted" title="Not eligible yet">
          {state.status === "removed" && <span className="mb-2 block">Your indicator access was removed{state.removedReason ? `: ${state.removedReason}` : "."}</span>}
          Indicator access follows 5X Traders eligibility. {state.hint}
        </Message>
        <a href="/account#brokers" className={cn(secondary, "mt-7")}>
          Check my broker accounts
        </a>
      </>
    );
  } else {
    const needName = !state.name;
    const needPhone = !state.phone;
    body = (
      <form onSubmit={submit} className="grid gap-4">
        {(state.status === "rejected" || state.status === "removed") && (
          <p className="rounded-xl bg-soft px-4 py-3 text-sm text-body">
            {state.status === "rejected" ? `Your last request wasn’t approved${state.rejectReason ? `: ${state.rejectReason}` : "."}` : `Your access was removed${state.removedReason ? `: ${state.removedReason}` : "."}`} You can request again.
          </p>
        )}
        <Field
          icon={AtSign}
          label="TradingView username"
          value={tv}
          onChange={(e) => setTv(e.target.value)}
          placeholder="your_tradingview_name"
          maxLength={40}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          required
          error={error?.field === "tradingview"}
        />
        {needName && <Field icon={UserRound} label="Your name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" maxLength={80} autoComplete="name" required error={error?.field === "name"} />}
        {needPhone && (
          <Field icon={Phone} label="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" maxLength={24} inputMode="tel" autoComplete="tel" required error={error?.field === "phone"} />
        )}
        {(needName || needPhone) && <p className="-mt-1 text-xs leading-relaxed text-muted">Saved to your profile so we can reach you about your access. It’s kept private.</p>}
        {error && <p className="rounded-xl bg-loss-soft px-4 py-3 text-sm text-loss">{error.text}</p>}
        <button type="submit" disabled={busy} className={cn(primary, "mt-1")}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {busy ? "Sending request" : "Request access"}
        </button>
        {!needName && !needPhone && (
          <p className="text-center text-xs text-muted">
            We’ll contact {state.name} on {state.phone} if needed.
          </p>
        )}
      </form>
    );
  }

  return (
    <SiteModal open={open} onClose={close} title="MTF indicators">
      {body}
    </SiteModal>
  );
}
