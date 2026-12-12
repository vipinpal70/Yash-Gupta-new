"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "../ui";

/** A partner code as a chip; tapping it copies the code. */
export default function CopyCode({ code, className }: { code: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title="Copy code"
      aria-label={`Copy code ${code}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          window.prompt("Copy this code", code);
        }
      }}
      className={cn(
        "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full border border-dashed px-3.5 font-mono text-[13px] font-semibold tracking-wide transition-colors",
        done ? "border-gain bg-gain-soft text-gain" : "border-accent/40 bg-accent-soft/50 text-accent-ink hover:border-accent",
        className,
      )}
    >
      {code}
      {done ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5 opacity-70" aria-hidden />}
    </button>
  );
}
