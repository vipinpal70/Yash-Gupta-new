import { Play, Send } from "lucide-react";
import ChromePlay from "../site/ChromePlay";

// Same pairing as the homepage videos section: #1c2331 through ACES tone mapping renders as exactly #0b1220.
const BG = "#0b1220";
const CANVAS_BG = "#1c2331";
const glass = "bg-[#101a2e]/70 ring-1 ring-white/[0.08] backdrop-blur-xl shadow-[0_30px_60px_-30px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.07)]";

/** Hero visual for /exclusive (logged out): the liquid-chrome play button on a dark card, with a lesson count and a Telegram delivery. */
export default function ExclusiveVisual({ count, firstTitle, bot }: { count: number; firstTitle: string; bot: string }) {
  return (
    <div className="relative overflow-hidden rounded-[2rem] text-white" style={{ backgroundColor: BG }}>
      <div aria-hidden className="pointer-events-none absolute -right-40 -top-48 size-[34rem] rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.28),transparent)]" />
      <div aria-hidden className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      <div className="relative aspect-[5/5] sm:aspect-[6/5]">
        <ChromePlay
          background={CANVAS_BG}
          className="absolute inset-0 [mask-image:radial-gradient(closest-side,#000_62%,transparent)] [-webkit-mask-image:radial-gradient(closest-side,#000_62%,transparent)]"
        />

        {count > 0 && (
          <div className={`yg-float pointer-events-none absolute right-4 top-5 inline-flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-[13px] font-medium sm:right-6 sm:top-7 ${glass}`}>
            <span className="btn-grad grid size-7 place-items-center rounded-full">
              <Play className="size-3 translate-x-px" fill="currentColor" aria-hidden />
            </span>
            {count} lesson{count === 1 ? "" : "s"}
          </div>
        )}

        <div className={`yg-float-slow pointer-events-none absolute bottom-5 left-4 w-[15.5rem] rounded-2xl p-3.5 sm:bottom-7 sm:left-6 sm:w-[17rem] ${glass}`}>
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#229ED9] text-white shadow-[0_6px_16px_-6px_rgba(34,158,217,0.8)]">
              <Send className="size-3.5 -translate-x-px translate-y-px" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-[13px] font-semibold">{bot ? `@${bot}` : "Video bot"}</div>
              <div className="text-[11px] text-white/45">just now</div>
            </div>
          </div>
          <div className="mt-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-[13px] leading-snug">
            <span className="text-white/55">Sent to your Telegram:</span> <span className="font-semibold">{firstTitle}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
