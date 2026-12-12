"use client";

import { Loader2, Pencil, Phone, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, primary } from "../site/IndicatorAccess";
import SiteModal from "../site/SiteModal";
import { api, ApiError } from "../videos/api";
import { cn } from "../ui";
import { emitToast, smallOutlineBtn } from "./kit";

/** "Edit profile" on My account: name and phone number in a modal (the email and Telegram come from verified logins). */
export default function EditProfile({ name, phone }: { name: string | null; phone: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(name ?? "");
  const [ph, setPh] = useState(phone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);

  const start = () => {
    setN(name ?? "");
    setPh(phone ?? "");
    setError(null);
    setOpen(true);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/member/profile", { fullName: n, contactPhone: ph });
      setOpen(false);
      emitToast("Profile saved.");
      router.refresh();
    } catch (err) {
      setError({ text: (err as Error).message, field: err instanceof ApiError ? (err.data.field as string | undefined) : undefined });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={start} className={smallOutlineBtn}>
        <Pencil className="size-3.5" aria-hidden /> Edit profile
      </button>
      <SiteModal open={open} onClose={() => setOpen(false)} title="Edit profile">
        <form onSubmit={save} className="grid gap-4">
          <Field icon={UserRound} label="Name" value={n} onChange={(e) => setN(e.target.value)} placeholder="Full name" maxLength={80} autoComplete="name" required autoFocus error={error?.field === "fullName"} />
          <Field
            icon={Phone}
            label="Phone number"
            value={ph}
            onChange={(e) => setPh(e.target.value)}
            placeholder="+91 98765 43210"
            maxLength={24}
            inputMode="tel"
            autoComplete="tel"
            error={error?.field === "contactPhone"}
          />
          <p className="-mt-1 text-xs leading-relaxed text-muted">Your name might show up on public leaderboards. Your phone number is kept private.</p>
          {error && <p className="rounded-xl bg-loss-soft px-4 py-3 text-sm text-loss">{error.text}</p>}
          <button type="submit" disabled={busy} className={cn(primary, "mt-1")}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} {busy ? "Saving" : "Save"}
          </button>
        </form>
      </SiteModal>
    </>
  );
}
