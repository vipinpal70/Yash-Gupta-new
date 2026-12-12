"use client";

import { AlertTriangle, ArrowUpRight, BadgeCheck, CheckCircle2, Loader2, LogIn, Send, ShieldX } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { CommunityStatus } from "@/lib/community/status";
import { btnClass, ButtonLink, cn } from "../ui";
import { DiscordIcon } from "../member/CommunityJoin";
import { TelegramIcon } from "../member/kit";
import TelegramButton from "../member/TelegramButton";

/*
 * "Join the 5X Traders community" panel, shared by /community and the account page.
 * Talks to the contract in app/api/community/*:
 *   GET  /api/community/status            → eligibility + Discord / Telegram membership
 *   GET  /api/community/discord/start     → Login with Discord (comes back with ?community=discord_joined | ?community_error=…)
 *   POST /api/community/telegram/invite   → { url } personal join-request link, approved by the community bot
 */

export type JoinPanelProps = {
  /** Server-rendered status, to avoid a loading flash (optional). */
  initial?: CommunityStatus | null;
  signedIn: boolean;
  /** Community bot username, for the "start the bot" alternative when signed out. */
  botUsername?: string | null;
  /** Where Discord comes back to (a path on this site). */
  returnTo?: string;
  className?: string;
};

type Flash = { tone: "gain" | "loss"; text: string } | null;

const BRAND = {
  discord: { bg: "bg-[#5865F2]", name: "Discord server" },
  telegram: { bg: "bg-[#229ED9]", name: "Private Telegram group" },
} as const;

/** One place to join (Discord or the Telegram group): brand tile, status, a line of text and one action. */
function ChannelCard({ brand, state, children, action }: { brand: keyof typeof BRAND; state: "joined" | "open" | "locked" | "removed"; children: React.ReactNode; action?: React.ReactNode }) {
  const b = BRAND[brand];
  const pill =
    state === "joined" ? (
      <span className="inline-flex items-center gap-1 rounded-full bg-gain-soft px-2.5 py-0.5 text-xs font-semibold text-gain">
        <CheckCircle2 className="size-3" aria-hidden /> Joined
      </span>
    ) : state === "removed" ? (
      <span className="rounded-full bg-loss-soft px-2.5 py-0.5 text-xs font-semibold text-loss">Removed</span>
    ) : state === "locked" ? (
      <span className="rounded-full bg-soft px-2.5 py-0.5 text-xs font-semibold text-muted">Locked</span>
    ) : (
      <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent-ink">Ready to join</span>
    );
  return (
    <div className="flex min-w-0 flex-col rounded-[1.5rem] border border-line bg-white p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl text-white", b.bg)}>
          {brand === "discord" ? <DiscordIcon className="size-5" /> : <TelegramIcon className="size-5" />}
        </span>
        {pill}
      </div>
      <h3 className="mt-4 font-display text-lg font-bold tracking-tight text-ink">{b.name}</h3>
      <div className="mt-1 text-sm leading-relaxed text-body">{children}</div>
      {action && <div className="mt-auto pt-5">{action}</div>}
    </div>
  );
}

