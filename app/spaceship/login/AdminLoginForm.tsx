"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { btnCls, inputCls } from "@/components/spaceship/kit";

export default function AdminLoginForm({ setup }: { setup: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ username: "", password: "", confirm: "", remember: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (setup && f.password !== f.confirm) return setErr("The passwords don’t match.");
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/spaceship/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
    const j = await r.json().catch(() => ({ ok: false, message: "Network error" }));
    setBusy(false);
    if (!j.ok) return setErr(j.message);
    router.replace("/spaceship");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      {setup && <p className="rounded-md border border-orange-500/30 bg-orange-500/10 px-3 py-2 text-[12px] text-orange-200">No admin yet. This first account becomes the super admin.</p>}
      <input aria-label="Username" placeholder="Username" autoComplete="username" className={inputCls} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required />
      <input
        aria-label="Password"
        placeholder={setup ? "Password (10+ characters)" : "Password"}
        type="password"
        autoComplete={setup ? "new-password" : "current-password"}
        className={inputCls}
        value={f.password}
        onChange={(e) => setF({ ...f, password: e.target.value })}
        required
      />
      {setup && (
        <input aria-label="Confirm password" placeholder="Confirm password" type="password" autoComplete="new-password" className={inputCls} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required />
      )}
      <label className="flex items-center gap-2 text-[12px] text-muted">
        <input type="checkbox" checked={f.remember} onChange={(e) => setF({ ...f, remember: e.target.checked })} className="size-3.5 accent-[#f97316]" />
        Keep me signed in for 30 days
      </label>
      <button type="submit" disabled={busy} className={`${btnCls.primary} w-full`}>
        {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {setup ? "Create super admin" : "Sign in"}
      </button>
      {err && <p className="text-[12px] text-red-400">{err}</p>}
    </form>
  );
}
