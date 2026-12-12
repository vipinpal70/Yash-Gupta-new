import { ShieldCheck, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import LoginFlow from "@/components/member/LoginFlow";
import { loginConfig } from "@/lib/member/config";
import { safeNext } from "@/lib/member/next";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in with your email to reach the 5X Traders community, the exclusive videos, the MTF indicators and cashback.",
  robots: { index: false },
};

const POINTS = [
  "Log in with your email and a one-time code. No password to remember.",
  "Connect your Elefin, XM or CoinSwitch account to unlock the community, the videos, the indicators and cashback.",
  "One account for everything, with your Telegram and devices in one place.",
];

/** DWP-style split screen: a dark brand panel on the left, the email login on the right. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const one = (k: string) => (Array.isArray(q[k]) ? q[k]![0] : (q[k] as string | undefined)) ?? null;
  const next = safeNext(one("next"));
  if (await getMember()) redirect(next);
  const options = await loginConfig();
  const tgError = one("tg_error")?.slice(0, 300) ?? null;
  const year = new Date().getFullYear();

  return (
    <div className="flex min-h-dvh items-start bg-white">
      {/* ---------- brand panel ---------- */}
      <aside className="login-panel sticky top-0 hidden h-dvh w-[46%] max-w-[44rem] shrink-0 flex-col justify-between overflow-hidden p-10 text-white lg:flex xl:p-12">
        <Link href="/" className="relative border-l-2 border-accent pl-3.5 leading-tight">
          <span className="block font-display text-[15px] font-bold tracking-tight">The Trader Circle</span>
          <span className="block text-[13px] font-semibold text-[#7cb2ff]">Member login</span>
        </Link>

        <div className="relative max-w-[36rem]">
          <h1 className="font-display text-[clamp(2.2rem,3.1vw,3.2rem)] font-bold leading-[1.04] tracking-[-0.04em]">
            One login.
            <span className="mt-1 block bg-gradient-to-r from-[#60a5fa] to-[#38bdf8] bg-clip-text text-transparent">Everything Yash offers.</span>
          </h1>
          <ul className="mt-9 grid gap-4">
            {POINTS.map((p) => (
              <li key={p} className="flex items-start gap-3 text-[15px] leading-relaxed text-white/75">
                <ShieldCheck className="mt-0.5 size-[18px] shrink-0 text-[#60a5fa]" strokeWidth={1.8} aria-hidden />
                {p}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/45">© {year} The Trader Circle</p>
      </aside>

      {/* ---------- form ---------- */}
      <div className="login-side relative flex min-h-dvh min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-5 pt-5 sm:px-8 sm:pt-7">
          <Link href="/" className="border-l-2 border-accent pl-3 leading-tight lg:invisible">
            <span className="block font-display text-sm font-bold tracking-tight text-ink">The Trader Circle</span>
            <span className="block text-xs font-semibold text-accent-ink">Member login</span>
          </Link>
          <Link
            href="/"
            aria-label="Close and go back to the website"
            className="grid size-10 place-items-center rounded-full border border-line bg-white text-muted shadow-sm transition-colors hover:border-ink/20 hover:text-ink"
          >
            <X className="size-4" aria-hidden />
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 pb-12 pt-6 sm:px-8">
          <div className="w-full max-w-[25rem]">
            <LoginFlow options={options} next={next} tgError={tgError} />
          </div>
        </div>
      </div>
    </div>
  );
}
