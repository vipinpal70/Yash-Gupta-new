"use client";

import { CheckCircle2, CircleAlert, Loader2, LogOut, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { csPartnerStatus, csPartnerStep, csSyncPage } from "@/app/spaceship/(panel)/videos/client-actions";
import { niceDateTime } from "@/lib/format";
import { inputCls } from "../kit";
import { btn } from "./Dialog";

type Status = { connected: boolean; expired: boolean; expiresAt: string | null; phone: string; lastSyncAt: string | null; leads: number };

/**
 * CoinSwitch partner login (phone → SMS code → PIN). Only used to sync the affiliate lead list for bulk
 * block / unblock; website verification doesn't need it. The PIN is never stored.
 */
export default function CsPartnerPanel({ canEdit }: { canEdit: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [step, setStep] = useState<"idle" | "otp" | "verify" | "pin">("idle");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sync, setSync] = useState<{ page: number; of: number } | null>(null);

  const load = useCallback(async () => {
    const r = await csPartnerStatus();
    if (r.ok) setStatus(r);
    else setMsg({ ok: false, text: r.message });
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (step === "idle") return;
    setBusy(true);
    setMsg(null);
    const r = await csPartnerStep(step === "otp" ? "otp" : step, value);
    setBusy(false);
    setMsg({ ok: r.ok, text: r.message });
    if (!r.ok) return;
    setValue("");
    if (step === "otp") setStep("verify");
    else if (step === "verify") setStep("pin");
    else {
      setStep("idle");
      await load();
    }
  }

  async function disconnect() {
    if (!window.confirm("Remove the CoinSwitch partner login? Bulk block / unblock will only be able to use the saved lead list.")) return;
    setBusy(true);
    const r = await csPartnerStep("disconnect", "");
    setBusy(false);
    setMsg({ ok: r.ok, text: r.message });
    await load();
  }

  async function syncNow() {
    setMsg(null);
    let page = 0;
    let total = 1;
    setSync({ page: 0, of: 1 });
    while (page < total) {
      const r = await csSyncPage(page);
      if (!r.ok) {
        setMsg({ ok: false, text: r.message });
        break;
      }
      total = r.totalPages;
      page++;
      setSync({ page, of: total });
      if (r.done) setMsg({ ok: true, text: `Synced ${r.totalLeads.toLocaleString("en-US")} leads.` });
    }
    setSync(null);
    await load();
  }

  const label = step === "otp" ? "Partner phone number" : step === "verify" ? "SMS code" : "CoinSwitch PIN";

  return (
    <div className="grid gap-4">
      {!status ? (
        <div className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-soft px-4 py-3 text-sm">
          {status.connected && !status.expired ? <CheckCircle2 className="size-4 text-gain" aria-hidden /> : <CircleAlert className="size-4 text-warn" aria-hidden />}
          <span className="font-medium">
            {status.connected ? (status.expired ? "Partner login expired" : `Connected${status.phone ? ` as ${status.phone}` : ""}`) : "Not connected"}
          </span>
          {status.expiresAt && <span className="text-muted">· {status.expired ? "expired" : "valid until"} {niceDateTime(status.expiresAt)}</span>}
          <span className="text-muted">
            · {status.leads.toLocaleString("en-US")} leads saved{status.lastSyncAt ? `, last sync ${niceDateTime(status.lastSyncAt)}` : ""}
          </span>
        </div>
      )}

      {canEdit && step !== "idle" && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-56 flex-1 gap-1.5 text-sm font-medium">
            {label}
            <input
              autoFocus
              type={step === "pin" ? "password" : step === "otp" ? "tel" : "text"}
              inputMode={step === "otp" ? "tel" : "numeric"}
              autoComplete="off"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={step === "otp" ? "+91 98765 43210" : step === "verify" ? "6-digit code" : "PIN"}
              className={inputCls}
            />
          </label>
          <button type="submit" disabled={busy || !value.trim()} className={btn.dark}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} {step === "otp" ? "Send code" : step === "verify" ? "Check code" : "Connect"}
          </button>
          <button type="button" className={btn.outline} onClick={() => (setStep("idle"), setValue(""), setMsg(null))}>
            Cancel
          </button>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        {canEdit && step === "idle" && (
          <button type="button" className={btn.dark} onClick={() => (setStep("otp"), setValue(status?.phone ?? ""))}>
            {status?.connected ? "Log in again" : "Log in to CoinSwitch"}
          </button>
        )}
        {status?.connected && !status.expired && (
          <button type="button" className={btn.outline} onClick={syncNow} disabled={!!sync}>
            {sync ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
            {sync ? `Syncing page ${sync.page + 1} of ${sync.of}` : "Sync leads now"}
          </button>
        )}
        {canEdit && status?.connected && (
          <button type="button" className={btn.dangerOutline} onClick={disconnect} disabled={busy}>
            <LogOut className="size-4" aria-hidden /> Disconnect
          </button>
        )}
      </div>
      {msg && <p className={msg.ok ? "text-sm text-gain" : "text-sm text-loss"}>{msg.text}</p>}
    </div>
  );
}
