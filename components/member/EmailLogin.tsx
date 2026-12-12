"use client";

import { ArrowLeft, ArrowRight, Loader2, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import OtpInput from "../videos/OtpInput";
import { api, ApiError } from "../videos/api";
import { cn } from "../ui";
import { ErrorText, Foot, Heading, IconField, primaryBtn, TextButton } from "./kit";

/**
 * Member login: email → 6-digit code → signed in (new emails get an account). Talks to /api/member/email/start and
 * /api/member/email/verify. `extra` renders under the email step (Telegram login, footer links).
 */
export default function EmailLogin({ next, onDone, extra }: { next: string; onDone: (next: string) => void; extra?: React.ReactNode }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    setError("");
    try {
      const r = await api<{ email: string; retryAfter: number }>("/api/member/email/start", { email });
      setEmail(r.email);
      setCode("");
      setCooldown(r.retryAfter || 60);
      setStep("code");
    } catch (err) {
      const ra = err instanceof ApiError ? Number(err.data.retryAfter) : 0;
      if (ra) setCooldown(ra);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function verify(value: string) {
    if (value.length !== 6 || loading) return;
    setLoading(true);
    setError("");
    try {
      const r = await api<{ next: string }>("/api/member/email/verify", { email, code: value, next });
      onDone(r.next || next);
    } catch (err) {
      if (err instanceof ApiError && err.data.restart) {
        setStep("email");
        setCode("");
      }
      setError((err as Error).message);
      setLoading(false);
    }
  }

  if (step === "code") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void verify(code);
        }}
      >
        <button
          type="button"
          onClick={() => {
            setStep("email");
            setError("");
          }}
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-body transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> Change email
        </button>
        <Heading icon={Mail} title="Check your inbox">
          We sent a 6-digit code to <span className="font-semibold text-ink">{email}</span>. Enter it to log in.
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
          {loading && <Loader2 className="size-4 animate-spin" aria-hidden />} {loading ? "Logging in" : "Log in"}
        </button>
        <Foot>
          <p>
            Didn’t get it? Check your spam folder, or{" "}
            {cooldown > 0 ? <span className="tabular-nums">send a new code in {cooldown}s</span> : <TextButton onClick={() => void send()}>send a new code</TextButton>}.
          </p>
        </Foot>
      </form>
    );
  }

  return (
    <>
    <form onSubmit={send}>
      <Heading title="Log in">Enter your email and we’ll send you a 6-digit code. New here? The same steps create your account.</Heading>
      <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
        Email
        <IconField icon={Mail} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" autoFocus required />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      <button className={cn(primaryBtn, "mt-5")} disabled={loading || !email.trim()}>
        {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {loading ? "Sending code" : "Continue"} {!loading && <ArrowRight className="size-4" aria-hidden />}
      </button>
    </form>
    {extra}
    </>
  );
}
