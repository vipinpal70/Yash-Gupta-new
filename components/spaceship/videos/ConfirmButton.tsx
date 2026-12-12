"use client";

import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "../../ui";
import Dialog, { btn } from "./Dialog";

function Pending({ children, className }: { children: React.ReactNode; className: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} {children}
    </button>
  );
}

/**
 * A button that asks for confirmation in a dialog, then submits a server-action form with the given hidden fields.
 * `reason` adds an optional text field (e.g. a block reason) to the dialog.
 */
export default function ConfirmButton({
  action,
  fields,
  children,
  title,
  message,
  confirmLabel,
  tone = "dark",
  variant = "outline",
  reason,
  className,
}: {
  action: (f: FormData) => void | Promise<void>;
  fields: Record<string, string>;
  children: React.ReactNode;
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  tone?: "dark" | "danger" | "primary";
  variant?: keyof typeof btn;
  reason?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(btn[variant], className)}>
        {children}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <form ref={formRef} action={action} className="grid gap-4">
          {Object.entries(fields).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <div className="text-sm leading-relaxed text-body">{message}</div>
          {reason && (
            <label className="grid gap-1.5 text-sm font-medium">
              {reason}
              <input name="reason" maxLength={255} className="h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm outline-none focus:border-ink" />
            </label>
          )}
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" onClick={() => setOpen(false)} className={btn.outline}>
              Cancel
            </button>
            <Pending className={btn[tone]}>{confirmLabel}</Pending>
          </div>
        </form>
      </Dialog>
    </>
  );
}
