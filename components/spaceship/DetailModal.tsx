"use client";

import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * A Spaceship detail page (person, video member) opened over the list it was clicked from. Rendered by the
 * intercepting routes in app/spaceship/(panel)/@modal; opening the same URL directly still shows the full page.
 * The page's own PageBar becomes the modal header and gets the ✕ through ModalCloseContext.
 * Sits under the shared Dialog (z-400) and menus, so confirmations still open on top of it.
 */
export const ModalCloseContext = createContext<(() => void) | null>(null);

export default function DetailModal({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const close = useCallback(() => router.back(), [router]);

  useEffect(() => {
    setMounted(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // A confirmation dialog open on top handles its own Esc.
      if (document.querySelectorAll('[aria-modal="true"]').length > 1) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [close]);

  if (!mounted) return null;
  return createPortal(
    <motion.div
      className="fixed inset-0 z-[300] flex justify-center bg-black/65 p-2 backdrop-blur-[2px] sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 34 }}
        className="relative max-h-full w-full max-w-6xl self-start overflow-y-auto overscroll-contain rounded-xl border border-[#27272a] bg-[#0a0a0a] text-[13px] text-ink shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)]"
      >
        <ModalCloseContext.Provider value={close}>{children}</ModalCloseContext.Provider>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
