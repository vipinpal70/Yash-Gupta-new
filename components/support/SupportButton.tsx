"use client";

import { openSupport, type SupportOpen } from "./open";

/** A button (styled by the caller) that opens the support widget. Use it in server components in place of contact links. */
export default function SupportButton({ children, className, view = "new", subject }: { children: React.ReactNode; className?: string } & SupportOpen) {
  return (
    <button type="button" onClick={() => openSupport({ view, subject })} className={className}>
      {children}
    </button>
  );
}
