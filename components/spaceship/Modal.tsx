"use client";

import { Plus } from "lucide-react";
import { useCallback, useState } from "react";
import Dialog from "./Dialog";

/**
 * A "New …" button that opens its children (usually a server-action form) in the shared Dialog,
 * the same one the ⋯ menu uses for Edit. Give it a `key` that changes after a submit (e.g. the flash
 * message) so it closes again.
 */
export default function Modal({ trigger, title, sub, children }: { trigger: string; title: string; sub?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#f97316] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#ea580c]"
      >
        <Plus className="size-4" aria-hidden /> {trigger}
      </button>
      <Dialog open={open} title={title} sub={sub} onClose={close} size="lg">
        {children}
      </Dialog>
    </>
  );
}
