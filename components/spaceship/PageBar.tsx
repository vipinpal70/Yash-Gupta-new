"use client";

import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useContext } from "react";
import { ModalCloseContext } from "./DetailModal";

/** Section shown before the page title, by URL prefix (longest first). */
const SECTIONS: [string, string][] = [
  ["/spaceship/vip", "5X Traders"],
  ["/spaceship/videos", "Exclusive videos"],
  ["/spaceship/cashback", "Cashback"],
  ["/spaceship/indicators/", "MTF indicators"],
  ["/spaceship/website", "Website"],
  ["/spaceship/integrations", "Settings"],
  ["/spaceship/people/", "People"],
];

/** Sticky one-line page header: "Section / Title" on the left, actions on the right. */
export default function PageBar({ title, hint, actions }: { title: string; hint?: string; actions?: React.ReactNode }) {
  const path = usePathname();
  const close = useContext(ModalCloseContext);
  const section = SECTIONS.find(([p]) => path.startsWith(p))?.[1];
  const showSection = section && section !== title;
  // "5X Traders / 5X Traders settings" → "5X Traders / Settings"
  if (showSection && title.toLowerCase().startsWith(`${section.toLowerCase()} `)) {
    const rest = title.slice(section.length + 1);
    title = rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line bg-[#0a0a0a]/85 px-5 backdrop-blur">
      <h1 className="min-w-0 truncate text-[14px] font-semibold text-ink" title={hint}>
        {showSection && (
          <span className="font-normal text-muted">
            {section} <span className="mx-1 opacity-60">/</span>
          </span>
        )}
        {title}
      </h1>
      {(actions || close) && (
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {close && (
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              title="Close (Esc)"
              className="ml-1 grid size-8 place-items-center rounded-md border border-line text-muted transition-colors hover:bg-white/5 hover:text-ink"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}
    </header>
  );
}
