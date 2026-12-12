"use client";

import { CheckCircle2, CircleAlert, CircleX, Info, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { cn } from "../ui";

/* Small UI pieces shared by the login page, "My account" and the exclusive videos page. */

export type Broker = "elefin" | "xm" | "coinswitch";
export const BROKER_NAME: Record<Broker, string> = { elefin: "Elefin", xm: "XM", coinswitch: "CoinSwitch" };
export const article = (b: Broker) => (b === "coinswitch" ? "a" : "an");

export const primaryBtn =
  "btn-grad inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold shadow-[0_14px_30px_-14px_rgba(37,99,235,0.7)] disabled:cursor-not-allowed disabled:opacity-55";
export const outlineBtn =
  "btn-grad-outline inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-55";
export const smallBtn = "btn-grad inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-55";
export const smallOutlineBtn =
  "btn-grad-outline inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-55";
const fieldCls =
  "h-12 w-full rounded-xl border border-line bg-white pl-11 pr-4 text-[15px] text-ink outline-none transition-all placeholder:text-[#9aa1ad] focus-visible:outline-none focus:border-accent focus:ring-4 focus:ring-accent/15";

export function Heading({ icon: Icon, title, children }: { icon?: React.ComponentType<{ className?: string }>; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-7">
      {Icon && (
        <span className="btn-grad mb-6 grid size-11 place-items-center rounded-xl shadow-[0_12px_24px_-12px_rgba(37,99,235,0.8)]">
          <Icon className="size-5 text-white" />
        </span>
      )}
      <h2 className="font-display text-[1.65rem] font-bold leading-tight tracking-[-0.03em] text-ink">{title}</h2>
      {children && <div className="mt-2 text-[15px] leading-relaxed text-body">{children}</div>}
    </div>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mt-3 flex items-start gap-2 rounded-2xl bg-loss-soft px-4 py-3 text-sm leading-relaxed text-loss">
      <CircleX className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{children}</span>
    </p>
  );
}

export function Foot({ children }: { children: React.ReactNode }) {
  return <div className="mt-7 space-y-2.5 border-t border-line pt-5 text-sm leading-relaxed text-muted">{children}</div>;
}

export function TextButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 transition-colors hover:text-accent-ink">
      {children}
    </button>
  );
}

export function IconField({ icon: Icon, ...props }: { icon: React.ComponentType<{ className?: string }> } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative mt-2.5 font-normal normal-case tracking-normal">
      <Icon className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
      <input {...props} className={cn(fieldCls, props.className)} />
    </div>
  );
}

export function TelegramIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M21.94 4.6 18.9 19.04c-.23 1.02-.83 1.27-1.69.79l-4.66-3.44-2.25 2.17c-.25.25-.46.46-.94.46l.34-4.76 8.66-7.83c.38-.34-.08-.52-.58-.19L7.08 13.01 2.47 11.57c-1-.31-1.02-1 .21-1.48L20.66 3.2c.83-.31 1.56.19 1.28 1.4Z" />
    </svg>
  );
}

/* ---------------------------------------------------------------- toast */

export type Toast = { id: number; text: string; tone: "success" | "info" | "error" };
export type Notify = (text: string, tone?: Toast["tone"]) => void;

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
  const notify: Notify = useCallback((text, tone = "success") => setToast({ id: Date.now(), text, tone }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);
  return { toast, notify, clear: () => setToast(null) };
}

export function ToastView({ toast, onClose }: { toast: Toast | null; onClose: () => void }) {
  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          role="status"
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          className={cn(
            "fixed inset-x-4 bottom-5 z-50 mx-auto flex max-w-md items-start gap-3 rounded-2xl border bg-white px-4 py-3 text-sm text-ink shadow-[0_20px_50px_-20px_rgba(11,18,32,0.45)] sm:inset-x-auto sm:right-6",
            toast.tone === "success" && "border-gain/20",
            toast.tone === "info" && "border-line",
            toast.tone === "error" && "border-loss/25",
          )}
        >
          {toast.tone === "success" ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-gain" aria-hidden />
          ) : toast.tone === "error" ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-loss" aria-hidden />
          ) : (
            <Info className="mt-0.5 size-4 shrink-0 text-accent-ink" aria-hidden />
          )}
          <span className="flex-1 leading-relaxed">{toast.text}</span>
          <button type="button" aria-label="Dismiss" onClick={onClose} className="-mr-1 grid size-6 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink">
            <X className="size-3.5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* One toast host per page; any client component can raise a toast with emitToast(). */
const TOAST_EVENT = "yg-member-toast";

export function emitToast(text: string, tone: Toast["tone"] = "success") {
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { text, tone } }));
}

export function ToastHost() {
  const { toast, notify, clear } = useToast();
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ text: string; tone: Toast["tone"] }>).detail;
      notify(d.text, d.tone);
    };
    window.addEventListener(TOAST_EVENT, on);
    return () => window.removeEventListener(TOAST_EVENT, on);
  }, [notify]);
  return <ToastView toast={toast} onClose={clear} />;
}
