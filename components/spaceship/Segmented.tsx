"use client";

import { useRef, useState } from "react";
import { cn } from "../ui";

/**
 * Segmented control for 2–4 choices (DWP filter bars): every option visible, one click away.
 * Writes a hidden input for GET forms and, with `submitOnChange`, applies the filter at once.
 */
export default function Segmented({
  name,
  defaultValue = "",
  options,
  submitOnChange = false,
  "aria-label": ariaLabel,
}: {
  name: string;
  defaultValue?: string;
  options: { value: string; label: string }[];
  submitOnChange?: boolean;
  "aria-label"?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} role="radiogroup" aria-label={ariaLabel} className="flex h-8 items-center gap-0.5 rounded-md border border-line bg-[#0a0a0a] p-0.5">
      <input type="hidden" name={name} value={value} />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => {
              if (on) return;
              setValue(o.value);
              if (submitOnChange) setTimeout(() => ref.current?.closest("form")?.requestSubmit(), 0);
            }}
            className={cn("h-full rounded px-2.5 text-[12.5px] font-medium transition-colors", on ? "bg-[#f97316] text-white" : "text-muted hover:text-ink")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
