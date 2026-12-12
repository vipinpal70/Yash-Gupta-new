"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { inputCls } from "../kit";
import { cn } from "../../ui";
import type { VipAction } from "./runActions";

const COPY: Record<VipAction, { title: string; confirm: string; danger: boolean }> = {
  kick: { title: "Kick", confirm: "Kick", danger: true },
  ban: { title: "Ban", confirm: "Ban", danger: true },
  allow: { title: "Allow rejoin", confirm: "Allow rejoin", danger: false },
};

/** Controlled confirm dialog for kick / ban / allow, with an optional reason and a progress bar. */
export default function ActionDialog({
  action,
  count,
  body,
  defaultReason = "",
  progress,
  onClose,
  onConfirm,
}: {
  action: VipAction | null;
  count: number;
  body: string;
  defaultReason?: string;
  progress: { done: number; total: number } | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState(defaultReason);
  const busy = !!progress;
  useEffect(() => setReason(defaultReason), [defaultReason, action]);
  useEffect(() => {
    if (!action) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [action, busy, onClose]);

  const copy = action ? COPY[action] : null;
  return (
    <AnimatePresence>
      {action && copy && (
        <motion.div
          className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`${copy.title} ${count}`}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-[0_40px_80px_-30px_rgba(11,18,32,0.5)]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
              <h2 className="font-display text-xl font-bold tracking-tight">
                {copy.title} {count} {count === 1 ? "person" : "people"}
              </h2>
              <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="grid size-9 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink disabled:opacity-40">
                <X className="size-5" />
              </button>
            </div>
            <form
              className="grid gap-4 px-6 py-5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy) onConfirm(reason);
              }}
            >
              <p className="text-sm text-body">{body}</p>
              {action !== "allow" && (
                <label className="grid gap-1.5 text-sm font-medium">
                  Reason (optional)
                  <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} disabled={busy} placeholder="e.g. Low trading activity" className={inputCls} />
                  <span className="text-xs font-normal text-muted">Saved, sent to kicked people on Telegram, and shown in Discord’s audit log.</span>
                </label>
              )}
              {progress && (
                <div>
                  <div className="h-2 overflow-hidden rounded-full bg-soft">
                    <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
                  </div>
                  <p className="mt-1.5 text-xs text-muted">
                    {progress.done} of {progress.total} processed…
                  </p>
                </div>
              )}
              <div className="flex justify-end gap-2 border-t border-line pt-4">
                <button type="button" onClick={onClose} disabled={busy} className="inline-flex h-10 items-center rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink disabled:opacity-40">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className={cn(
                    "inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold text-white transition-colors disabled:opacity-60",
                    copy.danger ? "bg-loss hover:bg-[#a82820]" : "bg-ink hover:bg-[#1f2a3d]",
                  )}
                >
                  {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  {copy.confirm} {count}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
