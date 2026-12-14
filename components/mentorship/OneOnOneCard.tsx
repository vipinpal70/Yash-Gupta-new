"use client";

import { UserRound } from "lucide-react";
import { useState } from "react";
import type { OneOnOneProgram } from "@/lib/programs";
import { cn } from "../ui";
import ProgramCta from "./ProgramCta";

const MODES = [
  { id: "online", label: "Online" },
  { id: "offline", label: "Offline" },
] as const;

/** The 1-on-1 program, with a switch between its online and offline versions. */
export default function OneOnOneCard({ program }: { program: OneOnOneProgram }) {
  const [mode, setMode] = useState<(typeof MODES)[number]["id"]>("online");
  return (
    <article className="mentor-card flex h-full flex-col rounded-[22px] p-6 sm:p-8">
      <div className="flex items-start justify-between gap-3">
        <span className="m-icon grid size-11 shrink-0 place-items-center rounded-xl">
          <UserRound className="size-5" strokeWidth={1.7} aria-hidden />
        </span>
        <span className="m-pill rounded-full px-2.5 py-1 text-xs font-semibold">{program.tag}</span>
      </div>
      <h3 className="m-title mt-8 font-display text-3xl font-bold leading-none tracking-[-0.035em]">{program.title}</h3>

      <div role="group" aria-label="1-on-1 format" className="m-pill mt-5 grid w-full max-w-[16rem] grid-cols-2 rounded-full p-1">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={mode === m.id}
            onClick={() => setMode(m.id)}
            className={cn("h-10 rounded-full text-sm font-semibold transition-colors", mode === m.id && "bg-white text-ink shadow-sm")}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Both texts share one grid cell, so switching never changes the card's height. */}
      <div className="m-body mt-5 grid max-w-[46ch] leading-relaxed">
        {MODES.map((m) => (
          <p key={m.id} aria-hidden={mode !== m.id} className={cn("col-start-1 row-start-1 transition-opacity duration-300 motion-reduce:transition-none", mode === m.id ? "opacity-100" : "invisible opacity-0")}>
            {program[m.id]}
          </p>
        ))}
      </div>
      <div className="mt-auto pt-8">
        <ProgramCta label={program.cta} href={program.href} comingSoon={program.comingSoon} />
      </div>
    </article>
  );
}
