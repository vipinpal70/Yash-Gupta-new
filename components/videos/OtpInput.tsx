"use client";

import { useEffect, useRef } from "react";
import { cn } from "../ui";

/**
 * One box per digit that behaves like a single field: typing, paste, arrows and backspace.
 * The value is always a compact string, so value[i] is box i.
 */
export default function OtpInput({
  value,
  onChange,
  length = 6,
  disabled,
  invalid,
  onComplete,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  disabled?: boolean;
  invalid?: boolean;
  onComplete?: (v: string) => void;
  autoFocus?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);
  useEffect(() => {
    if (autoFocus) refs.current[0]?.focus();
  }, [autoFocus]);

  const focusAt = (i: number) => refs.current[Math.max(0, Math.min(i, length - 1))]?.focus();
  const emit = (next: string) => {
    valueRef.current = next;
    onChange(next);
  };
  const commit = (next: string) => {
    emit(next);
    if (next.length === length) onComplete?.(next);
  };

  const handleChange = (index: number, raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (!digits) return;
    const current = valueRef.current;
    const at = Math.min(index, current.length);
    commit((current.slice(0, at) + digits + current.slice(at + digits.length)).slice(0, length));
    focusAt(at + digits.length);
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      const current = valueRef.current;
      const cut = current[index] ? index : index - 1;
      if (cut < 0) return;
      emit(current.slice(0, cut) + current.slice(cut + 1));
      focusAt(cut);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      focusAt(index - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      focusAt(index + 1);
    }
  };

  return (
    <div className="flex gap-2 sm:gap-2.5" role="group" aria-label={`Verification code, ${length} digits`}>
      {Array.from({ length }).map((_, i) => (
        <input
          key={i}
          ref={(n) => {
            refs.current[i] = n;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={length}
          disabled={disabled}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={invalid || undefined}
          value={value[i] ?? ""}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onFocus={(e) => {
            if (i > valueRef.current.length) return focusAt(valueRef.current.length);
            e.target.select();
          }}
          className={cn(
            "h-14 w-full min-w-0 rounded-2xl border bg-white text-center font-mono text-[22px] font-semibold tabular-nums text-ink outline-none transition-all duration-200 focus-visible:outline-none",
            "focus:border-accent focus:ring-4 focus:ring-accent/20 disabled:opacity-60",
            invalid ? "border-loss/50" : "border-line",
          )}
        />
      ))}
    </div>
  );
}
