"use client";

import { AnimatePresence, motion } from "framer-motion";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { cn } from "../ui";
import Dialog from "./Dialog";

/*
 * ⋯ menu at the end of a list row with Edit and Delete. Edit opens `editForm` (a server-action form)
 * in a modal; Delete asks for confirmation and posts `id` to `deleteAction`. The menu and dialogs are
 * portalled to <body>, so panels with overflow-hidden never clip them. Give it a `key` that changes
 * after a save (e.g. the flash message) so it closes again.
 */

const item =
  "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors";

function DeleteBtn({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="h-8 rounded-md bg-red-600 px-3 text-[13px] font-medium text-white hover:bg-red-500 disabled:opacity-50"
    >
      {pending ? "Deleting…" : label}
    </button>
  );
}

export default function EditDeleteMenu({
  name,
  id,
  editForm,
  deleteAction,
  deleteNote,
  editable = true,
  deletable = true,
}: {
  /** Shown in the dialogs: "Edit Elefin", "Delete Elefin?". */
  name: string;
  id: string | number;
  editForm: React.ReactNode;
  deleteAction: (form: FormData) => void | Promise<void>;
  deleteNote?: string;
  editable?: boolean;
  /** False hides Delete (e.g. your own admin account). */
  deletable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const [pos, setPos] = useState<{
    top: number;
    right: number;
    up: boolean;
  } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const up = window.innerHeight - r.bottom < 110;
    setPos({
      top: up ? r.top - 4 : r.bottom + 4,
      right: window.innerWidth - r.right,
      up,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !menu.current?.contains(t))
        setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const away = () => setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [open]);

  if (!editable) return null;
  const pick = (d: "edit" | "delete") => {
    setOpen(false);
    setDialog(d);
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={`Actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) place();
          setOpen((o) => !o);
        }}
        className={cn(
          "grid size-7 place-items-center rounded-md text-muted transition-colors hover:bg-white/5 hover:text-ink",
          open && "bg-white/5 text-ink",
        )}
      >
        <MoreHorizontal className="size-4" />
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menu}
                role="menu"
                initial={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.97 }}
                transition={{ duration: 0.12 }}
                style={{
                  position: "fixed",
                  right: pos.right,
                  ...(pos.up
                    ? { bottom: window.innerHeight - pos.top }
                    : { top: pos.top }),
                }}
                className="z-[300] w-40 rounded-lg border border-[#27272a] bg-[#141414] p-1 text-[#fafafa] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => pick("edit")}
                  className={cn(item, "hover:bg-white/[0.07]")}
                >
                  <Pencil className="size-3.5 text-zinc-400" /> Edit
                </button>
                {deletable && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => pick("delete")}
                    className={cn(item, "text-red-400 hover:bg-red-500/10")}
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}

      <Dialog
        open={dialog === "edit"}
        title={`Edit ${name}`}
        onClose={closeDialog}
        size="lg"
      >
        {editForm}
      </Dialog>
      <Dialog
        open={dialog === "delete"}
        title={`Delete ${name}?`}
        onClose={closeDialog}
      >
        <form action={deleteAction} className="space-y-4">
          <input type="hidden" name="id" value={String(id)} />
          <p className="text-zinc-300">
            {deleteNote ?? "This can’t be undone."}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={closeDialog}
              className="h-8 rounded-md border border-[#27272a] px-3 text-[13px]"
            >
              Cancel
            </button>
            <DeleteBtn label={`Delete ${name}`} />
          </div>
        </form>
      </Dialog>
    </>
  );
}
