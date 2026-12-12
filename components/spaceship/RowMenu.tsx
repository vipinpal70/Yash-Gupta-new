"use client";

import { AnimatePresence, motion } from "framer-motion";
import { MoreHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "../ui";

/**
 * The ⋯ button at the end of a list row. Children are menu items (links, server-action forms, MenuEvent).
 * The menu is portalled to <body> on a top layer (never clipped by panels or tables), opens upward near the
 * bottom of the screen, and closes on Esc, a click outside, scrolling, or a click on an item marked
 * data-menu-close (links, MenuEvent; ConfirmSubmit stays open for its second click).
 */
export default function RowMenu({ children, label = "Actions" }: { children: React.ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const up = window.innerHeight - r.bottom < 320 && r.top > window.innerHeight - r.bottom;
    setPos({ top: up ? r.top - 4 : r.bottom + 4, right: Math.max(8, window.innerWidth - r.right), up });
  };

  useLayoutEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const away = () => setOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) place();
          setOpen((o) => !o);
        }}
        className={cn("grid size-8 place-items-center rounded-lg text-muted transition-colors hover:bg-white/5 hover:text-ink", open && "bg-white/5 text-ink")}
      >
        <MoreHorizontal className="size-5" />
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menu}
                role="menu"
                initial={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.97 }}
                transition={{ duration: 0.12 }}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("[data-menu-close]")) setOpen(false);
                }}
                style={{ position: "fixed", right: pos.right, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), transformOrigin: pos.up ? "bottom right" : "top right" }}
                className="z-[350] max-h-[70vh] w-56 overflow-y-auto rounded-lg border border-[#27272a] bg-[#141414] p-1 text-[#fafafa] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]"
              >
                {children}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

export const menuItemCls = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-ink transition-colors hover:bg-white/[0.07]";

/** A menu item that fires a window event (e.g. open the edit dialog of this row) and closes the menu. */
export function MenuEvent({ event, detail, children }: { event: string; detail?: unknown; children: React.ReactNode }) {
  return (
    <button type="button" data-menu-close className={menuItemCls} onClick={() => window.dispatchEvent(new CustomEvent(event, { detail }))}>
      {children}
    </button>
  );
}

/** A menu button that asks for a second click before submitting (for deletes). */
export function ConfirmSubmit({ children, confirm = "Click again to confirm" }: { children: React.ReactNode; confirm?: string }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type={armed ? "submit" : "button"}
      onClick={(e) => {
        if (!armed) {
          e.preventDefault();
          setArmed(true);
        }
      }}
      className={cn(menuItemCls, "text-red-400 hover:bg-red-500/10", armed && "bg-red-500/10")}
    >
      {armed ? confirm : children}
    </button>
  );
}
