"use client";

import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { exportMembers } from "@/app/spaceship/(panel)/videos/client-actions";
import { btn } from "./Dialog";

/** Downloads every videos member as Excel or CSV (needs the people.export permission). */
export default function ExportMembers() {
  const [busy, setBusy] = useState<"csv" | "xlsx" | null>(null);
  const [error, setError] = useState("");

  async function run(format: "csv" | "xlsx") {
    setBusy(format);
    setError("");
    const r = await exportMembers(format);
    setBusy(null);
    if (!r.ok) return setError(r.message);
    const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = r.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  return (
    <div className="flex items-center gap-2">
      <button type="button" className={btn.outline} disabled={busy !== null} onClick={() => run("xlsx")} title="Download as Excel">
        {busy === "xlsx" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />} Excel
      </button>
      <button type="button" className={btn.outline} disabled={busy !== null} onClick={() => run("csv")} title="Download as CSV">
        {busy === "csv" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />} CSV
      </button>
      {error && <span className="text-sm text-loss">{error}</span>}
    </div>
  );
}
