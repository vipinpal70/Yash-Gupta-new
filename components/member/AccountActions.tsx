"use client";

import { Loader2, LogOut, Plus, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import SiteModal from "../site/SiteModal";
import { cn } from "../ui";
import { api } from "../videos/api";
import BrokerConnect, { type DoneResult, type LoginOptions } from "./BrokerConnect";
import { emitToast, smallBtn, smallOutlineBtn } from "./kit";

/* The interactive bits of "My account" (the page itself is a server component). */

/** Shows the result of Telegram Login / community joining (?tg, ?tg_error, ?community, ?community_error) once, then tidies the URL. */
export function Flash({ botUsername }: { botUsername: string | null }) {
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const keys = ["tg", "tg_msg", "tg_error", "community", "community_error"];
    if (!keys.some((k) => q.has(k))) return;
    const tgError = q.get("tg_error");
    const communityError = q.get("community_error");
    const community = q.get("community");
    if (tgError) emitToast(tgError.slice(0, 300), "error");
    else if (q.get("tg") === "linked")
      emitToast(q.get("tg_msg") === "0" ? `Telegram connected. Open @${botUsername || "the bot"} and press Start so we can message you.` : "Telegram connected.", q.get("tg_msg") === "0" ? "info" : "success");
    if (communityError) emitToast(communityMessage(communityError), "error");
    else if (community) emitToast(community === "discord_joined" ? "You’ve joined the 5X Traders Discord server." : "Done.", "success");
    for (const k of keys) q.delete(k);
    const qs = q.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [botUsername]);
  return null;
}

function communityMessage(v: string) {
  // The community API may send a code or a sentence.
  if (/^[a-z_]+$/.test(v)) {
    const map: Record<string, string> = {
      not_eligible: "Your account doesn’t qualify for the 5X Traders community yet.",
      cancelled: "Discord login was cancelled.",
      access_denied: "Discord login was cancelled.",
      already_linked: "This Discord account is already linked to another member.",
      expired: "The Discord login expired. Please try again.",
    };
    return map[v] ?? "Joining the community didn’t work. Please try again.";
  }
  return v.slice(0, 300);
}

export function RefreshButton({ label = "Refresh eligibility", className, primary = false }: { label?: string; className?: string; primary?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const r = await api<{ products: Record<"vip" | "videos", { eligible: boolean }>; checkFailed: boolean }>("/api/member/refresh", {});
      router.refresh();
      const yes = [r.products.vip?.eligible && "5X Traders community", r.products.videos?.eligible && "Exclusive videos"].filter(Boolean);
      emitToast(
        r.checkFailed
          ? "Some brokers couldn’t be reached; we kept your last result for those accounts."
          : yes.length
            ? `Eligibility updated: you qualify for ${yes.join(" and ")}.`
            : "Eligibility updated.",
        r.checkFailed ? "info" : "success",
      );
    } catch (err) {
      emitToast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" onClick={run} disabled={busy} className={cn(primary ? smallBtn : smallOutlineBtn, className)}>
      <RefreshCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden /> {busy ? "Checking…" : label}
    </button>
  );
}

/** A button that asks "…?" in the site modal before running a sign-out action. */
function ConfirmSignOut({
  children,
  className,
  title,
  message,
  run,
}: {
  children: React.ReactNode;
  className: string;
  title: string;
  message: string;
  run: () => Promise<boolean | void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      <SiteModal open={open} onClose={() => !busy && setOpen(false)} title={title}>
        <p className="text-[15px] leading-relaxed text-body">{message}</p>
        <div className="mt-7 grid gap-2.5 sm:grid-cols-2">
          <button type="button" onClick={() => setOpen(false)} disabled={busy} className="inline-flex h-12 items-center justify-center gap-2.5 rounded-xl border border-line px-6 text-[15px] font-semibold text-ink transition-colors hover:bg-soft">
            Cancel
            <kbd className="hidden rounded-md border border-line bg-soft px-1.5 py-0.5 font-sans text-[11px] font-semibold leading-none text-muted sm:inline-block">Esc</kbd>
          </button>
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const keepOpen = await run();
              setBusy(false);
              if (!keepOpen) setOpen(false);
            }}
            className="btn-grad inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <LogOut className="size-4" aria-hidden />} {busy ? "Signing out" : "Sign out"}
          </button>
        </div>
      </SiteModal>
    </>
  );
}

export function SignOutButton({ className }: { className?: string }) {
  return (
    <ConfirmSignOut
      className={cn(smallOutlineBtn, className)}
      title="Sign out?"
      message="You’ll be signed out on this device. Log in again any time with your email."
      run={async () => {
        await api("/api/member/logout", {}).catch(() => {});
        window.location.assign("/");
        return true;
      }}
    >
      <LogOut className="size-3.5" aria-hidden /> Sign out
    </ConfirmSignOut>
  );
}

export function SignOutOthersButton({ count }: { count: number }) {
  const router = useRouter();
  if (count === 0) return null;
  return (
    <ConfirmSignOut
      className={smallOutlineBtn}
      title="Sign out other devices?"
      message={`Every other device logged in to your account (${count}) will be signed out. This one stays logged in.`}
      run={async () => {
        try {
          const r = await api<{ revoked: number }>("/api/member/logout-others", {});
          emitToast(`Signed out of ${r.revoked} other device${r.revoked === 1 ? "" : "s"}.`);
          router.refresh();
        } catch (err) {
          emitToast((err as Error).message, "error");
        }
      }}
    >
      Sign out of all other devices
    </ConfirmSignOut>
  );
}

export function RevokeSessionButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <ConfirmSignOut
      className={cn(smallOutlineBtn, "h-8 px-3 text-xs")}
      title="Sign out this device?"
      message="That device will be signed out of your account. Anyone using it will need to log in again."
      run={async () => {
        try {
          await api("/api/member/sessions/revoke", { id });
          emitToast("That device has been signed out.");
          router.refresh();
        } catch (err) {
          emitToast((err as Error).message, "error");
        }
      }}
    >
      Sign out
    </ConfirmSignOut>
  );
}

/** "Connect another broker": the same broker flows as the login page, attaching to the signed-in member. */
export function ConnectBroker({ options, label = "Connect another broker" }: { options: LoginOptions; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);

  function done(r: DoneResult) {
    const yes = [r.products.vip?.eligible && "5X Traders community", r.products.videos?.eligible && "Exclusive videos"].filter(Boolean);
    emitToast(`${r.connected ? "Account connected." : "Account re-checked."}${yes.length ? ` You qualify for ${yes.join(" and ")}.` : ""}`);
    setOpen(false);
    setKey((k) => k + 1);
    router.refresh();
  }

  if (!options.brokers.length) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={smallBtn}>
        <Plus className="size-4" aria-hidden /> {label}
      </button>
      <SiteModal open={open} onClose={() => setOpen(false)} title="Connect a broker account">
        <BrokerConnect key={key} options={options} intent="connect" next="/account" onDone={done} notify={emitToast} bare />
      </SiteModal>
    </>
  );
}
