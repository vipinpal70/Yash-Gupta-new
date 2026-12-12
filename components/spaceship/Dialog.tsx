"use client";

import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { cn } from "../ui";

/**
 * The one Spaceship dialog (create, edit and confirm all use it). Portalled to <body>, so it always
 * covers the whole screen, even when opened from the sticky page header (whose backdrop blur would
 * otherwise trap a fixed element). Esc, the ✕ and a click outside close it.
 */
export default function Dialog({
  open,
  title,
  sub,
  onClose,
  children,
  size = "md",
}: {
  open: boolean;
  title: string;
  sub?: string;
  onClose: () => void;
  children: React.ReactNode;
  size?: "md" | "lg";
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[400] grid place-items-center bg-black/60 p-4 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: "none" }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className={cn(
              "flex max-h-[88vh] w-full flex-col overflow-hidden rounded-lg border border-[#27272a] bg-[#121212] text-[13px] text-[#fafafa] shadow-2xl",
              size === "lg" ? "max-w-2xl" : "max-w-md",
            )}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#27272a] px-4 py-3">
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold">{title}</h2>
                {sub && <p className="truncate text-[12px] text-zinc-400">{sub}</p>}
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="grid size-7 place-items-center rounded-md text-zinc-400 hover:bg-white/5 hover:text-white">
                <X className="size-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-4">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
