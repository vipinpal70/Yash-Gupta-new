"use client";

import {
  Activity, BadgeCheck, Bot, CircleHelp, Inbox, LifeBuoy, ChartPie, ChevronRight, Clapperboard, Cog, ExternalLink, Globe, Handshake, LayoutGrid, ListVideo, LogOut,
  KeyRound, LineChart, Mail, MailX, Menu, MessagesSquare, Percent, PiggyBank, Rocket, Send, ShieldAlert, Sparkles, TriangleAlert, UserCog, UserMinus, Users, Video, Wallet, X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ComponentType } from "react";
import { cn } from "../ui";

/* Spaceship sidebar, in the DWP Spaceship style: black, 13px items, uppercase section labels. */

type Item = { href: string; label: string; icon: ComponentType<{ className?: string }>; badge?: number; exact?: boolean };
type Group = { label: string; icon: ComponentType<{ className?: string }>; base: string; items: Item[] };
type Entry = Item | Group | { section: string };

export type NavCounts = { incidents: number; payouts?: number; indicators?: number; support?: number };

function entries(c: NavCounts, isSuper: boolean): Entry[] {
  return [
    { href: "/spaceship", label: "Dashboard", icon: ChartPie, exact: true },
    { href: "/spaceship/people", label: "People", icon: Users },
    { href: "/spaceship/incidents", label: "Incidents", icon: TriangleAlert, badge: c.incidents },
    { href: "/spaceship/activity", label: "Activity log", icon: Activity },
    { section: "Products" },
    {
      label: "5X Traders",
      icon: MessagesSquare,
      base: "/spaceship/vip",
      items: [
        { href: "/spaceship/vip", label: "Overview", icon: LayoutGrid, exact: true },
        { href: "/spaceship/vip/members", label: "Members", icon: BadgeCheck },
        { href: "/spaceship/vip/cleanup", label: "Inactivity cleanup", icon: UserMinus },
        { href: "/spaceship/vip/settings", label: "Settings", icon: Cog },
        { href: "/spaceship/vip/setup", label: "Setup & status", icon: ShieldAlert },
      ],
    },
    {
      label: "Exclusive videos",
      icon: Clapperboard,
      base: "/spaceship/videos",
      items: [
        { href: "/spaceship/videos", label: "Overview", icon: LayoutGrid, exact: true },
        { href: "/spaceship/videos/list", label: "Videos", icon: ListVideo },
        { href: "/spaceship/videos/members", label: "Members", icon: Video },
        { href: "/spaceship/videos/logs", label: "Deliveries & checks", icon: Send },
        { href: "/spaceship/videos/settings", label: "Settings", icon: Cog },
      ],
    },
    {
      label: "Cashback",
      icon: PiggyBank,
      base: "/spaceship/cashback",
      items: [
        { href: "/spaceship/cashback", label: "Overview", icon: LayoutGrid, exact: true },
        { href: "/spaceship/cashback/participants", label: "Participants", icon: Users },
        { href: "/spaceship/cashback/payouts", label: "Payouts", icon: Wallet, badge: c.payouts },
        { href: "/spaceship/cashback/rules", label: "Commission rules", icon: Percent },
        { href: "/spaceship/cashback/settings", label: "Settings", icon: Cog },
      ],
    },
    {
      label: "Newsletter",
      icon: Mail,
      base: "/spaceship/newsletter",
      items: [
        { href: "/spaceship/newsletter", label: "Editions", icon: LayoutGrid, exact: true },
        { href: "/spaceship/newsletter/failed", label: "Failed emails", icon: MailX },
        { href: "/spaceship/newsletter/settings", label: "Settings", icon: Cog },
      ],
    },
    { href: "/spaceship/indicators", label: "MTF indicators", icon: LineChart, badge: c.indicators },
    {
      label: "Support",
      icon: LifeBuoy,
      base: "/spaceship/support",
      items: [
        { href: "/spaceship/support", label: "Tickets", icon: Inbox, badge: c.support, exact: true },
        { href: "/spaceship/support/ai", label: "AI chats", icon: Sparkles },
        { href: "/spaceship/support/faqs", label: "FAQs", icon: CircleHelp },
        { href: "/spaceship/support/settings", label: "AI & settings", icon: Bot },
      ],
    },
    { section: "Website" },
    { href: "/spaceship/website/partners", label: "Partners", icon: Handshake },
    { href: "/spaceship/website/content", label: "Content", icon: Globe },
    { section: "Settings" },
    { href: "/spaceship/integrations/brokers", label: "Brokers", icon: Handshake },
    ...(isSuper ? [{ href: "/spaceship/integrations/keys", label: "API keys", icon: KeyRound }] : []),
    isSuper ? { href: "/spaceship/admins", label: "Admins", icon: UserCog } : { href: "/spaceship/account", label: "My account", icon: UserCog },
  ];
}

