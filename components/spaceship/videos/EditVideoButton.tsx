"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import Dialog, { btn } from "./Dialog";
import VideoFields, { type VideoFormValues } from "./VideoFields";

function Save() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={btn.dark}>
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Save changes
    </button>
  );
}

/** Event the row menu fires (MenuEvent) to open the edit dialog of one video. */
export const EDIT_VIDEO_EVENT = "yg:edit-video";

/** The edit dialog of a video row, opened from the row’s ⋯ menu → Edit. */
export default function EditVideoButton({ id, video, action }: { id: number; video: VideoFormValues; action: (f: FormData) => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = (e: Event) => {
      if (String((e as CustomEvent).detail) === String(id)) setOpen(true);
    };
    window.addEventListener(EDIT_VIDEO_EVENT, on);
    return () => window.removeEventListener(EDIT_VIDEO_EVENT, on);
  }, [id]);
  return (
    <>
      <Dialog open={open} onClose={() => setOpen(false)} title="Edit video" sub="Changing the link checks the new post again." wide>
        <form action={action} className="grid gap-5">
          <input type="hidden" name="id" value={id} />
          <VideoFields v={video} />
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" onClick={() => setOpen(false)} className={btn.outline}>
              Cancel
            </button>
            <Save />
          </div>
        </form>
      </Dialog>
    </>
  );
}
