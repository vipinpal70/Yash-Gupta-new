"use client";

import { ImagePlus, Loader2, Send, X } from "lucide-react";
import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "../ui";

type Item = { key: string; preview: string; id?: string; error?: string };

function SendButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={disabled || pending} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#f97316] px-3.5 text-[13px] font-medium text-white hover:bg-[#ea580c] disabled:opacity-50">
      {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Send className="size-3.5" aria-hidden />} Send reply
    </button>
  );
}

/** Spaceship reply box for a support ticket: text, pasted / dropped / attached images, optional close after sending. */
export default function SupportReply({ id, action }: { id: string; action: (f: FormData) => void | Promise<void> }) {
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);

  function add(files: File[]) {
    for (const file of files.filter((f) => f.type.startsWith("image/")).slice(0, 6)) {
      const key = Math.random().toString(36).slice(2);
      setItems((l) => [...l, { key, preview: URL.createObjectURL(file) }]);
      const form = new FormData();
      form.append("file", file, file.name || "image.png");
      form.append("as", "admin");
      fetch("/api/support/uploads", { method: "POST", body: form })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!r.ok || d.ok === false) throw new Error(d.message || "Upload failed");
          setItems((l) => l.map((x) => (x.key === key ? { ...x, id: d.attachment.id } : x)));
        })
        .catch((e: Error) => setItems((l) => l.map((x) => (x.key === key ? { ...x, error: e.message } : x))));
    }
  }

  const uploading = items.some((x) => !x.id && !x.error);
  const ids = items.filter((x) => x.id).map((x) => x.id);

  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="attachments" value={ids.join(",")} />
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(Array.from(e.dataTransfer.files));
        }}
        className="rounded-md border border-line bg-[#0a0a0a] focus-within:border-accent"
      >
        {items.length > 0 && (
          <div className="flex flex-wrap gap-2 px-2.5 pt-2.5">
            {items.map((x) => (
              <div key={x.key} className={cn("relative size-14 overflow-hidden rounded-md ring-1", x.error ? "ring-red-500" : "ring-line")} title={x.error}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={x.preview} alt="" className={cn("size-full object-cover", !x.id && "opacity-50")} />
                {!x.id && !x.error && <Loader2 className="absolute inset-0 m-auto size-4 animate-spin text-white" aria-hidden />}
                <button type="button" onClick={() => setItems((l) => l.filter((y) => y.key !== x.key))} aria-label="Remove" className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-black/70 text-white">
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <textarea
          name="body"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
            if (files.length) {
              e.preventDefault();
              add(files);
            }
          }}
          rows={4}
          placeholder="Write a reply… (paste or drop images here)"
          className="block w-full resize-y bg-transparent px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none focus-visible:outline-none! placeholder:text-zinc-600"
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => input.current?.click()} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-[13px] text-ink hover:bg-white/5">
          <ImagePlus className="size-3.5" aria-hidden /> Image
        </button>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          hidden
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <label className="inline-flex items-center gap-2 text-[12.5px] text-muted">
          <input type="checkbox" name="close" value="1" className="size-3.5 accent-[#f97316]" /> Close the ticket after sending
        </label>
        <span className="ml-auto">
          <SendButton disabled={uploading || (!text.trim() && !ids.length)} />
        </span>
      </div>
    </form>
  );
}
