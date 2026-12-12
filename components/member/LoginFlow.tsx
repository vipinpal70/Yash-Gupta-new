"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Loader2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { LoginOptions } from "./BrokerConnect";
import EmailLogin from "./EmailLogin";
import { ErrorText, Heading, outlineBtn, primaryBtn } from "./kit";
import TelegramButton from "./TelegramButton";

/**
 * The login form (full-screen page): email + code, with Telegram for members whose profile has it. Broker accounts
 * aren't a way to log in any more; they're connected from My account to unlock products.
 */
export default function LoginFlow({ options, next, tgError }: { options: LoginOptions; next: string; tgError: string | null }) {
  const [error] = useState(tgError ?? "");
  const [signingIn, setSigningIn] = useState(false);

  // Telegram Login comes back with ?tg_error=…: keep the message, tidy the URL.
  useEffect(() => {
    if (!tgError) return;
    const q = new URLSearchParams(window.location.search);
    q.delete("tg_error");
    const qs = q.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [tgError]);

  function done(to: string) {
    setSigningIn(true);
    // Full navigation so the header and server pages see the new session.
    window.location.assign(to || next);
  }

  const footEl = (
    <div className="mt-6 grid gap-1.5 text-center text-sm text-muted">
      <Link href="/" className="transition-colors hover:text-ink">
        Back to website
      </Link>
      {options.supportUrl && (
        <a href={options.supportUrl} target="_blank" rel="noopener noreferrer" className="text-xs transition-colors hover:text-ink">
          Trouble signing in? Contact support
        </a>
      )}
    </div>
  );

  const telegramEl = options.telegram ? (
    <>
      <div className="my-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>
      <TelegramButton purpose="login" next={next} className={outlineBtn} iconClassName="size-5 text-[#229ED9]" />
    </>
  ) : null;

  return (
    <div className="relative">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={signingIn ? "in" : "form"} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22, ease: "easeOut" }}>
          {signingIn ? (
            <div className="flex flex-col items-center py-12 text-center">
              <Loader2 className="size-6 animate-spin text-accent" aria-hidden />
              <p className="mt-4 font-semibold text-ink">Signing you in…</p>
            </div>
          ) : options.emailOtp ? (
            <>
              {error && <div className="mb-5">{<ErrorText>{error}</ErrorText>}</div>}
              <EmailLogin
                next={next}
                onDone={done}
                extra={
                  <>
                    {telegramEl}
                    {footEl}
                  </>
                }
              />
            </>
          ) : options.telegram ? (
            <>
              <Heading icon={ShieldCheck} title="Log in with Telegram">
                Email sign-in is paused for now. Members can log in with the Telegram account linked to their profile.
              </Heading>
              {error && <ErrorText>{error}</ErrorText>}
              <div className="mt-2">
                <TelegramButton purpose="login" next={next} className={primaryBtn} />
              </div>
              {footEl}
            </>
          ) : (
            <>
              <Heading icon={ShieldCheck} title="Log in">
                Signing in isn’t available right now. Please check back a little later.
              </Heading>
              {footEl}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
