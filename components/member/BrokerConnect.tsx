"use client";

import { ArrowLeft, ArrowRight, BadgeCheck, Hash, KeyRound, LifeBuoy, Loader2, Lock, Mail, MessageSquare, Phone, ShieldCheck, UserPlus, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../ui";
import { openSupport } from "../support/open";
import { api, ApiError } from "../videos/api";
import OtpInput from "../videos/OtpInput";
import { article, BROKER_NAME, ErrorText, Foot, Heading, IconField, primaryBtn, TelegramIcon, TextButton, type Broker, type Notify } from "./kit";
import TelegramButton from "./TelegramButton";

/*
 * One broker flow for both "Log in" and "Connect another broker" (intent). Talks to /api/member/broker/<broker>,
 * then — when the server asks for it — the Elefin email code or a Telegram confirmation.
 */

export type LoginOptions = {
  brokers: Broker[];
  signup: Record<Broker, string>;
  minLots: { elefin: number; xm: number };
  emailOtp: boolean;
  telegram: boolean;
  supportUrl: string;
};

export type DoneResult = {
  step: "done";
  intent: "login" | "connect";
  next: string;
  created: boolean;
  connected: boolean;
  products: Record<"vip" | "videos", { eligible: boolean; reason: string | null }>;
  checkFailed: boolean;
};

const PAGE_COPY: Record<Broker, { title: string; text: string; icon: React.ComponentType<{ className?: string }> }> = {
  elefin: { title: "Enter your Elefin email", text: "Use the email linked to your Elefin account. We check it with Elefin in seconds.", icon: Mail },
  xm: { title: "Enter your XM account ID", text: "Use the MT5 account ID of the XM account you opened under Yash Gupta’s partner link.", icon: Hash },
  coinswitch: { title: "Enter your CoinSwitch phone", text: "We send an SMS code from CoinSwitch, then ask for your app PIN to confirm it’s you.", icon: Phone },
};

type Rejection = { message: string; code: string; broker: Broker; signupUrl?: string | null };
type Step = { kind: "form" } | { kind: "otp"; email: string; retryAfter: number } | { kind: "telegram"; username: string | null } | { kind: "rejected"; r: Rejection };

export default function BrokerConnect({
  options,
  intent,
  next,
  broker: fixedBroker,
  onDone,
  onBack,
  notify,
  layout = "card",
  extra,
  heading,
  bare = false,
}: {
  options: LoginOptions;
  intent: "login" | "connect";
  next: string;
  /** Show only this broker (login picker); otherwise tabs for every available broker. */
  broker?: Broker;
  onDone: (r: DoneResult) => void;
  onBack?: () => void;
  notify: Notify;
  /** "page": the full-screen login (broker tiles, per-broker title, featured sign-up card). */
  layout?: "card" | "page";
  /** Rendered under the submit button in the page layout (Telegram login, back link). */
  extra?: React.ReactNode;
  /** Card layout: replaces the default title and text of the form step. */
  heading?: { title: string; text: React.ReactNode };
  /** Card layout inside a modal that already has a title: no heading on the form step. */
  bare?: boolean;
}) {
  const brokers = fixedBroker ? [fixedBroker] : options.brokers;
  const [broker, setBroker] = useState<Broker>(fixedBroker ?? brokers[0] ?? "elefin");
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [email, setEmail] = useState("");
  const [loginId, setLoginId] = useState("");
  const [csPhone, setCsPhone] = useState("");
  const [csStep, setCsStep] = useState<"phone" | "otp" | "pin">("phone");
  const [csSentTo, setCsSentTo] = useState("");
  const [csOtp, setCsOtp] = useState("");
  const [csPin, setCsPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const isXm = broker === "xm";
  const isCs = broker === "coinswitch";

  if (!brokers.length) {
    return (
      <Heading icon={Lock} title="Broker accounts are paused">
        Connecting broker accounts isn’t available right now. Please check back a little later.
      </Heading>
    );
  }

  function handle(r: Record<string, unknown>) {
    if (r.step === "done") return onDone(r as unknown as DoneResult);
    if (r.step === "email_otp") return setStep({ kind: "otp", email: String(r.email), retryAfter: Number(r.retryAfter) || 60 });
    if (r.step === "telegram_confirm") return setStep({ kind: "telegram", username: (r.username as string | null) ?? null });
  }

  function handleError(err: unknown) {
    if (err instanceof ApiError && ["not_found", "taken", "blocked"].includes(String(err.data.code))) {
      if (isCs) setCsStep("phone");
      setStep({ kind: "rejected", r: { message: err.message, code: String(err.data.code), broker, signupUrl: (err.data.signupUrl as string | null) ?? null } });
      return;
    }
    if (isCs && err instanceof ApiError && err.data.restart) setCsStep("phone");
    setError((err as Error).message);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      if (isCs && csStep === "phone") {
        const r = await api<{ phone: string }>("/api/member/broker/coinswitch", { step: "otp", phone: csPhone, intent, next });
        setCsSentTo(r.phone);
        setCsOtp("");
        setCsStep("otp");
        return;
      }
      if (isCs && csStep === "otp") {
        await api("/api/member/broker/coinswitch", { step: "verify", otp: csOtp });
        setCsPin("");
        setCsStep("pin");
        return;
      }
      const r = isXm
        ? await api("/api/member/broker/xm", { loginId, intent, next })
        : isCs
          ? await api("/api/member/broker/coinswitch", { step: "pin", pin: csPin })
          : await api("/api/member/broker/elefin", { email, intent, next });
      handle(r);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  }

  const resetToForm = async () => {
    await api("/api/member/pending", {}).catch(() => {});
    setStep({ kind: "form" });
    setError("");
    setCsStep("phone");
  };

  if (step.kind === "otp") return <EmailCode email={step.email} retryAfter={step.retryAfter} onDone={onDone} onBack={resetToForm} notify={notify} />;
  if (step.kind === "telegram") return <TelegramConfirm username={step.username} onBack={resetToForm} />;
  if (step.kind === "rejected") return <RejectionView r={step.r} supportUrl={options.supportUrl} signedIn={intent === "connect"} onBack={() => setStep({ kind: "form" })} />;

  const minLots = isXm ? options.minLots.xm : options.minLots.elefin;
  const signupUrl = options.signup[broker];
  const loginWord = intent === "login" ? "Log in" : "Connect";

  const pick = (x: Broker) => {
    setBroker(x);
    setError("");
    setCsStep("phone");
  };
  const signupLine = signupUrl ? (
    <p className="text-sm text-body">
      Not {article(broker)} {BROKER_NAME[broker]} client yet?{" "}
      <a href={signupUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-ink/30 underline-offset-4 transition-colors hover:text-accent-ink hover:decoration-accent">
        Open {article(broker)} {BROKER_NAME[broker]} account
      </a>
      .
    </p>
  ) : null;

  const fieldEl = (
    <>
      {isCs ? (
        csStep === "phone" ? (
          <label className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-body">
            CoinSwitch phone number
            <IconField icon={Phone} type="tel" required autoFocus autoComplete="tel" placeholder="+91 98765 43210" value={csPhone} onChange={(e) => setCsPhone(e.target.value.replace(/[^\d+\s-]/g, ""))} />
          </label>
        ) : csStep === "otp" ? (
          <>
            <label className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-body">
              SMS code from CoinSwitch
              <IconField
                icon={MessageSquare}
                required
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6-digit code"
                className="tracking-[0.2em]"
                value={csOtp}
                onChange={(e) => setCsOtp(e.target.value.replace(/\D/g, "").slice(0, 8))}
              />
            </label>
            <p className="mt-2.5 text-sm text-muted">
              Sent to {csSentTo}.{" "}
              <TextButton
                onClick={() => {
                  setCsStep("phone");
                  setError("");
                }}
              >
                Change number
              </TextButton>
            </p>
          </>
        ) : (
          <>
            <label className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-body">
              CoinSwitch PIN
              <IconField
                icon={KeyRound}
                type="password"
                required
                autoFocus
                inputMode="numeric"
                autoComplete="off"
                placeholder="Your PIN"
                className="tracking-[0.3em]"
                value={csPin}
                onChange={(e) => setCsPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              />
            </label>
            <p className="mt-2.5 text-sm text-muted">The PIN you use to open the CoinSwitch app. It goes only to CoinSwitch and is never saved.</p>
          </>
        )
      ) : isXm ? (
        <label className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-body">
          XM MT5 account ID
          <IconField icon={Hash} inputMode="numeric" required autoFocus autoComplete="off" placeholder="e.g. 430464082" value={loginId} onChange={(e) => setLoginId(e.target.value.replace(/[^\d ]/g, ""))} />
        </label>
      ) : (
        <label className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-body">
          Elefin account email
          <IconField icon={Mail} type="email" required autoFocus autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
      )}
    </>
  );
  const submitEl = (
    <button className={cn(primaryBtn, "mt-6")} disabled={loading}>
        {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {loading
          ? isCs && csStep === "phone"
            ? "Sending code"
            : isCs && csStep === "otp"
              ? "Checking code"
              : "Checking your account"
          : isCs && csStep === "phone"
            ? "Send code"
            : isCs && csStep === "otp"
              ? "Continue"
              : layout === "page"
                ? "Continue"
                : loginWord}
        {!loading && <ArrowRight className="size-4" aria-hidden />}
    </button>
  );
  const hint = isCs
    ? "Confirm with your CoinSwitch phone number, SMS code and PIN. This proves the account is yours; we never keep your CoinSwitch login."
    : isXm
      ? `Enter the MT5 account ID of your XM account (you’ll find it in the XM Members Area).${minLots > 0 ? ` The 5X Traders community needs at least ${minLots} lot${minLots === 1 ? "" : "s"} traded.` : ""}`
      : `Use the email of your Elefin trading account.${options.emailOtp ? " We’ll email you a 6-digit code to confirm it’s yours." : ""}`;

  if (layout === "page") {
    const page = PAGE_COPY[broker];
    const title = isCs ? (csStep === "otp" ? "Enter the SMS code" : csStep === "pin" ? "Enter your CoinSwitch PIN" : page.title) : page.title;
    return (
      <form onSubmit={submit} noValidate>
        <Heading icon={page.icon} title={title}>
          {page.text}
        </Heading>

        {brokers.length > 1 && (
          <div className="mb-6">
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-body">Your broker</span>
            <BrokerPicker brokers={brokers} value={broker} onChange={pick} className="mt-2.5" />
          </div>
        )}

        {fieldEl}
        {error && <ErrorText>{error}</ErrorText>}
        {!error && <p className="mt-2.5 text-[13px] leading-relaxed text-muted">{hint}</p>}
        {submitEl}
        {signupLine && <div className="mt-4 text-center">{signupLine}</div>}
        {extra}
      </form>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      {onBack && (
        <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-body transition-colors hover:text-ink">
          <ArrowLeft className="size-3.5" aria-hidden /> All sign-in options
        </button>
      )}
      {bare && heading ? (
        <>
          <div className="font-display text-lg font-bold tracking-tight text-ink">{heading.title}</div>
          <p className="mb-5 mt-1 max-w-[60ch] text-sm leading-relaxed text-body">{heading.text}</p>
        </>
      ) : bare ? (
        <p className="mb-6 text-[15px] leading-relaxed text-body">Use an account you opened under Yash Gupta’s partner link. Every connected account counts towards your products.</p>
      ) : (
        <Heading icon={BadgeCheck} title={heading?.title ?? (fixedBroker ? `${loginWord} with ${BROKER_NAME[broker]}` : intent === "login" ? "Log in with your broker" : "Connect a broker account")}>
          {heading ? heading.text : intent === "login"
            ? "Use the trading account you opened under Yash Gupta’s partner link. We check it with the broker in seconds."
            : "Add another account you opened under Yash Gupta’s partner link. Your eligibility counts every connected account."}
        </Heading>
      )}

      {brokers.length > 1 && (
        <div className="mb-6">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-body">Your broker</span>
          <BrokerPicker brokers={brokers} value={broker} onChange={pick} className="mt-2" />
        </div>
      )}

      {fieldEl}
      {error && <ErrorText>{error}</ErrorText>}

      {submitEl}

      <Foot>
        <p>{hint}</p>
        {signupLine}
      </Foot>
    </form>
  );
}

/* ---------------------------------------------------------------- broker picker */

/** Segmented pill: one blue indicator that slides to the chosen broker. */
function BrokerPicker({ brokers, value, onChange, className }: { brokers: Broker[]; value: Broker; onChange: (b: Broker) => void; className?: string }) {
  const index = Math.max(0, brokers.indexOf(value));
  return (
    <div role="radiogroup" aria-label="Broker" className={cn("relative flex rounded-full border border-line bg-white p-1", className)}>
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 rounded-full bg-gradient-to-r from-[#1d4ed8] via-[#2563eb] to-[#38bdf8] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        style={{ width: `calc((100% - 0.5rem) / ${brokers.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {brokers.map((x) => {
        const on = value === x;
        return (
          <button
            key={x}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(x)}
            className={cn("relative h-11 flex-1 rounded-full text-[15px] font-semibold transition-colors duration-300", on ? "text-white" : "text-body hover:text-ink")}
          >
            {BROKER_NAME[x]}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- email code */

function EmailCode({ email, retryAfter, onDone, onBack, notify }: { email: string; retryAfter: number; onDone: (r: DoneResult) => void; onBack: () => void; notify: Notify }) {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(retryAfter);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function verify(value: string) {
    if (loading || value.length !== 6) return;
    setLoading(true);
    setError("");
    try {
      const r = await api<DoneResult>("/api/member/otp/verify", { code: value });
      onDone(r);
    } catch (err) {
      if (err instanceof ApiError && err.data.restart) {
        notify(err.message, "error");
        onBack();
        return;
      }
      setError((err as Error).message);
      setCode("");
    } finally {
      setLoading(false);
    }
  }

  async function resend() {
    try {
      await api("/api/member/otp/resend", {});
      notify("A new code is on its way.");
      setCooldown(60);
    } catch (err) {
      const ra = err instanceof ApiError ? Number(err.data.retryAfter) : 0;
      if (ra) setCooldown(ra);
      notify((err as Error).message, "error");
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void verify(code);
      }}
    >
      <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-body transition-colors hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden /> Change email
      </button>
      <Heading icon={Mail} title="Check your inbox">
        We sent a 6-digit code to <span className="font-semibold text-ink">{email}</span>. Enter it to confirm the email is yours.
      </Heading>

      <OtpInput
        value={code}
        onChange={(v) => {
          setCode(v);
          if (error) setError("");
        }}
        onComplete={verify}
        disabled={loading}
        invalid={!!error}
        autoFocus
      />
      {error && <ErrorText>{error}</ErrorText>}

      <button className={cn(primaryBtn, "mt-6")} disabled={loading || code.length !== 6}>
        {loading && <Loader2 className="size-4 animate-spin" aria-hidden />} Verify
      </button>

      <Foot>
        <p>
          Didn’t get it? Check your spam folder, or {cooldown > 0 ? <span className="tabular-nums">send a new code in {cooldown}s</span> : <TextButton onClick={resend}>send a new code</TextButton>}.
        </p>
      </Foot>
    </form>
  );
}

/* ---------------------------------------------------------------- Telegram confirmation */

function TelegramConfirm({ username, onBack }: { username: string | null; onBack: () => void }) {
  return (
    <div>
      <Heading icon={ShieldCheck} title="Confirm it’s you">
        This broker account is protected by the Telegram account linked to it{username ? ` (${username})` : ""}. Confirm in Telegram to continue.
      </Heading>
      <TelegramButton purpose="confirm" label="Confirm with Telegram" className={primaryBtn} />
      <Foot>
        <p>We never see your Telegram password or your chats.</p>
        <p>
          Not your account? <TextButton onClick={onBack}>Use a different account</TextButton>
        </p>
      </Foot>
    </div>
  );
}

/* ---------------------------------------------------------------- rejection */

function RejectionView({ r, supportUrl, signedIn, onBack }: { r: Rejection; supportUrl: string; signedIn: boolean; onBack: () => void }) {
  const name = BROKER_NAME[r.broker];
  const title = r.code === "not_found" ? "Account not found" : r.code === "taken" ? "Already linked" : "Access unavailable";
  return (
    <div>
      <Heading icon={r.code === "not_found" ? UserPlus : Lock} title={title}>
        {r.message}
      </Heading>
      {r.code === "not_found" && r.signupUrl && (
        <a href={r.signupUrl} target="_blank" rel="noopener noreferrer" className={primaryBtn}>
          Open {article(r.broker)} {name} account <ExternalLink className="size-4" aria-hidden />
        </a>
      )}
      {r.code !== "not_found" && signedIn && (
        <button type="button" onClick={() => openSupport({ view: "new", subject: "Broker accounts" })} className={primaryBtn}>
          Contact support <LifeBuoy className="size-4" aria-hidden />
        </button>
      )}
      {r.code !== "not_found" && !signedIn && supportUrl && (
        <a href={supportUrl} target="_blank" rel="noopener noreferrer" className={primaryBtn}>
          Contact support <ExternalLink className="size-4" aria-hidden />
        </a>
      )}
      <Foot>
        <p>
          {r.broker === "xm" ? "Have a different XM account?" : r.broker === "coinswitch" ? "Used a different CoinSwitch account?" : "Used a different email with Elefin?"}{" "}
          <TextButton onClick={onBack}>Try again</TextButton>
        </p>
      </Foot>
    </div>
  );
}
