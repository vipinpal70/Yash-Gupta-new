"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft, ChevronDown, ChevronRight, CircleCheck, House, ImagePlus, LifeBuoy, Loader2, LogIn, Maximize2, Minimize2, Paperclip, Search, Send, Sparkles, Ticket, TicketPlus, UserRound, X,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "../ui";
import { SUPPORT_EVENT, type SupportOpen } from "./open";

/*
 * The website's support widget: a floating button that opens tickets as chats, FAQs and help.
 * Members only (signed-out visitors get a log-in prompt). The AI assistant answers first when it's on;
 * its replies, and the team's, arrive in the same chat. Images can be pasted, dropped or attached.
 */

type Faq = { id: string; category: string | null; question: string; answer: string };
type State = { signedIn: boolean; enabled: boolean; greeting: string; subjects?: string[]; faqs?: Faq[]; unread?: number; name?: string | null };
type Card = { id: string; subject: string; status: "open" | "answered" | "closed"; statusLabel: string; tone: "warn" | "good" | "muted"; unread: boolean; preview: string | null; updatedAt: string | null };
type Att = { id: string; name: string; size: number; type: string; url: string };
type Msg = { id: string; from: "user" | "admin" | "ai" | "system"; name: string | null; body: string; at: string | null; attachments: Att[] };
type Thread = { ticket: Card; messages: Msg[] };
type View = { name: "home" } | { name: "help" } | { name: "ai" } | { name: "tickets" } | { name: "new"; subject?: string; text?: string } | { name: "faq"; faq: Faq } | { name: "thread"; id: string };
type AiMsg = { id: string; role: "user" | "assistant"; body: string; handoff?: boolean; at: string | null; attachments: Att[] };
type Pending = { key: string; name: string; preview: string; att?: Att; error?: string };

/* ---------------------------------------------------------------- helpers */

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  }).catch(() => null);
  if (!res) throw new Error("Network error. Check your connection and try again.");
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(String(data.message || `Request failed (${res.status})`));
  return data as T;
}

async function uploadImage(file: File): Promise<Att> {
  const form = new FormData();
  form.append("file", file, file.name || "pasted-image.png");
  const res = await fetch("/api/support/uploads", { method: "POST", body: form }).catch(() => null);
  if (!res) throw new Error("Upload failed. Check your connection.");
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(String(data.message || "Upload failed."));
  return data.attachment as Att;
}

function ago(iso: string | null) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Plain text with links and **bold**, newlines kept. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])|(\*\*[^*\n]+\*\*)/g).filter((p) => p !== undefined && p !== "");
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="break-all font-medium underline underline-offset-2">
            {p}
          </a>
        ) : /^\*\*[^*]+\*\*$/.test(p) ? (
          <strong key={i} className="font-semibold">
            {p.slice(2, -2)}
          </strong>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

const TONE = { warn: "bg-amber-50 text-amber-700 ring-amber-200", good: "bg-emerald-50 text-emerald-700 ring-emerald-200", muted: "bg-soft text-muted ring-line" } as const;
const imageFiles = (list: FileList | File[] | null | undefined) => Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));

/* ---------------------------------------------------------------- composer (new ticket + replies) */

function useAttachments() {
  const [items, setItems] = useState<Pending[]>([]);
  const add = useCallback((files: File[]) => {
    for (const file of files.slice(0, 6)) {
      const key = Math.random().toString(36).slice(2);
      const preview = URL.createObjectURL(file);
      setItems((l) => (l.length >= 6 ? l : [...l, { key, name: file.name || "image", preview }]));
      uploadImage(file)
        .then((att) => setItems((l) => l.map((x) => (x.key === key ? { ...x, att } : x))))
        .catch((e: Error) => setItems((l) => l.map((x) => (x.key === key ? { ...x, error: e.message } : x))));
    }
  }, []);
  const remove = (key: string) => setItems((l) => l.filter((x) => x.key !== key));
  const clear = () => setItems([]);
  const uploading = items.some((x) => !x.att && !x.error);
  const ids = items.filter((x) => x.att).map((x) => x.att!.id);
  return { items, add, remove, clear, uploading, ids };
}

