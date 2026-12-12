import { BadgeCheck, Hash, Send } from "lucide-react";

/** Hero visual for /community (logged out): a members-only channel on a dark card, with two floating notes. Illustration only. */
const glass = "bg-white/90 ring-1 ring-line backdrop-blur shadow-[0_24px_50px_-24px_rgba(11,18,32,0.45)]";

function Spark({ up = true }: { up?: boolean }) {
  const pts = up ? "0,34 14,30 26,32 38,22 50,25 62,15 76,18 90,8 104,11 120,3" : "0,8 14,12 26,9 38,18 50,15 62,24 76,20 90,28 104,25 120,32";
  return (
    <svg viewBox="0 0 120 38" className="h-10 w-full" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={up ? "sg-up" : "sg-dn"} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={up ? "#38bdf8" : "#fbbf24"} stopOpacity="0.35" />
          <stop offset="1" stopColor={up ? "#38bdf8" : "#fbbf24"} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`${pts} 120,38 0,38`} fill={`url(#${up ? "sg-up" : "sg-dn"})`} />
      <polyline points={pts} fill="none" stroke={up ? "#38bdf8" : "#fbbf24"} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export default function CommunityVisual() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[36rem] select-none pb-8 pt-6">
      <div className="relative overflow-hidden rounded-[2rem] bg-[#0b1220] p-5 text-white shadow-[0_50px_100px_-45px_rgba(11,18,32,0.75)] sm:p-6">
        <div className="pointer-events-none absolute -right-28 -top-32 size-80 rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.42),transparent)]" />
        <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

        <div className="relative">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div className="flex items-center gap-2 font-semibold">
              <Hash className="size-4 text-white/50" /> daily-outlook
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-white/55">
              <span className="size-1.5 rounded-full bg-[#4ade80]" /> Members only
            </span>
          </div>

          {[
            { tag: "BTC", title: "Bitcoin: the levels for today", note: "Weekly structure, the zone to watch and where the idea is wrong.", up: true, time: "08:45" },
            { tag: "XAU", title: "Gold: a setup is forming on the 1H", note: "Entry zone, invalidation and the reasoning, shared as it forms.", up: false, time: "11:20" },
          ].map((p) => (
            <div key={p.tag} className="mt-4 flex gap-3">
              <span className="btn-grad grid size-9 shrink-0 place-items-center rounded-full font-display text-sm font-bold">Y</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 text-[13px]">
                  <span className="font-semibold">Yash Gupta</span>
                  <span className="text-white/40">today {p.time}</span>
                </div>
                <div className="mt-1.5 rounded-2xl bg-white/[0.06] p-3.5 ring-1 ring-white/[0.06]">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10.5px] font-bold tracking-wide text-white/80">{p.tag}</span>
                    <span className="truncate text-[13.5px] font-semibold">{p.title}</span>
                  </div>
                  <Spark up={p.up} />
                  <p className="text-xs leading-relaxed text-white/55">{p.note}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className={`yg-float absolute -right-1 top-0 flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-4 text-[13px] sm:-right-4 ${glass}`}>
        <span className="grid size-7 place-items-center rounded-full bg-gain text-white">
          <BadgeCheck className="size-4" />
        </span>
        <span className="font-semibold text-ink">Verified member</span>
      </div>

      <div className={`yg-float-slow absolute -left-1 bottom-0 flex items-center gap-3 rounded-2xl px-4 py-3 sm:-left-4 ${glass}`}>
        <span className="grid size-9 place-items-center rounded-full bg-[#229ED9] text-white">
          <Send className="size-4 -translate-x-px translate-y-px" />
        </span>
        <div className="text-[13px] leading-tight">
          <div className="font-semibold text-ink">Join request approved</div>
          <div className="text-muted">Private Telegram group</div>
        </div>
      </div>
    </div>
  );
}