export default function JoinPanel({ initial = null, signedIn, botUsername, returnTo = "/community", className }: JoinPanelProps) {
  const [status, setStatus] = useState<CommunityStatus | null>(initial);
  const [authed, setAuthed] = useState(signedIn);
  const [loading, setLoading] = useState(signedIn && !initial);
  const [flash, setFlash] = useState<Flash>(null);
  const [invite, setInvite] = useState<{ url: string } | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/community/status", { cache: "no-store", credentials: "same-origin" });
      if (res.status === 401) {
        setAuthed(false);
        setStatus(null);
        return;
      }
      const body = (await res.json()) as ({ ok: true } & CommunityStatus) | { ok: false; message?: string };
      if (body.ok) {
        const { ok: _ok, ...rest } = body;
        setStatus(rest);
      } else setFlash({ tone: "loss", text: body.message ?? "Couldn’t load your community status." });
    } catch {
      setFlash({ tone: "loss", text: "Couldn’t load your community status. Check your connection and refresh." });
    } finally {
      setLoading(false);
    }
  }, []);

  // Coming back from Discord: show the result once, then clean the address bar.
  useEffect(() => {
    const url = new URL(window.location.href);
    const ok = url.searchParams.get("community");
    const err = url.searchParams.get("community_error");
    if (ok === "discord_joined") setFlash({ tone: "gain", text: "You’re in! You’ve been added to the 5X Traders Discord server. Open Discord to say hello." });
    else if (err) setFlash({ tone: "loss", text: err });
    if (ok || err) {
      url.searchParams.delete("community");
      url.searchParams.delete("community_error");
      window.history.replaceState(null, "", url.pathname + (url.search ? url.search : "") + url.hash);
    }
    if (signedIn && (!initial || ok || err)) void load();
  }, [signedIn, initial, load]);

  async function getInvite() {
    setInviteBusy(true);
    setInviteError(null);
    try {
      const res = await fetch("/api/community/telegram/invite", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" });
      const body = (await res.json().catch(() => null)) as { ok: boolean; url?: string; message?: string } | null;
      if (res.status === 401) {
        setAuthed(false);
        return;
      }
      if (body?.ok && body.url) setInvite({ url: body.url });
      else setInviteError(body?.message ?? "Couldn’t create your invite link. Please try again.");
    } catch {
      setInviteError("Couldn’t reach the website. Check your connection and try again.");
    } finally {
      setInviteBusy(false);
    }
  }

  const botHref = botUsername ? `https://t.me/${botUsername.replace(/^@/, "")}` : null;

  if (!authed) {
    return (
      <div className={cn("rounded-[1.75rem] border border-line bg-white p-6 sm:p-8", className)}>
        <h3 className="font-display text-2xl font-bold tracking-tight">Join in two minutes</h3>
        <p className="mt-2 text-body">
          Log in and connect the broker account you opened under Yash’s partner link. If it meets the requirements, you can join the Discord server and the private Telegram group right away.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href={`/login?next=${encodeURIComponent(returnTo)}`} size="lg">
            <LogIn className="size-4" aria-hidden /> Log in to join
          </ButtonLink>
          {botHref && (
            <ButtonLink href={botHref} external variant="outline" size="lg">
              <Send className="size-4" aria-hidden /> Or start the community bot
            </ButtonLink>
          )}
        </div>
      </div>
    );
  }

  const full = "h-11 w-full";
  const tgBot = (status?.botUsername ?? botUsername ?? "").replace(/^@/, "");

  return (
    <div className={cn("grid min-w-0 gap-4", className)} aria-busy={loading}>
      {flash && (
        <div role="status" className={cn("flex items-start gap-2 rounded-2xl px-4 py-3 text-sm", flash.tone === "gain" ? "bg-gain-soft text-gain" : "bg-loss-soft text-loss")}>
          {flash.tone === "gain" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span>{flash.text}</span>
        </div>
      )}

      {loading || !status ? (
        <div className="flex items-center gap-3 rounded-[1.5rem] border border-line bg-white px-6 py-10 text-sm text-muted">
          <Loader2 className="size-5 animate-spin" aria-hidden /> Checking your access…
        </div>
      ) : (
        <>
          {/* ---------- status ---------- */}
          {status.eligible ? (
            <div className="flex items-start gap-3.5 rounded-[1.5rem] bg-[#0b1220] px-5 py-4 text-white sm:items-center sm:px-6 sm:py-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-gain text-white">
                <BadgeCheck className="size-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <div className="font-display text-lg font-bold tracking-tight">You’re verified</div>
                <div className="text-sm text-white/65">Join both places below. Each join link is personal and works once.</div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4 rounded-[1.5rem] border border-line bg-white px-5 py-4 sm:flex-row sm:items-center sm:px-6 sm:py-5">
              <span className="hidden size-10 shrink-0 place-items-center rounded-full bg-[#fff4dc] text-[#9a6700] sm:grid">
                <ShieldX className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-lg font-bold tracking-tight text-ink">Not eligible yet</div>
                <div className="text-sm text-body">{status.reason ?? "Your account doesn’t meet the community requirements yet."}</div>
              </div>
              <ButtonLink href="/account#brokers" variant="outline" className="h-10 shrink-0 whitespace-nowrap">
                Check my account <ArrowUpRight className="size-4" aria-hidden />
              </ButtonLink>
            </div>
          )}

          {/* ---------- the two places ---------- */}
          {status.discord.enabled || status.telegram.enabled ? (
            <div className="grid gap-4 md:grid-cols-2">
              {status.discord.enabled && (
                <ChannelCard
                  brand="discord"
                  state={status.discord.joined ? "joined" : status.discord.status === "banned" ? "removed" : status.eligible ? "open" : "locked"}
                  action={
                    status.discord.joined ? (
                      <a href="https://discord.com/app" target="_blank" rel="noopener noreferrer" className={cn(btnClass("outline"), full)}>
                        Open Discord <ArrowUpRight className="size-4" aria-hidden />
                      </a>
                    ) : status.discord.status === "banned" ? null : status.eligible ? (
                      <a href={`/api/community/discord/start?next=${encodeURIComponent(returnTo)}`} className={cn(btnClass("primary"), full)}>
                        Join the Discord server
                      </a>
                    ) : (
                      <button type="button" disabled className={cn(btnClass("outline"), full, "cursor-not-allowed opacity-60")}>
                        Join the Discord server
                      </button>
                    )
                  }
                >
                  {status.discord.joined
                    ? `You’re in${status.discord.username ? ` as ${status.discord.username}` : ""}. Daily outlooks and setups are waiting.`
                    : status.discord.status === "banned"
                      ? "Your access to the Discord server has been removed. Contact support if you think this is a mistake."
                      : "Log in with Discord and you’re added to the server automatically."}
                </ChannelCard>
              )}

              {status.telegram.enabled && (
                <ChannelCard
                  brand="telegram"
                  state={status.telegram.joined ? "joined" : status.telegram.status === "banned" ? "removed" : status.eligible ? "open" : "locked"}
                  action={
                    status.telegram.joined || status.telegram.status === "banned" ? null : !status.telegram.telegramLinked ? (
                      <TelegramButton purpose="connect" next={returnTo} label="Connect Telegram" className={cn(btnClass(status.eligible ? "primary" : "outline"), full)} iconClassName="size-4" />
                    ) : invite ? (
                      <a href={invite.url} target="_blank" rel="noopener noreferrer" className={cn(btnClass("primary"), full)}>
                        Open the group <ArrowUpRight className="size-4" aria-hidden />
                      </a>
                    ) : (
                      <button type="button" onClick={getInvite} disabled={!status.eligible || inviteBusy} className={cn(btnClass(status.eligible ? "primary" : "outline"), full, !status.eligible && "cursor-not-allowed opacity-60")}>
                        {inviteBusy && <Loader2 className="size-4 animate-spin" aria-hidden />} Get my invite link
                      </button>
                    )
                  }
                >
                  {status.telegram.joined
                    ? "You’re in the group. Open Telegram to see the latest posts."
                    : status.telegram.status === "banned"
                      ? "Your access to the Telegram group has been removed. Contact support if you think this is a mistake."
                      : !status.telegram.telegramLinked
                        ? "Connect your Telegram first, so the community bot recognises you when you ask to join."
                        : invite
                          ? "Tap Open the group, then Request to join. The bot approves you in a few seconds."
                          : "Get a personal invite link. You request to join and the community bot approves you automatically."}
                  {inviteError && <span className="mt-2 block text-loss">{inviteError}</span>}
                </ChannelCard>
              )}
            </div>
          ) : (
            <div className="rounded-[1.5rem] border border-line bg-white px-6 py-8 text-sm text-body">Joining is closed right now. Please check back later.</div>
          )}

          {tgBot && (
            <p className="px-1 text-sm text-muted">
              Prefer Telegram?{" "}
              <a href={`https://t.me/${tgBot}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">
                @{tgBot}
              </a>{" "}
              sends the same join links in the chat.
            </p>
          )}
        </>
      )}
    </div>
  );
}
