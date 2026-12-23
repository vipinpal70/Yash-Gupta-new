"use client";

import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "framer-motion";
import { BadgeCheck, ChevronRight, Clapperboard, GraduationCap, Handshake, LineChart, LogIn, Menu, PiggyBank, Users, X, type LucideIcon } from "lucide-react";
import { isExternalUrl, MENTORSHIP_URL, VERIFIED_RESULTS_URL } from "@/lib/links";
import Link from "next/link";
import SectionLink from "./SectionLink";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "../ui";
import Brand from "./Brand";

export type NavLinkItem = { href: string; label: string; sub: string };

/** Icons for the phone menu, by link (the links come from the server layout, the icons stay on the client). */
const ICONS: Record<string, LucideIcon> = {
  [MENTORSHIP_URL]: GraduationCap,
  "/community": Users,
  "/#indicators": LineChart,
  "/exclusive": Clapperboard,
  [VERIFIED_RESULTS_URL]: BadgeCheck,
  "/cashback": PiggyBank,
  "/partners": Handshake,
};

/** Props that open an off-site link in a new tab (without giving that page a handle on ours). */
const newTab = (href: string) => (isExternalUrl(href) ? { target: "_blank", rel: "noopener noreferrer" } : {});
/** Tells screen readers that the link opens a new tab. */
const NewTabHint = ({ href }: { href: string }) => (isExternalUrl(href) ? <span className="sr-only"> (opens in a new tab)</span> : null);
/** The signed-in member (the one website login), or null. */
export type HeaderAccount = { name: string; initial: string } | null;

export default function Header({ links, announcement, account = null }: { links: NavLinkItem[]; announcement?: string; account?: HeaderAccount }) {
  const path = usePathname();
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useMotionValueEvent(scrollY, "change", (v) => setScrolled(v > 16));
  const isActive = (href: string) => (href === "/" ? path === "/" : !href.includes("#") && path.startsWith(href));

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50">
      {announcement && (
        <div className="pointer-events-auto bg-ink px-4 py-2 text-center text-xs font-medium text-white sm:text-sm">
          <span className="text-accent">●</span> {announcement}
        </div>
      )}
      <div className="gutter pt-3">
        <nav
          aria-label="Main"
          className={cn(
            "pointer-events-auto mx-auto flex max-w-[90rem] items-center gap-2 rounded-full border bg-white/85 py-1.5 pl-2 pr-1.5 backdrop-blur-xl transition-[box-shadow,border-color] duration-300",
            scrolled ? "border-line shadow-[0_14px_40px_-18px_rgba(11,18,32,0.4)]" : "border-transparent",
          )}
        >
          <Link href="/" className="shrink-0 py-0.5" onClick={() => setOpen(false)} aria-label="The Trader Circle home">
            <Brand />
          </Link>
          <div className="mx-auto hidden items-center gap-0.5 lg:flex">
            {links.map((l) => {
              const active = isActive(l.href);
              return (
                <SectionLink key={l.href} href={l.href} {...newTab(l.href)} className="relative whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium xl:px-4">
                  {active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-soft" transition={{ type: "spring", stiffness: 400, damping: 34 }} />}
                  <span className={cn("relative transition-colors", active ? "text-ink" : "text-muted hover:text-ink")}>{l.label}</span>
                  <NewTabHint href={l.href} />
                </SectionLink>
              );
            })}
          </div>
          <button
            type="button"
            aria-expanded={open}
            aria-label="Menu"
            onClick={() => setOpen((o) => !o)}
            className="ml-auto grid size-10 place-items-center rounded-full hover:bg-soft lg:hidden"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          {account ? (
            <Link
              href="/account"
              aria-label={`My account (${account.name})`}
              className="btn-grad-outline hidden shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-sm font-semibold text-ink sm:inline-flex"
            >
              <span className="grid size-7 place-items-center rounded-full bg-ink text-xs font-bold text-white">{account.initial}</span>
              My account
            </Link>
          ) : (
            <Link href="/login" className="btn-grad hidden shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold sm:inline-flex">
              <LogIn className="size-3.5" aria-hidden /> Log in
            </Link>
          )}
        </nav>
        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="pointer-events-auto mx-auto mt-2 grid max-w-[90rem] gap-1 rounded-3xl border border-line bg-white p-2 shadow-xl lg:hidden"
            >
              {links.map((l) => {
                const Icon = ICONS[l.href];
                return (
                  <SectionLink key={l.href} href={l.href} {...newTab(l.href)} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 font-semibold hover:bg-soft">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">{Icon && <Icon className="size-4" aria-hidden />}</span>
                    <span className="min-w-0 flex-1">{l.label}<NewTabHint href={l.href} /></span>
                    <ChevronRight className="size-4 text-muted" />
                  </SectionLink>
                );
              })}
              {account ? (
                <Link href="/account" onClick={() => setOpen(false)} className="btn-grad-outline mt-1 flex items-center gap-3 rounded-2xl px-3 py-2.5 font-semibold text-ink">
                  <span className="grid size-8 place-items-center rounded-full bg-ink text-sm font-bold text-white">{account.initial}</span>
                  <span className="min-w-0 flex-1">My account</span>
                  <ChevronRight className="size-4 text-muted" />
                </Link>
              ) : (
                <Link href="/login" onClick={() => setOpen(false)} className="btn-grad mt-1 flex items-center justify-center gap-2 rounded-2xl px-4 py-3 font-semibold">
                  <LogIn className="size-4" aria-hidden /> Log in
                </Link>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
