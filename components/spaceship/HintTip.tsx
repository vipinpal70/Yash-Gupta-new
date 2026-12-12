"use client";

import { CircleHelp, Info } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * A small ⓘ that shows help text on hover or keyboard focus. Replaces the grey help lines under
 * Spaceship fields. The bubble is portalled to <body> so panels with overflow-hidden never clip it,
 * and it stays inside the screen.
 */
export default function HintTip({ text, icon = "info" }: { text: string; icon?: "info" | "help" }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const W = 260;

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - W / 2), window.innerWidth - W - 8);
    setPos({ top: r.bottom + 6, left });
  };
  const hide = () => setPos(null);

  return (
    <>
      <span
        ref={ref}
        tabIndex={0}
        aria-label={text}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => e.preventDefault()}
        className="inline-grid size-4 shrink-0 cursor-help place-items-center rounded-full align-middle text-zinc-600 outline-none transition-colors hover:text-zinc-300 focus-visible:text-zinc-300"
      >
        {icon === "help" ? <CircleHelp className="size-3.5" aria-hidden /> : <Info className="size-3" aria-hidden />}
      </span>
      {pos &&
        createPortal(
          <span
            role="tooltip"
            style={{ position: "fixed", top: pos.top, left: pos.left, width: W }}
            className="pointer-events-none z-[700] rounded-md border border-[#27272a] bg-[#1a1a1a] px-2.5 py-1.5 text-[11.5px] font-normal normal-case leading-snug tracking-normal text-zinc-300 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)]"
          >
            {text}
          </span>,
          document.body,
        )}
    </>
  );
}
