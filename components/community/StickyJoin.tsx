"use client";

import { LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../ui";

/** Phones: a "Log in to join" bar fixed to the bottom, shown once the hero's own button has scrolled away. */
export default function StickyJoin({ href, label = "Log in to join 5X Traders" }: { href: string; label?: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const on = () => {
      const v = window.scrollY > 520;
      setShow(v);
      // Lets the support button move up above this bar on phones (see .support-fab in globals.css).
      if (v) root.dataset.stickyBar = "1";
      else delete root.dataset.stickyBar;
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => {
      window.removeEventListener("scroll", on);
      delete root.dataset.stickyBar;
    };
  }, []);
  return (
    <div
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/90 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur transition-transform duration-300 lg:hidden",
        show ? "translate-y-0" : "pointer-events-none translate-y-full",
      )}
      aria-hidden={!show}
    >
      <a href={href} tabIndex={show ? 0 : -1} className="btn-grad inline-flex h-12 w-full items-center justify-center gap-2 rounded-full font-semibold">
        <LogIn className="size-4" aria-hidden /> {label}
      </a>
    </div>
  );
}
