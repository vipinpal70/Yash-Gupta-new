"use client";

import { CheckCircle2, Clock3, Loader2, Play } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "../ui";
import { ErrorText, primaryBtn, TelegramIcon, ToastView, useToast } from "../member/kit";
import { api, ApiError } from "./api";

/* The exclusive videos list for a signed-in, eligible member with Telegram connected: Get one / Get all. */

interface VideoItem {
  id: number;
  title: string;
  description: string | null;
  status: "available" | "cooldown" | "sent";
  lastSentAt: string | null;
  availableAt: string | null;
}


function waitLabel(iso: string) {
  const mins = Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 60_000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return mins % 60 ? `${h} h ${mins % 60} min` : `${h} h`;
}

const linkCls = "font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink";

export default function VideoList({ botUsername, botStarted }: { botUsername: string; botStarted: boolean }) {
  const [videos, setVideos] = useState<VideoItem[] | null>(null);
  const [sending, setSending] = useState<number | "all" | null>(null);
  const [error, setError] = useState("");
  const [needStart, setNeedStart] = useState<string | null>(null);
  const [, tick] = useState(0);
  const { toast, notify, clear } = useToast();
  const botLink = botUsername ? `https://t.me/${botUsername}` : null;

  const load = useCallback(async () => {
    try {
      const r = await api<{ videos: VideoItem[] }>("/api/videos/list");
      setVideos(r.videos);
      setError("");
    } catch (err) {
      // Signed out or no longer eligible: the server page shows the right state.
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) return window.location.reload();
      setError((err as Error).message);
      setVideos([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep cooldown countdowns fresh, and reload once a video becomes available again.
  useEffect(() => {
    const t = setInterval(() => {
      tick((n) => n + 1);
      if (videos?.some((v) => v.status === "cooldown" && v.availableAt && new Date(v.availableAt).getTime() <= Date.now())) void load();
    }, 30_000);
    return () => clearInterval(t);
  }, [videos, load]);

  async function deliver(target: number | "all") {
    setSending(target);
    setError("");
    try {
      const r = await api<{ report: { sent: number; failed: number }; videos: VideoItem[] }>("/api/videos/deliver", target === "all" ? {} : { videoIds: [target] });
      setVideos(r.videos);
      const { sent, failed } = r.report;
      notify(`${sent} video${sent === 1 ? "" : "s"} sent to your Telegram${failed ? `, ${failed} couldn’t be sent` : ""}.`, failed ? "info" : "success");
    } catch (err) {
      // The bot can't message them yet: the request is saved, pressing Start in the bot delivers it.
      if (err instanceof ApiError && err.data.code === "need_start" && typeof err.data.botUrl === "string") {
        setNeedStart(err.data.botUrl);
        return;
      }
      setError((err as Error).message);
      if (err instanceof ApiError && Array.isArray(err.data.videos)) setVideos(err.data.videos as VideoItem[]);
    } finally {
      setSending(null);
    }
  }

  const panel = "overflow-hidden rounded-[1.5rem] border border-line bg-white";

  if (needStart) {
    return (
      <div className={cn(panel, "p-5 sm:p-6")}>
        <div className="font-display text-lg font-bold tracking-tight text-ink">Open Telegram to continue</div>
        <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-body">
          Your videos are saved. Open <span className="font-semibold text-ink">@{botUsername}</span> and press <span className="font-semibold text-ink">Start</span>: they’ll be sent straight away.
        </p>
        <div className="mt-5 grid gap-2.5 sm:flex sm:items-center sm:gap-4">
          <a href={needStart} target="_blank" rel="noopener noreferrer" className={cn(primaryBtn, "sm:w-auto")}>
            <TelegramIcon className="size-5" /> Open @{botUsername}
          </a>
          <button
            type="button"
            onClick={() => {
              setNeedStart(null);
              void load();
            }}
            className={linkCls}
          >
            Back to the videos
          </button>
        </div>
      </div>
    );
  }

  const available = videos?.filter((v) => v.status === "available") ?? [];

  return (
    <div className={panel}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold tracking-tight text-ink">Lessons</h2>
          <p className="text-xs text-muted">{videos ? `${available.length} ready to send · sent to your Telegram` : "Loading…"}</p>
        </div>
      </div>

      {!botStarted && botLink && (
        <p className="border-b border-line bg-accent-soft/60 px-4 py-2.5 text-[13px] text-ink sm:px-6">
          Open{" "}
          <a href={`${botLink}?start=video`} target="_blank" rel="noopener noreferrer" className={linkCls}>
            @{botUsername}
          </a>{" "}
          and press Start once, so the videos can always reach you.
        </p>
      )}

      {!videos ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading videos
        </div>
      ) : videos.length === 0 ? (
        !error && <p className="px-6 py-10 text-center text-sm text-muted">No videos are available yet. New lessons appear here as they’re added.</p>
      ) : (
        <ul className="divide-y divide-line">
          {videos.map((v, i) => {
            const busy = sending === v.id || (sending === "all" && v.status === "available");
            return (
              <li key={v.id} className="flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
                <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg font-mono text-xs font-semibold tabular-nums", v.status === "available" ? "bg-accent-soft text-accent-ink" : "bg-soft text-muted")}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-semibold text-ink sm:text-[15px]">{v.title}</div>
                  <div className="truncate text-xs text-muted">
                    {v.status === "available" ? (v.lastSentAt ? "Available again" : "Not received yet") : v.status === "cooldown" ? `Sent · again in ${waitLabel(v.availableAt!)}` : "Sent to your Telegram"}
                  </div>
                </div>
                {v.status === "available" ? (
                  <button type="button" onClick={() => deliver(v.id)} disabled={sending !== null} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line px-3.5 text-[13px] font-semibold text-ink transition-colors hover:bg-soft disabled:opacity-50">
                    {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Play className="size-3.5" aria-hidden />} Get
                  </button>
                ) : (
                  <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold text-gain">
                    {v.status === "cooldown" ? <Clock3 className="size-3.5" aria-hidden /> : <CheckCircle2 className="size-3.5" aria-hidden />} Sent
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <div className="px-4 pb-4 sm:px-6">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
      {videos && videos.length > 0 && (
        <div className="flex border-t border-line px-4 py-3.5 sm:justify-end sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={() => deliver("all")}
            disabled={sending !== null || available.length === 0}
            className="btn-grad inline-flex h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50 sm:w-auto"
          >
            {sending === "all" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
            {sending === "all" ? "Sending" : available.length ? `Get all lessons (${available.length})` : "All lessons sent"}
          </button>
        </div>
      )}
      <ToastView toast={toast} onClose={clear} />
    </div>
  );
}
