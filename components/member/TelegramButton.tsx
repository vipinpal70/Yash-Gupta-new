"use client";

import { ExternalLink, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../ui";
import { api } from "../videos/api";
import { TelegramIcon } from "./kit";

/*
 * "Log in with Telegram" (lib/member/telegramLogin.ts): asks the server for a request, opens the 5X Traders bot with
 * the start link, then polls until the person taps Start and "Yes" in Telegram. On success the browser goes to
 * the page the server returns. Works for login, connect (signed-in member) and confirm (pending broker sign-in).
 */

type Purpose = "login" | "connect" | "confirm";
type Poll = { state: "waiting" | "opened" } | { state: "done"; next: string } | { state: "error"; message: string; next?: string };

const POLL_MS = 2000;

export default function TelegramButton({
  purpose,
  next = "",
  label = "Log in with Telegram",
  className,
  iconClassName = "size-5",
  variant = "button",
}: {
  purpose: Purpose;
  next?: string;
  label?: string;
  /** Classes of the trigger (button or link). */
  className?: string;
  iconClassName?: string;
  /** "link": an inline text link that opens the same waiting box. */
  variant?: "button" | "link";
}) {
  const [phase, setPhase] = useState<"idle" | "starting" | "waiting" | "opened" | "finishing">("idle");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const token = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopped = useRef(false);

  const stop = useCallback(() => {
    stopped.current = true;
    if (timer.current) clearTimeout(timer.current);
  }, []);
  useEffect(() => stop, [stop]);

  const poll = useCallback(async () => {
    if (stopped.current) return;
    try {
      const r = await api<Poll>("/api/member/telegram/poll", { token: token.current });
      if (stopped.current) return;
      if (r.state === "done") {
        stop();
        setPhase("finishing");
        window.location.assign(r.next);
        return;
      }
      if (r.state === "error") {
        stop();
        setPhase("idle");
        setError(r.message);
        return;
      }
      setPhase(r.state === "opened" ? "opened" : "waiting");
    } catch {
      // Network hiccup: keep polling.
    }
    timer.current = setTimeout(poll, POLL_MS);
  }, [stop]);

  async function start() {
    setError("");
    setPhase("starting");
    // Open the tab now, inside the click, so pop-up blockers allow it; point it at Telegram once we have the link.
    const tab = typeof window !== "undefined" ? window.open("", "_blank") : null;
    try {
      const r = await api<{ token: string; url: string }>("/api/member/telegram/start", { purpose, next });
      token.current = r.token;
      setUrl(r.url);
      // Pop-ups blocked: the waiting box below has an "Open Telegram" link to tap instead.
      if (tab) tab.location.href = r.url;
      stopped.current = false;
      setPhase("waiting");
      timer.current = setTimeout(poll, POLL_MS);
    } catch (e) {
      tab?.close();
      setPhase("idle");
      setError((e as Error).message || "Telegram login isn’t available right now.");
    }
  }

  function cancel() {
    stop();
    setPhase("idle");
  }

  if (phase === "waiting" || phase === "opened" || phase === "finishing") {
    return (
      <div className="rounded-2xl border border-line bg-white p-4 text-left" role="status" aria-live="polite">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#229ED9]/10 text-[#229ED9]">
            {phase === "finishing" ? <Loader2 className="size-4 animate-spin" /> : <TelegramIcon className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-ink">
              {phase === "finishing" ? "Logging you in…" : phase === "opened" ? "Almost there: tap “Yes, it’s me” in Telegram" : "Waiting for you in Telegram…"}
            </p>
            {phase !== "finishing" && (
              <ol className="mt-1.5 list-decimal space-y-0.5 pl-4 text-sm text-body">
                <li className={cn(phase === "opened" && "text-muted line-through")}>Tap Start in the bot</li>
                <li>Tap “Yes, it’s me”</li>
              </ol>
            )}
          </div>
          {phase !== "finishing" && (
            <button type="button" onClick={cancel} aria-label="Cancel" className="grid size-7 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink">
              <X className="size-4" />
            </button>
          )}
        </div>
        {phase !== "finishing" && url && (
          <div className="mt-3 flex items-center gap-2 border-t border-line pt-3 text-sm">
            <Loader2 className="size-3.5 animate-spin text-muted" aria-hidden />
            <span className="flex-1 text-muted">This page updates by itself.</span>
            <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">
              Open Telegram <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {variant === "link" ? (
        <button type="button" onClick={start} disabled={phase === "starting"} className={cn("font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink", className)}>
          {label}
        </button>
      ) : (
        <button type="button" onClick={start} disabled={phase === "starting"} className={className}>
          {phase === "starting" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <TelegramIcon className={iconClassName} />}
          {phase === "starting" ? "Opening Telegram…" : label}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-loss">
          {error}
        </p>
      )}
    </>
  );
}
