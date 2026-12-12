"use client";

import { CheckCircle2, Loader2, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../ui";
import { emitToast, smallBtn, TelegramIcon } from "./kit";
import TelegramButton from "./TelegramButton";

/*
 * Join buttons of the 5X Traders community card. The joining itself is served by the community API
 * (app/api/community/*, built separately):
 *   GET  /api/community/status          → eligibility + Discord / Telegram group state
 *   GET  /api/community/discord/start   → browser navigation to Discord, back to /account?community=…
 *   POST /api/community/telegram/invite → { ok, url } personal invite link
 * While that API isn't there (404) this shows a quiet "being set up" note instead.
 */

type Status = {
  ok: boolean;
  eligible: boolean;
  reason: string | null;
  discord: { enabled: boolean; joined: boolean; username: string | null; status: string | null };
  telegram: { enabled: boolean; telegramLinked: boolean; joined: boolean; status: string | null };
  botUsername: string | null;
};

export function DiscordIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.89 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1 0-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.07 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1 0 .13c-.6.35-1.22.64-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 0 0 .09.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42Z" />
    </svg>
  );
}

export default function CommunityJoin({ eligible, telegramConnected, canConnectTelegram }: { eligible: boolean; telegramConnected: boolean; canConnectTelegram: boolean }) {
  const [state, setState] = useState<"loading" | "unavailable" | "ready">("loading");
  const [status, setStatus] = useState<Status | null>(null);
  const [inviting, setInviting] = useState(false);
  const [joiningDiscord, setJoiningDiscord] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/community/status", { cache: "no-store" });
        const data = (await res.json().catch(() => null)) as Status | null;
        if (!alive) return;
        if (!res.ok || !data || data.ok === false || !data.discord || !data.telegram) return setState("unavailable");
        setStatus(data);
        setState("ready");
      } catch {
        if (alive) setState("unavailable");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function invite() {
    setInviting(true);
    try {
      const res = await fetch("/api/community/telegram/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; url?: string; message?: string } | null;
      if (res.status === 404 && !data) throw new Error("Joining the Telegram group is being set up. Please check back soon.");
      if (!res.ok || !data?.ok || !data.url) throw new Error(data?.message || "We couldn’t create your invite link. Please try again.");
      window.location.assign(data.url);
    } catch (err) {
      emitToast((err as Error).message, "error");
      setInviting(false);
    }
  }

  if (state === "loading") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Checking community access
      </p>
    );
  }
  if (state === "unavailable" || !status) {
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-soft px-4 py-3 text-sm text-body">
        <Settings2 className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden /> Community joining is being set up. Check back soon.
      </p>
    );
  }

  const ok = status.eligible && eligible;
  const bot = status.botUsername?.replace(/^@/, "") || null;
  const tgLinked = status.telegram.telegramLinked || telegramConnected;
  const nothing = !status.discord.enabled && !status.telegram.enabled;

  return (
    <div className="grid gap-2.5">
      {nothing && <p className="text-sm text-muted">Joining opens here soon.</p>}

      {status.discord.enabled &&
        (status.discord.joined ? (
          <Joined icon={<DiscordIcon className="size-4" />} text={`Discord server joined${status.discord.username ? ` as ${status.discord.username}` : ""}`} />
        ) : ok ? (
          <a href="/api/community/discord/start" onClick={() => setJoiningDiscord(true)} className={cn(smallBtn, "h-10 w-full", joiningDiscord && "pointer-events-none opacity-70")}>
            {joiningDiscord ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <DiscordIcon className="size-4" />} Join Discord server
          </a>
        ) : null)}

      {status.telegram.enabled &&
        (status.telegram.joined ? (
          <Joined icon={<TelegramIcon className="size-4" />} text="Telegram group joined" />
        ) : ok && tgLinked ? (
          <button type="button" onClick={invite} disabled={inviting} className={cn(smallBtn, "h-10 w-full")}>
            {inviting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <TelegramIcon className="size-4" />} Join Telegram group
          </button>
        ) : ok && canConnectTelegram ? (
          <div className="text-sm text-muted">
            <TelegramButton purpose="connect" next="/account" label="Connect Telegram" variant="link" /> to join the Telegram group.
          </div>
        ) : null)}

      {bot && (
        <p className="text-sm text-muted">
          Or use the bot{" "}
          <a href={`https://t.me/${bot}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">
            @{bot}
          </a>
        </p>
      )}
    </div>
  );
}

function Joined({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-gain/20 bg-gain-soft/60 px-4 py-2.5 text-sm font-medium text-ink">
      <span className="text-gain">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{text}</span>
      <CheckCircle2 className="size-4 shrink-0 text-gain" aria-hidden />
    </div>
  );
}
