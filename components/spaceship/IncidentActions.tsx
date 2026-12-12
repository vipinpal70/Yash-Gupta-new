"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { setIncidentStatus } from "@/app/spaceship/actions";
import { cn } from "../ui";
import { Pill, type PillTone } from "./kit";

/*
 * Row buttons for one incident (DWP style): Resolve / Ignore open a confirm box with an optional note
 * and "apply to the same incidents of this person"; Reopen acts directly. Uses the setIncidentStatus
 * server action, which redirects back with a flash message.
 */

export type RowIncident = {
  id: string;
  typeLabel: string;
  tone: PillTone;
  reason: string | null;
  user: string;
  /** Other open incidents of this person with the same type and reason. */
  similarIds: string[];
};

const btn = "h-7 rounded-md border border-line px-2 text-[12px] text-ink transition-colors hover:border-[#f97316] disabled:opacity-50";

function SubmitBtn({ children, resolving }: { children: React.ReactNode; resolving: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn("h-8 rounded-md px-3 text-[13px] font-medium text-white disabled:opacity-50", resolving ? "bg-[#f97316] hover:bg-[#ea580c]" : "bg-zinc-600 hover:bg-zinc-500")}
    >
      {pending ? "Saving…" : children}
    </button>
  );
}

function ReopenBtn() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={btn}>
      {pending ? "Reopening…" : "Reopen"}
    </button>
  );
}

export default function IncidentActions({ incident, status, path }: { incident: RowIncident; status: string; path: string }) {
  const [action, setAction] = useState<"resolved" | "ignored" | null>(null);

  if (status !== "open") {
    return (
      <form action={setIncidentStatus}>
        <input type="hidden" name="id" value={incident.id} />
        <input type="hidden" name="_path" value={path} />
        <input type="hidden" name="status" value="open" />
        <ReopenBtn />
      </form>
    );
  }

  return (
    <>
      <div className="flex gap-1.5">
        <button type="button" className={btn} onClick={() => setAction("resolved")}>
          Resolve
        </button>
        <button type="button" className={btn} onClick={() => setAction("ignored")}>
          Ignore
        </button>
      </div>
      {action && <ReviewModal key={action} incident={incident} action={action} path={path} onClose={() => setAction(null)} />}
    </>
  );
}

function ReviewModal({ incident, action, path, onClose }: { incident: RowIncident; action: "resolved" | "ignored"; path: string; onClose: () => void }) {
  const [similar, setSimilar] = useState(true);
  const resolving = action === "resolved";
  const verb = resolving ? "Resolve" : "Ignore";
  const n = incident.similarIds.length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[400] grid place-items-center bg-black/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form action={setIncidentStatus} role="dialog" aria-modal="true" aria-label={`${verb} incident`} className="w-full max-w-md rounded-lg border border-[#27272a] bg-[#121212] text-[13px] text-[#fafafa] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#27272a] px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold">{verb} incident</h2>
            <p className="truncate text-[12px] text-zinc-400">{incident.user}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-7 place-items-center rounded-md text-zinc-400 hover:bg-white/5 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-3 p-4">
          <input type="hidden" name="_path" value={path} />
          <input type="hidden" name="status" value={action} />
          <input type="hidden" name="id" value={incident.id} />
          {similar && incident.similarIds.map((id) => <input key={id} type="hidden" name="id" value={id} />)}

          <div className="rounded-md border border-[#27272a] bg-[#0a0a0a] px-3 py-2.5">
            <Pill text={incident.typeLabel} tone={incident.tone} />
            {incident.reason && <p className="mt-1.5 text-[13px]">{incident.reason}</p>}
          </div>

          {!resolving && <p className="text-zinc-400">Ignoring marks it as not needing action. You can reopen it later from the Ignored tab.</p>}

          <label className="block">
            <span className="text-[12px] font-medium text-zinc-400">Note (optional)</span>
            <textarea
              name="note"
              autoFocus
              maxLength={2000}
              rows={3}
              placeholder={resolving ? "What was done?" : "Why is it being ignored?"}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
              }}
              className="mt-1 w-full rounded-md border border-[#27272a] bg-[#0a0a0a] px-2.5 py-2 text-[13px] outline-none focus:border-[#f97316]"
            />
          </label>

          {n > 0 && (
            <label className="flex cursor-pointer items-start gap-2">
              <input type="checkbox" checked={similar} onChange={(e) => setSimilar(e.target.checked)} className="mt-0.5 size-3.5 accent-[#f97316]" />
              <span>
                {verb} all same-type incidents of this person with the same message
                <span className="block text-[12px] text-zinc-400">
                  {n} other open incident{n === 1 ? "" : "s"} will also be {action}, with the same note.
                </span>
              </span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="h-8 rounded-md border border-[#27272a] px-3 text-[13px]">
              Cancel
            </button>
            <SubmitBtn resolving={resolving}>{n > 0 && similar ? `${verb} ${n + 1} incidents` : `${verb} incident`}</SubmitBtn>
          </div>
        </div>
      </form>
    </div>,
    document.body,
  );
}
