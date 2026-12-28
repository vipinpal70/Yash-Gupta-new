"use client";

import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * The website's modal: a bottom sheet on phones, a centred card from `sm` up. Esc, the ✕ and a click outside close it,
 * unless `dismissible` is false (ProfileGate). Shared by the indicator request and Edit profile.
 */
export default function SiteModal({
  open,
  onClose,
  title,
  dismissible = true,
  children,
}: {
  open: boolean;
  onClose?: () => void;
  title: string;
  dismissible?: boolean;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismissible && onClose?.();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose, dismissible]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-[#0b1220]/45 backdrop-blur-[3px] sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && dismissible && onClose?.()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-[1.75rem] bg-white px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-20px_60px_-20px_rgba(11,18,32,0.35)] sm:max-w-[27rem] sm:rounded-[1.75rem] sm:p-8 sm:shadow-[0_40px_100px_-40px_rgba(11,18,32,0.55)]"
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line sm:hidden" aria-hidden />
            <div className="mb-6 flex items-center justify-between gap-3">
              <h2 className="font-display text-[1.25rem] font-bold tracking-tight text-ink">{title}</h2>
              {dismissible && (
                <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full text-muted transition-colors hover:bg-soft hover:text-ink">
                  <X className="size-5" />
                </button>
              )}
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