function Thumbs({ items, onRemove }: { items: Pending[]; onRemove: (k: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-2 px-3 pt-3">
      {items.map((x) => (
        <div key={x.key} className={cn("relative size-14 overflow-hidden rounded-xl ring-1", x.error ? "ring-red-300" : "ring-line")} title={x.error || x.name}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={x.preview} alt="" className={cn("size-full object-cover", !x.att && "opacity-50")} />
          {!x.att && !x.error && <Loader2 className="absolute inset-0 m-auto size-4 animate-spin text-accent" aria-hidden />}
          {x.error && <span className="absolute inset-x-0 bottom-0 bg-red-600 px-1 text-center text-[9px] font-semibold text-white">Failed</span>}
          <button type="button" onClick={() => onRemove(x.key)} aria-label="Remove image" className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-ink/70 text-white hover:bg-ink">
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
}

function Composer({
  placeholder,
  busy,
  onSend,
  autoFocus,
  minRows = 2,
  sendLabel,
}: {
  placeholder: string;
  busy: boolean;
  onSend: (text: string, ids: string[], atts: Att[]) => Promise<boolean>;
  autoFocus?: boolean;
  minRows?: number;
  sendLabel?: string;
}) {
  const [text, setText] = useState("");
  const [drag, setDrag] = useState(false);
  const files = useAttachments();
  const input = useRef<HTMLInputElement>(null);
  const canSend = !busy && !files.uploading && (text.trim().length > 0 || files.ids.length > 0);

  async function send() {
    if (!canSend) return;
    if (await onSend(text.trim(), files.ids, files.items.filter((x) => x.att).map((x) => x.att!))) {
      setText("");
      files.clear();
    }
  }

  return (
    <div
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.items).some((i) => i.type.startsWith("image/"))) {
          e.preventDefault();
          setDrag(true);
        }
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        const imgs = imageFiles(e.dataTransfer.files);
        if (imgs.length) {
          e.preventDefault();
          files.add(imgs);
        }
        setDrag(false);
      }}
      className={cn("rounded-2xl border bg-white transition-colors", drag ? "border-accent ring-4 ring-accent/15" : "border-line focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/15")}
    >
      <Thumbs items={files.items} onRemove={files.remove} />
      <textarea
        value={text}
        autoFocus={autoFocus}
        rows={minRows}
        maxLength={4000}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const imgs = imageFiles(e.clipboardData.files);
          if (imgs.length) {
            e.preventDefault();
            files.add(imgs);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          }
        }}
        placeholder={placeholder}
        className="block max-h-40 w-full resize-none bg-transparent px-3.5 pt-3 text-[14px] leading-relaxed text-ink outline-none focus-visible:outline-none! placeholder:text-[#9aa1ad]"
      />
      <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-1">
        <button type="button" onClick={() => input.current?.click()} className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium text-muted transition-colors hover:bg-soft hover:text-ink">
          <ImagePlus className="size-4" aria-hidden /> Image
        </button>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          hidden
          onChange={(e) => {
            files.add(imageFiles(e.target.files));
            e.target.value = "";
          }}
        />
        <span className="hidden text-[11px] text-muted sm:block">Paste or drop images</span>
        <button type="button" onClick={send} disabled={!canSend} className="btn-grad inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-45">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-3.5" aria-hidden />}
          {sendLabel ?? "Send"}
        </button>
      </div>
    </div>
  );
}

const fieldCls = "w-full rounded-xl border border-line bg-white text-[14px] text-ink outline-none focus-visible:outline-none! transition-colors placeholder:text-[#9aa1ad] focus:border-accent focus:ring-4 focus:ring-accent/15";

function NewTicket({ subjects, initial, initialText, busy, onCreate }: { subjects: string[]; initial?: string; initialText?: string; busy: boolean; onCreate: (subject: string, text: string, ids: string[]) => Promise<boolean> }) {
  const [subject, setSubject] = useState(initial && subjects.includes(initial) ? initial : "");
  const [text, setText] = useState(initialText ?? "");
  const [drag, setDrag] = useState(false);
  const files = useAttachments();
  const input = useRef<HTMLInputElement>(null);
  const ready = !!subject && (text.trim().length > 0 || files.ids.length > 0) && !busy && !files.uploading;

  async function submit() {
    if (!ready) return;
    if (await onCreate(subject, text.trim(), files.ids)) {
      setText("");
      files.clear();
    }
  }

  return (
    <div className="grid gap-5 px-4 pb-5">
      <label className="grid gap-2">
        <span className="text-[13.5px] font-semibold text-ink">What do you need help with?</span>
        <span className="relative">
          <select value={subject} onChange={(e) => setSubject(e.target.value)} className={cn(fieldCls, "h-12 appearance-none px-3.5 pr-10", !subject && "text-[#6b7385]")}>
            <option value="" disabled>
              Select a category
            </option>
            {subjects.map((s) => (
              <option key={s} value={s} className="text-ink">
                {s}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        </span>
      </label>

      <label className="grid gap-2">
        <span className="text-[13.5px] font-semibold text-ink">
          Describe your issue <span className="text-red-500">*</span>
        </span>
        <textarea
          value={text}
          rows={5}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const imgs = imageFiles(e.clipboardData.files);
            if (imgs.length) {
              e.preventDefault();
              files.add(imgs);
            }
          }}
          placeholder="Tell us what happened…"
          className={cn(fieldCls, "resize-y px-3.5 py-3 leading-relaxed")}
        />
      </label>

      <div>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            files.add(imageFiles(e.dataTransfer.files));
          }}
          className={cn("overflow-hidden rounded-xl border border-dashed bg-white transition-colors", drag ? "border-accent bg-accent-soft/40" : "border-[#d5dae3]")}
        >
          <Thumbs items={files.items} onRemove={files.remove} />
          <button type="button" onClick={() => input.current?.click()} className="flex w-full items-center gap-2.5 px-3.5 py-3.5 text-left text-[14px] font-medium text-ink transition-colors hover:text-accent-ink">
            <Paperclip className="size-4 shrink-0" aria-hidden /> Add screenshots
          </button>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          hidden
          onChange={(e) => {
            files.add(imageFiles(e.target.files));
            e.target.value = "";
          }}
        />
        <p className="mt-2 text-[11.5px] text-muted">JPG, PNG, WEBP or GIF · Up to 6 images · 8 MB each · You can also paste them</p>
      </div>

      <button
        type="button"
        onClick={submit}
        disabled={!ready}
        className="btn-grad inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold disabled:cursor-not-allowed disabled:bg-none! disabled:bg-[#a3aab7]! disabled:shadow-none!"
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <TicketPlus className="size-4" aria-hidden />} Create ticket
      </button>
      <p className="-mt-2 text-center text-[11.5px] leading-relaxed text-muted">Never share passwords, PINs or one-time codes here.</p>
    </div>
  );
}

