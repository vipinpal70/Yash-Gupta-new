"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { Children, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "../ui";

/*
 * Custom dropdown that replaces the native <select> across Spaceship. It is a drop-in: pass the same
 * <option> children, `name` and `defaultValue`, and it submits through a hidden input, so GET filter
 * forms and server-action forms keep working. The menu is portalled to <body> (never clipped by
 * overflow-hidden panels), flips upward near the bottom of the screen, and supports the keyboard:
 * arrows, Home/End, Enter/Space, Escape, Tab and type-to-jump.
 */

type Opt = { value: string; label: string; disabled?: boolean };

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function readOptions(children: ReactNode): Opt[] {
  const out: Opt[] = [];
  Children.toArray(children).forEach((el) => {
    if (!isValidElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>(el)) return;
    if (el.type === "option") {
      const label = textOf(el.props.children).trim();
      out.push({ value: el.props.value == null ? label : String(el.props.value), label, disabled: !!el.props.disabled });
    } else if (el.type === "optgroup") {
      out.push(...readOptions(el.props.children));
    }
  });
  return out;
}

type Props = {
  name?: string;
  defaultValue?: string | number | null;
  value?: string;
  onChange?: (value: string) => void;
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  /** Shown in the trigger before the value: "Type: All types". */
  label?: string;
  /** Submit the surrounding form as soon as a value is picked (GET filter bars). */
  submitOnChange?: boolean;
};

export default function Select({ name, defaultValue, value: controlled, onChange, children, className, disabled, id, "aria-label": ariaLabel, label, submitOnChange }: Props) {
  const options = readOptions(children);
  const first = options.find((o) => !o.disabled)?.value ?? "";
  const [inner, setInner] = useState<string>(defaultValue == null ? first : String(defaultValue));
  const value = controlled ?? inner;
  const selected = options.find((o) => o.value === value) ?? options.find((o) => o.value === first);

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean; maxH: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const uid = useId();
  const listId = `${uid}-list`;

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const want = Math.min(288, options.length * 32 + 10);
    const up = below < want && above > below;
    setPos({ top: up ? r.top - 4 : r.bottom + 4, left: r.left, width: r.width, up, maxH: Math.max(120, Math.min(288, up ? above : below)) });
  }, [options.length]);

  const openMenu = () => {
    if (disabled || !options.length) return;
    place();
    setActive(Math.max(0, options.findIndex((o) => o.value === selected?.value)));
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    if (focus) btn.current?.focus();
  };
  const choose = (o: Opt | undefined) => {
    if (!o || o.disabled) return;
    if (controlled === undefined) setInner(o.value);
    onChange?.(o.value);
    close();
    if (submitOnChange && o.value !== selected?.value) {
      const form = btn.current?.closest("form");
      // Let the hidden input update first.
      if (form) setTimeout(() => form.requestSubmit(), 0);
    }
  };

  // Keep the menu attached while scrolling or resizing; close on outside clicks.
  useLayoutEffect(() => {
    if (!open) return;
    const on = () => place();
    window.addEventListener("resize", on);
    window.addEventListener("scroll", on, true);
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !list.current?.contains(t)) close(false);
    };
    document.addEventListener("mousedown", down);
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("scroll", on, true);
      document.removeEventListener("mousedown", down);
    };
  }, [open, place]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const step = (from: number, dir: 1 | -1) => {
    for (let i = 1; i <= options.length; i++) {
      const j = (from + dir * i + options.length) % options.length;
      if (!options[j].disabled) return j;
    }
    return from;
  };

  function onKey(e: React.KeyboardEvent) {
    if (disabled) return;
    const k = e.key;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(k)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (k === "Escape") {
      e.preventDefault();
      // Close only the menu, not a dialog the dropdown sits in.
      e.stopPropagation();
      close();
    } else if (k === "Tab") {
      close(false);
    } else if (k === "ArrowDown") {
      e.preventDefault();
      setActive((a) => step(a, 1));
    } else if (k === "ArrowUp") {
      e.preventDefault();
      setActive((a) => step(a, -1));
    } else if (k === "Home") {
      e.preventDefault();
      setActive(step(-1, 1));
    } else if (k === "End") {
      e.preventDefault();
      setActive(step(options.length, -1));
    } else if (k === "Enter" || k === " ") {
      e.preventDefault();
      choose(options[active]);
    } else if (k.length === 1 && /\S/.test(k)) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + k.toLowerCase(), at: now };
      const hit = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) setActive(hit);
    }
  }

  return (
    <>
      {name && <input type="hidden" name={name} value={selected?.value ?? ""} disabled={disabled} />}
      <button
        ref={btn}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${uid}-o${active}` : undefined}
        aria-label={ariaLabel ?? label}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKey}
        className={cn(
          "inline-flex cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed",
          open && "border-accent",
          className,
        )}
      >
        {/* Every label stacked invisibly in one cell, so the trigger is as wide as the widest option (like a native select). */}
        {label && <span className="shrink-0 text-muted">{label}:</span>}
        <span className={cn("grid min-w-0", label && "-ml-1 font-semibold")}>
          {options.map((o) => (
            <span key={o.value} aria-hidden className="invisible col-start-1 row-start-1 h-0 overflow-hidden whitespace-nowrap">
              {o.label}
            </span>
          ))}
          <span className="col-start-1 row-start-1 truncate">{selected?.label ?? ""}</span>
        </span>
        <ChevronDown className={cn("size-3.5 shrink-0 text-muted transition-transform duration-200", open && "rotate-180 text-ink")} aria-hidden />
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.ul
                ref={list}
                id={listId}
                role="listbox"
                aria-label={ariaLabel}
                initial={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.98 }}
                transition={{ duration: 0.12, ease: "easeOut" }}
                style={{
                  position: "fixed",
                  left: pos.left,
                  minWidth: pos.width,
                  maxHeight: pos.maxH,
                  ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
                  transformOrigin: pos.up ? "bottom" : "top",
                }}
                className="z-[600] overflow-y-auto rounded-lg border border-[#27272a] bg-[#141414] p-1 text-[13px] text-[#fafafa] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]"
              >
                {options.map((o, i) => {
                  const isSel = o.value === selected?.value;
                  return (
                    <li
                      key={o.value}
                      id={`${uid}-o${i}`}
                      data-i={i}
                      role="option"
                      aria-selected={isSel}
                      aria-disabled={o.disabled || undefined}
                      onMouseEnter={() => !o.disabled && setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(o)}
                      className={cn(
                        "flex cursor-pointer select-none items-center justify-between gap-3 whitespace-nowrap rounded-md px-2.5 py-1.5",
                        i === active && !o.disabled && "bg-white/[0.07]",
                        isSel ? "font-medium text-white" : "text-[#d4d4d8]",
                        o.disabled && "cursor-not-allowed opacity-40",
                      )}
                    >
                      {o.label}
                      {isSel ? <Check className="size-3.5 text-[#f97316]" aria-hidden /> : <span className="size-3.5" />}
                    </li>
                  );
                })}
              </motion.ul>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
