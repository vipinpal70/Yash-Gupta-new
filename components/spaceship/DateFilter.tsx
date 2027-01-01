"use client";

import { useEffect, useRef } from "react";
import { inlineCls } from "./kit";

/** From / To days for GET filter bars. Applies itself shortly after the last change, so a date can be typed in full. */
export default function DateFilter({ from, to }: { from: string; to: string }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const field = (name: string, label: string, value: string) => (
    <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
      {label}
      <input
        type="date"
        name={name}
        defaultValue={value}
        min="2000-01-01"
        max="2999-12-31"
        onChange={(e) => {
          const el = e.currentTarget;
          clearTimeout(timer.current);
          // Half-typed years (0002, 0020…) are out of range, so they wait.
          timer.current = setTimeout(() => el.validity.valid && el.form?.requestSubmit(), 900);
        }}
        className={`${inlineCls} tabular-nums`}
      />
    </label>
  );

  return (
    <div role="group" aria-label="Last happened between (India time)" className="flex items-center gap-2">
      {field("from", "From", from)}
      {field("to", "To", to)}
    </div>
  );
}