/* ---------------------------------------------------------------- views */

function FaqList({ faqs, query, limit, onOpen }: { faqs: Faq[]; query: string; limit?: number; onOpen: (f: Faq) => void }) {
  const q = query.trim().toLowerCase();
  const list = (q ? faqs.filter((f) => `${f.question} ${f.answer} ${f.category ?? ""}`.toLowerCase().includes(q)) : faqs).slice(0, limit ?? 999);
  if (!list.length) return <p className="px-4 py-6 text-center text-[13px] text-muted">No answers match. Raise a ticket and we’ll help.</p>;
  return (
    <ul className="divide-y divide-line">
      {list.map((f) => (
        <li key={f.id}>
          <button type="button" onClick={() => onOpen(f)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[14px] leading-snug text-ink transition-colors hover:bg-soft/70">
            <span className="flex-1">{f.question}</span>
            <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search for help"
        className="h-11 w-full rounded-xl border border-line bg-white pl-10 pr-3 text-[14px] text-ink outline-none focus-visible:outline-none! transition-colors placeholder:text-[#9aa1ad] focus:border-accent focus:ring-4 focus:ring-accent/15"
      />
    </div>
  );
}

function Bubble({ m }: { m: Msg }) {
  if (m.from === "system")
    return (
      <div className="flex justify-center">
        <span className="rounded-full bg-soft px-3 py-1 text-center text-[11.5px] text-muted">{m.body}</span>
      </div>
    );
  const mine = m.from === "user";
  return (
    <div className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")}>
      {!mine && (
        <span className="flex items-center gap-1.5 px-1 text-[11.5px] font-medium text-muted">
          {m.from === "ai" ? <Sparkles className="size-3 text-accent" aria-hidden /> : <UserRound className="size-3 text-accent" aria-hidden />}
          {m.name}
          {m.from === "ai" && <span className="rounded bg-accent-soft px-1 text-[9.5px] font-semibold uppercase tracking-wide text-accent-ink">AI</span>}
        </span>
      )}
      <div className={cn("max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed", mine ? "rounded-br-md bg-accent text-white" : "rounded-bl-md bg-soft text-ink")}>
        {m.body && (
          <p className="whitespace-pre-wrap break-words">
            <Rich text={m.body} />
          </p>
        )}
        {m.attachments.length > 0 && (
          <div className={cn("grid grid-cols-2 gap-1.5", m.body && "mt-2")}>
            {m.attachments.map((a) => (
              <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg ring-1 ring-black/5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.url} alt={a.name} className="aspect-square w-full object-cover" loading="lazy" />
              </a>
            ))}
          </div>
        )}
      </div>
      <span className="px-1 text-[10.5px] text-muted">{ago(m.at)}</span>
    </div>
  );
}

function Typing() {
  return (
    <div className="flex items-start">
      <div className="flex items-center gap-2 rounded-2xl rounded-bl-md bg-soft px-3.5 py-3 text-[12.5px] text-muted">
        <span className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-1.5 animate-bounce rounded-full bg-accent/70" style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </span>
        AI assistant is thinking
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Ask AI */

const SUGGESTIONS = ["How does cashback work?", "How do I join the 5X Traders community?", "Why isn’t my broker account found?"];

function AskAi({ onTicket }: { onTicket: (text: string) => void }) {
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(true);
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMsg[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    call<{ available: boolean; chatId: string | null; messages: AiMsg[] }>("/api/support/ai")
      .then((r) => {
        setAvailable(r.available);
        setChatId(r.chatId);
        setMessages(r.messages);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length, sending]);

  async function ask(text: string, ids: string[], atts: Att[] = []) {
    setSending(true);
    setError(null);
    setMessages((l) => [...l, { id: `local-${Date.now()}`, role: "user", body: text, at: new Date().toISOString(), attachments: atts }]);
    try {
      const r = await call<{ chatId: string; reply: { id: string; body: string; handoff: boolean } }>("/api/support/ai", { chatId, message: text, attachments: ids });
      setChatId(r.chatId);
      setMessages((l) => [...l, { id: r.reply.id, role: "assistant", body: r.reply.body, handoff: r.reply.handoff, at: new Date().toISOString(), attachments: [] }]);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return true;
    } finally {
      setSending(false);
    }
  }

  const lastQuestion = [...messages].reverse().find((m) => m.role === "user")?.body ?? "";

  if (!loaded)
    return (
      <div className="grid flex-1 place-items-center py-16">
        <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
      </div>
    );
  if (!available)
    return (
      <div className="px-4 pb-5">
        <div className="rounded-2xl border border-line bg-white p-5 text-center">
          <Sparkles className="mx-auto size-6 text-accent" aria-hidden />
          <p className="mt-3 text-[14px] text-body">The AI assistant is offline right now. The team can help you with a ticket.</p>
          <button type="button" onClick={() => onTicket("")} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-semibold text-white">
            <TicketPlus className="size-4" aria-hidden /> Raise a ticket
          </button>
        </div>
      </div>
    );

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-1 flex-col gap-4 px-4 pb-4">
        {messages.length === 0 ? (
          <div className="rounded-2xl border border-line bg-white p-4">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <Sparkles className="size-4 text-accent" aria-hidden /> AI assistant
            </div>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-body">
              Ask anything about your account, broker accounts, the community, the videos, the indicators or cashback. I answer instantly; for anything I can’t do, raise a ticket and the team will help.
            </p>
            <div className="mt-3 grid gap-2">
              {SUGGESTIONS.map((q) => (
                <button key={q} type="button" disabled={sending} onClick={() => void ask(q, [])} className="rounded-xl border border-line px-3 py-2.5 text-left text-[13px] font-medium text-ink transition-colors hover:border-accent/40 hover:bg-accent-soft/40">
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] text-muted">Answers are generated by AI and may be wrong.</span>
            <button
              type="button"
              disabled={sending}
              onClick={() => {
                setChatId(null);
                setMessages([]);
                setError(null);
              }}
              className="text-[12px] font-semibold text-accent-ink hover:underline"
            >
              New chat
            </button>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className="grid gap-2">
            <Bubble m={{ id: m.id, from: m.role === "user" ? "user" : "ai", name: m.role === "user" ? "You" : "AI assistant", body: m.body, at: m.at, attachments: m.attachments }} />
            {m.handoff && (
              <button type="button" onClick={() => onTicket(lastQuestion)} className="flex items-center justify-center gap-2 self-start rounded-xl bg-ink px-4 py-2.5 text-[13px] font-semibold text-white">
                <TicketPlus className="size-4" aria-hidden /> Raise a ticket with the team
              </button>
            )}
          </div>
        ))}
        {sending && <Typing />}
        {error && <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 ring-1 ring-red-200">{error}</p>}
        <div ref={end} />
      </div>
      <div className="sticky bottom-0 border-t border-line bg-white px-3 pb-3 pt-2.5">
        <Composer placeholder="Ask a question…" busy={sending} onSend={(text, ids, atts) => ask(text, ids, atts)} minRows={1} sendLabel="Ask" />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- draggable floating button */

const FAB = 56;
const EDGE = 20;
const FAB_KEY = "yg-support-fab";
type FabPos = { side: "left" | "right"; bottom: number };
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * The support button can be dragged anywhere; on release it snaps to the nearest side at that height.
 * A tap still opens the widget (a drag starts after 6 px). The spot is remembered in this browser.
 */
function useDraggableFab() {
  const [pos, setPos] = useState<FabPos>({ side: "right", bottom: EDGE });
  const [win, setWin] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [stickyBar, setStickyBar] = useState(false);
  const start = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(FAB_KEY) || "null");
      if (p && (p.side === "left" || p.side === "right") && Number.isFinite(p.bottom)) setPos({ side: p.side, bottom: p.bottom });
    } catch {
      /* no saved spot */
    }
    const size = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    size();
    window.addEventListener("resize", size);
    // Phones: stay above the "Log in" bar (StickyJoin sets data-sticky-bar on <html>).
    const root = document.documentElement;
    const watch = () => setStickyBar(root.dataset.stickyBar === "1");
    watch();
    const obs = new MutationObserver(watch);
    obs.observe(root, { attributes: true, attributeFilter: ["data-sticky-bar"] });
    return () => {
      window.removeEventListener("resize", size);
      obs.disconnect();
    };
  }, []);

  const minBottom = stickyBar && win.w < 1024 ? 92 : 16;
  const bottom = clamp(pos.bottom, minBottom, win.h - FAB - 72);
  const left = drag ? drag.x : pos.side === "left" ? EDGE : win.w - FAB - EDGE;
  const top = drag ? drag.y : win.h - FAB - bottom;

  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      start.current = { px: e.clientX, py: e.clientY, x: left, y: top, moved: false };
      dragged.current = false;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* some browsers refuse capture; dragging still works while the pointer stays over the button */
      }
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      const s = start.current;
      if (!s) return;
      const dx = e.clientX - s.px;
      const dy = e.clientY - s.py;
      if (!s.moved && Math.hypot(dx, dy) < 6) return;
      s.moved = true;
      dragged.current = true;
      setDrag({ x: clamp(s.x + dx, 8, win.w - FAB - 8), y: clamp(s.y + dy, 8, win.h - FAB - 8) });
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      const s = start.current;
      start.current = null;
      if (!s?.moved) return;
      const x = clamp(s.x + e.clientX - s.px, 8, win.w - FAB - 8);
      const y = clamp(s.y + e.clientY - s.py, 8, win.h - FAB - 8);
      const next: FabPos = { side: x + FAB / 2 < win.w / 2 ? "left" : "right", bottom: Math.round(win.h - y - FAB) };
      setPos(next);
      setDrag(null);
      try {
        localStorage.setItem(FAB_KEY, JSON.stringify(next));
      } catch {
        /* not saved */
      }
    },
    onPointerCancel: () => {
      start.current = null;
      setDrag(null);
    },
    // A drag isn't a click.
    onClickCapture: (e: React.MouseEvent) => {
      if (dragged.current) {
        e.preventDefault();
        e.stopPropagation();
        dragged.current = false;
      }
    },
  };

  return { ready: win.w > 0, style: { left, top }, dragging: !!drag, side: pos.side, handlers };
}

/* ---------------------------------------------------------------- the widget */

export default function SupportWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [view, setView] = useState<View>({ name: "home" });
  const [query, setQuery] = useState("");
  const [tickets, setTickets] = useState<Card[] | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "open" | "closed">("all");
  const scroller = useRef<HTMLDivElement>(null);
  const fab = useDraggableFab();

  const loadState = useCallback(async () => {
    try {
      setState(await call<State>("/api/support/state"));
    } catch {
      /* keep the last state */
    }
  }, []);

  // Unread replies on the floating button: on load, then every 90 seconds while the tab is visible.
  useEffect(() => {
    void loadState();
    const t = setInterval(() => document.visibilityState === "visible" && loadState(), 90_000);
    return () => clearInterval(t);
  }, [loadState, pathname]);

  // Open from anywhere (openSupport()), and after logging in from the widget (?support=1).
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<SupportOpen>).detail ?? {};
      setOpen(true);
      setError(null);
      if (d.view === "new") setView({ name: "new", subject: d.subject });
      else if (d.view) setView({ name: d.view } as View);
    };
    window.addEventListener(SUPPORT_EVENT, on);
    const url = new URL(window.location.href);
    if (url.searchParams.get("support") === "1") {
      setOpen(true);
      url.searchParams.delete("support");
      window.history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
    }
    return () => window.removeEventListener(SUPPORT_EVENT, on);
  }, []);

  useEffect(() => {
    if (open) void loadState();
  }, [open, loadState]);

  // Lock the page behind the widget on phones.
  useEffect(() => {
    if (!open || window.innerWidth >= 768) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  const loadTickets = useCallback(async () => {
    try {
      setTickets((await call<{ tickets: Card[] }>("/api/support/tickets")).tickets);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const loadThread = useCallback(async (id: string) => {
    try {
      const t = await call<Thread>(`/api/support/tickets/${id}`);
      setThread((prev) => {
        if (prev && prev.ticket.id === id && prev.messages.length === t.messages.length && prev.ticket.status === t.ticket.status) return prev;
        return t;
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!open || !state?.signedIn) return;
    if (view.name === "tickets") void loadTickets();
    if (view.name === "thread") {
      setThread((t) => (t?.ticket.id === view.id ? t : null));
      void loadThread(view.id).then(loadState);
    }
  }, [open, view, state?.signedIn, loadTickets, loadThread, loadState]);

  // Live updates in an open ticket: every 10 s while it's on screen.
  const threadId = view.name === "thread" ? view.id : null;
  useEffect(() => {
    if (!open || !threadId) return;
    const t = setInterval(() => document.visibilityState === "visible" && loadThread(threadId), 10_000);
    return () => clearInterval(t);
  }, [open, threadId, loadThread]);

  useEffect(() => {
    if (view.name === "thread") scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [thread?.messages.length, view.name]);

  const go = (v: View) => {
    setError(null);
    setView(v);
    scroller.current?.scrollTo({ top: 0 });
  };

  async function createTicket(subject: string, text: string, ids: string[]) {
    setBusy(true);
    setError(null);
    try {
      const r = await call<{ id: string }>("/api/support/tickets", { subject, body: text, attachments: ids });
      setThread(null);
      go({ name: "thread", id: r.id });
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function reply(id: string, text: string, ids: string[]) {
    setBusy(true);
    setError(null);
    try {
      await call(`/api/support/tickets/${id}`, { body: text, attachments: ids });
      await loadThread(id);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function act(id: string, action: "close") {
    setBusy(true);
    setError(null);
    try {
      await call(`/api/support/tickets/${id}`, { action });
      await loadThread(id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const unread = state?.unread ?? 0;
  const faqs = useMemo(() => state?.faqs ?? [], [state?.faqs]);
  if (pathname?.startsWith("/login") || (state && !state.enabled)) return null;

  const tab = view.name === "tickets" || view.name === "thread" ? "tickets" : view.name === "help" || view.name === "faq" ? "help" : view.name === "ai" ? "ai" : "home";
  const showHero = view.name === "home";
  const loginHref = `/login?next=${encodeURIComponent(`${pathname || "/"}?support=1`)}`;

  /* ---------- body by view ---------- */
  let body: React.ReactNode;
  if (!state) {
    body = (
      <div className="grid flex-1 place-items-center py-16">
        <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
      </div>
    );
  } else if (!state.signedIn) {
    body = (
      <div className="px-5 pb-6">
        <div className="rounded-2xl border border-line bg-white p-5 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
            <LogIn className="size-5" aria-hidden />
          </span>
          <div className="mt-4 font-display text-lg font-bold tracking-tight text-ink">Log in to get help</div>
          <p className="mx-auto mt-1.5 max-w-[30ch] text-[13.5px] leading-relaxed text-body">Support is for members. Log in with your email and you’ll come straight back here.</p>
          <a href={loginHref} className="btn-grad mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold">
            <LogIn className="size-4" aria-hidden /> Log in
          </a>
        </div>
      </div>
    );
  } else if (view.name === "home") {
    body = (
      <div className="grid gap-3 px-4 pb-5">
        <button type="button" onClick={() => go({ name: "new" })} className="flex items-center gap-3 rounded-2xl bg-ink px-4 py-4 text-left text-white transition-transform hover:-translate-y-0.5">
          <TicketPlus className="size-5 shrink-0" aria-hidden />
          <span className="flex-1 text-[15px] font-semibold">Raise a ticket</span>
          <ChevronRight className="size-4 opacity-70" aria-hidden />
        </button>
        <button type="button" onClick={() => go({ name: "ai" })} className="flex items-center gap-3 rounded-2xl border border-accent/25 bg-accent-soft/50 px-4 py-4 text-left text-ink transition-colors hover:border-accent/50">
          <Sparkles className="size-5 shrink-0 text-accent" aria-hidden />
          <span className="flex-1">
            <span className="block text-[15px] font-semibold">Ask AI</span>
            <span className="block text-[12px] text-muted">Instant answers, any time</span>
          </span>
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </button>
        <button type="button" onClick={() => go({ name: "tickets" })} className="flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-4 text-left text-ink transition-colors hover:border-accent/40">
          <Ticket className="size-5 shrink-0" aria-hidden />
          <span className="flex-1 text-[15px] font-semibold">Track a ticket</span>
          {unread > 0 && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">{unread} new</span>}
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </button>
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="p-3">
            <SearchBox value={query} onChange={setQuery} />
          </div>
          <FaqList faqs={faqs} query={query} limit={query ? 8 : 5} onOpen={(f) => go({ name: "faq", faq: f })} />
          {!query && faqs.length > 5 && (
            <button type="button" onClick={() => go({ name: "help" })} className="w-full border-t border-line px-4 py-3 text-left text-[13px] font-semibold text-accent-ink hover:bg-soft/70">
              See all {faqs.length} answers
            </button>
          )}
        </div>
      </div>
    );
  } else if (view.name === "help") {
    body = (
      <div className="grid gap-3 px-4 pb-5">
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="p-3">
            <SearchBox value={query} onChange={setQuery} />
          </div>
          <FaqList faqs={faqs} query={query} onOpen={(f) => go({ name: "faq", faq: f })} />
        </div>
        <button type="button" onClick={() => go({ name: "new" })} className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-accent/40 bg-accent-soft/40 px-4 py-3.5 text-[14px] font-semibold text-accent-ink hover:bg-accent-soft/70">
          <TicketPlus className="size-4" aria-hidden /> Still need help? Raise a ticket
        </button>
      </div>
    );
  } else if (view.name === "faq") {
    body = (
      <div className="px-4 pb-5">
        <div className="rounded-2xl border border-line bg-white p-5">
          {view.faq.category && <div className="text-[11.5px] font-semibold uppercase tracking-wide text-accent-ink">{view.faq.category}</div>}
          <h3 className="mt-1 font-display text-lg font-bold leading-snug tracking-tight text-ink">{view.faq.question}</h3>
          <p className="mt-3 whitespace-pre-wrap text-[14px] leading-relaxed text-body">
            <Rich text={view.faq.answer} />
          </p>
        </div>
        <button type="button" onClick={() => go({ name: "new" })} className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-ink px-4 py-3.5 text-[14px] font-semibold text-white">
          <TicketPlus className="size-4" aria-hidden /> Didn’t help? Raise a ticket
        </button>
      </div>
    );
  } else if (view.name === "new") {
    body = <NewTicket key={`${view.subject ?? ""}|${view.text ?? ""}`} subjects={state.subjects ?? []} initial={view.subject} initialText={view.text} busy={busy} onCreate={createTicket} />;
  } else if (view.name === "ai") {
    body = <AskAi onTicket={(text) => go({ name: "new", text: text ? `${text}\n\n` : undefined })} />;
  } else if (view.name === "tickets") {
    const shown = (tickets ?? []).filter((t) => filter === "all" || (filter === "closed" ? t.status === "closed" : t.status !== "closed"));
    body = (
      <div className="px-4 pb-5">
        <div className="mb-4 flex gap-2">
          {(["all", "open", "closed"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={cn("rounded-full border px-3.5 py-1.5 text-[13px] font-medium capitalize transition-colors", filter === k ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:border-accent/40")}
            >
              {k}
            </button>
          ))}
        </div>
        {!tickets ? (
          <div className="grid place-items-center py-14">
            <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
          </div>
        ) : shown.length === 0 ? (
          <div className="pt-6 text-center">
            <p className="text-[14px] text-body">{tickets.length === 0 ? "You haven’t raised any tickets yet." : filter === "open" ? "No open tickets." : "No closed tickets."}</p>
            <button type="button" onClick={() => go({ name: "new" })} className="mt-8 flex h-12 w-full items-center justify-center rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-ink/90">
              New ticket
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {shown.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => go({ name: "thread", id: t.id })} className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-soft/70">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", t.unread ? "bg-accent" : "bg-transparent")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className={cn("truncate text-[14px] text-ink", t.unread ? "font-bold" : "font-semibold")}>{t.subject}</span>
                      <span className="ml-auto shrink-0 text-[11px] text-muted">{ago(t.updatedAt)}</span>
                    </span>
                    {t.preview && <span className="mt-0.5 line-clamp-1 text-[12.5px] text-muted">{t.preview}</span>}
                    <span className={cn("mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1", TONE[t.tone])}>
                      #{t.id} · {t.statusLabel}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  } else {
    const t = thread?.ticket;
    body = !thread ? (
      <div className="grid flex-1 place-items-center py-14">
        <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
      </div>
    ) : (
      <div className="flex min-h-full flex-col gap-4 px-4 pb-4 pt-1">
        {thread.messages.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}
      </div>
    );
  }

  const threadFooter =
    view.name === "thread" && thread && state?.signedIn ? (
      <div className="border-t border-line bg-white px-3 pb-3 pt-2.5">
        {thread.ticket.status !== "closed" && (
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[12px]">
            <button type="button" disabled={busy} onClick={() => act(thread.ticket.id, "close")} className="inline-flex items-center gap-1 font-medium text-muted hover:text-ink">
              <CircleCheck className="size-3.5" aria-hidden /> Problem solved, close ticket
            </button>
          </div>
        )}
        {thread.ticket.status === "closed" && <p className="mb-2 px-1 text-[12px] text-muted">This ticket is closed. Sending a message reopens it.</p>}
        <Composer placeholder="Write a reply…" busy={busy} onSend={(text, ids) => reply(thread.ticket.id, text, ids)} minRows={1} />
      </div>
    ) : null;

  const title =
    view.name === "new" ? "Raise a ticket" : view.name === "ai" ? "Ask AI" : view.name === "tickets" ? "My Tickets" : view.name === "help" ? "Help" : view.name === "faq" ? "Help" : view.name === "thread" ? (thread?.ticket.subject ?? "Ticket") : "Support";
  const back = view.name === "faq" ? () => go({ name: "help" }) : view.name === "thread" ? () => go({ name: "tickets" }) : view.name === "new" ? () => go({ name: "home" }) : null;

  return (
    <>
      {/* ---------- floating button ---------- */}
      <motion.button
        type="button"
        aria-label={open ? "Close support" : "Open support"}
        onClick={() => setOpen((o) => !o)}
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 320, damping: 22, delay: 0.6 }}
        {...fab.handlers}
        style={fab.ready ? fab.style : undefined}
        title="Support (drag to move)"
        className={cn(
          "support-fab btn-grad fixed z-[95] grid size-14 touch-none select-none place-items-center rounded-full shadow-[0_18px_40px_-14px_rgba(37,99,235,0.8)]",
          !fab.ready && "bottom-5 right-5",
          fab.dragging ? "cursor-grabbing scale-105! shadow-[0_24px_50px_-14px_rgba(37,99,235,0.9)]" : "cursor-grab transition-[left,top] duration-300 ease-out",
          open && "max-md:hidden",
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={open ? "x" : "help"} initial={{ rotate: -60, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 60, opacity: 0 }} transition={{ duration: 0.18 }}>
            {open ? <X className="size-6" aria-hidden /> : <LifeBuoy className="size-6" aria-hidden />}
          </motion.span>
        </AnimatePresence>
        {!open && unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-[#ef4444] px-1 text-[11px] font-bold leading-5 text-white ring-2 ring-white">{unread}</span>
        )}
      </motion.button>

      {/* ---------- panel ---------- */}
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Support"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            style={{ transformOrigin: fab.side === "left" ? "bottom left" : "bottom right" }}
            className={cn(
              "fixed z-[96] flex flex-col overflow-hidden bg-[#f8fafc] shadow-[0_40px_100px_-30px_rgba(11,18,32,0.55)] ring-1 ring-black/5",
              "inset-0 h-[100dvh] w-screen md:inset-auto md:bottom-24 md:rounded-[1.75rem]",
              fab.side === "left" ? "md:left-5" : "md:right-5",
              wide ? "md:h-[min(52rem,calc(100dvh-7.5rem))] md:w-[min(40rem,calc(100vw-2.5rem))]" : "md:h-[min(40rem,calc(100dvh-7.5rem))] md:w-[24rem]",
            )}
          >
            {/* header */}
            <div className="relative shrink-0 overflow-hidden">
              <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,#1d4ed8_0%,#2563eb_48%,#60a5fa_76%,rgba(248,250,252,0)_100%)]" />
              <div aria-hidden className="absolute -right-16 -top-20 size-56 rounded-full bg-[radial-gradient(closest-side,rgba(125,211,252,0.5),transparent)]" />
              <div className="relative flex items-center gap-1 px-5 pt-[max(1rem,env(safe-area-inset-top))]">
                <div className="min-w-0 flex-1 truncate text-[14px] font-semibold text-white">The Trader Circle Support</div>
                <button type="button" onClick={() => setWide((w) => !w)} aria-label={wide ? "Smaller" : "Larger"} className="hidden size-8 place-items-center rounded-full text-white hover:bg-white/15 md:grid">
                  {wide ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
                </button>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="-mr-1.5 grid size-8 place-items-center rounded-full text-white hover:bg-white/15">
                  <X className="size-4" />
                </button>
              </div>
              <div className={cn("relative flex items-start gap-2 px-5", showHero ? "pb-10 pt-6" : "pb-8 pt-4")}>
                {back && (
                  <button type="button" onClick={back} aria-label="Back" className="-ml-1.5 mt-px grid size-8 shrink-0 place-items-center rounded-full text-white hover:bg-white/15">
                    <ArrowLeft className="size-[1.15rem]" />
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className={cn("font-display font-bold tracking-[-0.03em] text-white", showHero ? "max-w-[16ch] text-[1.75rem] leading-[1.1]" : "truncate text-[1.3rem] leading-8")}>
                    {showHero ? `${state?.signedIn && state.name ? `Hi ${state.name}. ` : ""}${state?.greeting ?? "How can we help you today?"}` : title}
                  </h2>
                  {view.name === "thread" && thread && (
                    <div className="mt-1 flex items-center gap-2 text-[11.5px] text-white/85">
                      <span>#{thread.ticket.id}</span>
                      <span className="rounded-full bg-white/20 px-2 py-0.5 font-semibold text-white">{thread.ticket.statusLabel}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* body */}
            <div ref={scroller} className="relative flex-1 overflow-y-auto overscroll-contain">
              {error && <p className="mx-4 mb-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 ring-1 ring-red-200">{error}</p>}
              {body}
            </div>

            {threadFooter}

            {/* tabs */}
            {state?.signedIn && view.name !== "thread" && (
              <nav className="grid shrink-0 grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)]">
                {[
                  { k: "home", label: "Home", icon: House, v: { name: "home" } as View },
                  { k: "ai", label: "Ask AI", icon: Sparkles, v: { name: "ai" } as View },
                  { k: "tickets", label: "My Tickets", icon: Ticket, v: { name: "tickets" } as View },
                  { k: "help", label: "Help", icon: LifeBuoy, v: { name: "help" } as View },
                ].map((x) => (
                  <button key={x.k} type="button" onClick={() => go(x.v)} className={cn("relative flex flex-col items-center gap-1 py-2.5 text-[11.5px] font-medium transition-colors", tab === x.k ? "text-accent" : "text-muted hover:text-ink")}>
                    <x.icon className="size-5" aria-hidden />
                    {x.label}
                    {x.k === "tickets" && unread > 0 && <span className="absolute right-[calc(50%-1.1rem)] top-1.5 size-2 rounded-full bg-[#ef4444]" />}
                  </button>
                ))}
              </nav>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
