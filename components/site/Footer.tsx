import { ArrowUp } from "lucide-react";
import Link from "next/link";
import type { SiteSettings } from "@/lib/settings";
import SupportButton from "../support/SupportButton";
import Brand from "./Brand";
import SectionLink from "./SectionLink";

const linkCls = "text-[1.02rem] text-white/80 transition-colors hover:text-accent";

/** Dark footer: links, social, the risk note and an oversized wordmark cut off by the bottom edge. */
export default function Footer({ site }: { site: SiteSettings }) {
  const social = [
    { label: "Telegram", href: site.telegram },
    { label: "Instagram", href: site.instagram },
    { label: "YouTube", href: site.youtube },
  ].filter((s) => s.href);

  return (
    <footer className="relative overflow-hidden bg-navy text-white">
      <span aria-hidden className="pointer-events-none absolute -left-40 top-0 size-[32rem] rounded-full bg-accent/[0.08] blur-3xl" />
      <div className="gutter relative mx-auto max-w-[90rem] pt-16 lg:pt-20">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <Brand dark />
            <p className="mt-6 max-w-[22ch] font-display text-3xl font-bold leading-tight tracking-[-0.03em]">
              Trade with structure, <span className="text-accent">not noise.</span>
            </p>
            <div className="mt-7 flex flex-wrap gap-2.5">
              {social.map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-grad-outline-dark inline-flex h-11 items-center rounded-xl px-4 text-sm font-medium text-white"
                >
                  {s.label}
                </a>
              ))}
            </div>
          </div>

          <div>
            <div className="text-sm text-white/45">Learn</div>
            <ul className="mt-4 grid gap-3">
              <li><SectionLink href="/#indicators" className={linkCls}>MTF indicators</SectionLink></li>
              {site.videosEnabled && <li><Link href="/exclusive" className={linkCls}>Exclusive videos</Link></li>}
            </ul>
          </div>

          <div>
            <div className="text-sm text-white/45">Community</div>
            <ul className="mt-4 grid gap-3">
              <li><Link href="/community" className={linkCls}>5X Traders community</Link></li>
              <li><Link href="/partners" className={linkCls}>Partner brokers</Link></li>
              <li><Link href="/cashback" className={linkCls}>Cashback</Link></li>
            </ul>
          </div>

          <div>
            <div className="text-sm text-white/45">Company</div>
            <ul className="mt-4 grid gap-3">
              <li><SupportButton view="home" className={linkCls}>Contact support</SupportButton></li>
              <li><Link href="/risk-disclaimer" className={linkCls}>Risk disclaimer</Link></li>
              <li><Link href="/privacy" className={linkCls}>Privacy</Link></li>
              <li><Link href="/terms" className={linkCls}>Terms of service</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-dashed border-white/20 pt-6 text-sm text-white/55 md:flex-row md:items-start md:justify-between">
          <p className="max-w-[70ch] leading-relaxed">
            Educational content only, not financial advice. Trading crypto, gold and other leveraged products carries a high risk of loss and is not suitable for everyone.
            Past performance does not guarantee future results. Partner brokers and prop firms are independent companies.
          </p>
          <div className="flex shrink-0 items-center gap-5">
            <span>© {new Date().getFullYear()} The Trader Circle</span>
            <a href="#top" className="inline-flex items-center gap-1 text-white/75 transition-colors hover:text-accent">
              Back to top <ArrowUp className="size-3.5" aria-hidden />
            </a>
          </div>
        </div>
      </div>

      <div aria-hidden className="gutter relative mx-auto mt-10 max-w-[90rem] select-none overflow-hidden">
        <div className="translate-y-[12%] whitespace-nowrap bg-gradient-to-b from-white/55 via-white/25 to-white/[0.05] bg-clip-text pt-2 text-center font-display text-[clamp(2.2rem,8.6vw,8rem)] font-extrabold leading-[1] tracking-[-0.05em] text-transparent">
          The Trader Circle
        </div>
      </div>
    </footer>
  );
}