const isActive = (path: string, i: Item) => (i.exact ? path === i.href : path === i.href || path.startsWith(`${i.href}/`));
const itemCls = (active: boolean) =>
  cn("flex h-9 shrink-0 items-center gap-2.5 rounded-md text-[13px] transition-colors", active ? "bg-orange-500/20 font-medium text-white" : "text-zinc-300 hover:bg-zinc-800 hover:text-white");

function Badge({ n }: { n?: number }) {
  return n ? <span className="ml-auto rounded-full bg-amber-500/20 px-1.5 text-[10.5px] font-semibold leading-4 text-amber-400">{n}</span> : null;
}

function NavLink({ item, path, nested, onGo }: { item: Item; path: string; nested?: boolean; onGo: () => void }) {
  return (
    <Link href={item.href} onClick={onGo} className={cn(itemCls(isActive(path, item)), nested ? "pl-8 pr-2" : "px-2.5")}>
      {!nested && <item.icon className="size-4 shrink-0 opacity-80" />}
      <span className="truncate">{item.label}</span>
      <Badge n={item.badge} />
    </Link>
  );
}

export default function Nav({ username, role, counts }: { username: string; role: string; counts: NavCounts }) {
  const path = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const list = entries(counts, role === "super");
  const groups = list.filter((x): x is Group => "items" in x);
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(groups.map((g) => [g.base, path.startsWith(g.base)])));
  useEffect(() => {
    const g = groups.find((x) => path.startsWith(x.base));
    if (g) setOpen((o) => (o[g.base] ? o : { ...o, [g.base]: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  const close = () => setMobileOpen(false);

  return (
    <aside className="z-40 flex shrink-0 flex-col border-r border-zinc-800 bg-black text-zinc-300 lg:sticky lg:top-0 lg:h-screen lg:w-52">
      <div className="flex h-12 items-center gap-2 border-b border-zinc-800 px-4">
        <Link href="/spaceship" className="flex items-center gap-2" onClick={close}>
          <span className="grid size-7 place-items-center rounded-lg bg-[#f97316] text-white">
            <Rocket className="size-4" strokeWidth={2} aria-hidden />
          </span>
          <span className="text-[14px] font-semibold tracking-tight text-white">Spaceship</span>
        </Link>
        <button type="button" aria-label="Menu" aria-expanded={mobileOpen} onClick={() => setMobileOpen((o) => !o)} className="ml-auto grid size-8 place-items-center rounded-md hover:bg-zinc-800 lg:hidden">
          {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
      </div>

      <nav className={cn("no-scrollbar flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-3", !mobileOpen && "max-lg:hidden")}>
        {list.map((x, i) => {
          if ("section" in x) return <div key={`s${i}`} className="px-2.5 pb-0.5 pt-4 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">{x.section}</div>;
          if ("items" in x) {
            const isOpen = !!open[x.base];
            const onIt = path.startsWith(x.base);
            return (
              <div key={x.base}>
                <button
                  type="button"
                  onClick={() => setOpen((o) => ({ ...o, [x.base]: !o[x.base] }))}
                  aria-expanded={isOpen}
                  className={cn(itemCls(onIt && !isOpen), "w-full px-2.5")}
                >
                  <x.icon className="size-4 shrink-0 opacity-80" />
                  <span className="truncate">{x.label}</span>
                  <ChevronRight className={cn("ml-auto size-3.5 opacity-60 transition-transform", isOpen && "rotate-90")} />
                </button>
                {isOpen && (
                  <div className="mt-1 flex flex-col gap-1">
                    {x.items.map((it) => (
                      <NavLink key={it.href} item={it} path={path} nested onGo={close} />
                    ))}
                  </div>
                )}
              </div>
            );
          }
          return <NavLink key={x.href} item={x} path={path} onGo={close} />;
        })}
        <a href="/" target="_blank" rel="noopener noreferrer" className={cn(itemCls(false), "mt-1 px-2.5")}>
          <Globe className="size-4 shrink-0 opacity-80" />
          <span>View website</span>
          <ExternalLink className="ml-auto size-3 opacity-50" />
        </a>
      </nav>

      <div className={cn("flex items-center gap-2 border-t border-zinc-800 px-3 py-2.5", !mobileOpen && "max-lg:hidden")}>
        <Link href="/spaceship/account" onClick={close} title="My account" className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 text-[12px] font-semibold uppercase text-white">
          {username.slice(0, 1)}
        </Link>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[12.5px] font-medium text-white">{username}</div>
          <div className="text-[11px] text-zinc-500">{role === "super" ? "Super admin" : role === "readonly" ? "Read-only" : "Custom"}</div>
        </div>
        <button
          type="button"
          title="Log out"
          aria-label="Log out"
          onClick={async () => {
            if (!window.confirm("Log out of Spaceship?")) return;
            await fetch("/api/spaceship/logout", { method: "POST" });
            router.replace("/spaceship/login");
            router.refresh();
          }}
          className="grid size-7 place-items-center rounded-md opacity-70 transition hover:bg-red-500/15 hover:text-red-400 hover:opacity-100"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </aside>
  );
}
