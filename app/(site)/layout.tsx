import Footer from "@/components/site/Footer";
import Header, { type HeaderAccount, type NavLinkItem } from "@/components/site/Header";
import SupportWidget from "@/components/support/SupportWidget";
import { MENTORSHIP_URL, VERIFIED_RESULTS_URL } from "@/lib/links";
import { getMember } from "@/lib/member/session";
import { personLabel } from "@/lib/people";
import { getSiteSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** The signed-in member for the header ("My account" + initial); never breaks the page if the DB hiccups. */
async function headerAccount(): Promise<HeaderAccount> {
  try {
    const m = await getMember();
    if (!m) return null;
    const p = m.person;
    const name = personLabel(p);
    const initial = (p.full_name || p.telegram_first_name || p.telegram_username || p.email || "M").trim().charAt(0).toUpperCase() || "M";
    return { name, initial };
  } catch {
    return null;
  }
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const site = await getSiteSettings();
  const account = await headerAccount();
  const links: NavLinkItem[] = [
    { href: MENTORSHIP_URL, label: "Mentorship", sub: "Marathon, Circle, Villa and 1-on-1" },
    { href: "/community", label: "Community", sub: "5X Traders on Discord and Telegram" },
    { href: "/#indicators", label: "Indicators", sub: "BTC and Gold MTF tools" },
    ...(site.videosEnabled ? [{ href: "/exclusive", label: "Exclusive videos", sub: "The mentorship series on Telegram" }] : []),
    { href: VERIFIED_RESULTS_URL, label: "Verified results", sub: "Verified record of each trade" },
    { href: "/cashback", label: "Cashback", sub: "Elefin commission, credited back to you" },
    { href: "/partners", label: "Partners", sub: "Brokers, prop firms and cashback" },
  ];
  return (
    <>
      <div id="top" />
      <Header links={links} announcement={site.announcement || undefined} account={account} />
      <main className="min-h-[70vh] overflow-x-clip">{children}</main>
      <Footer site={site} />
      <SupportWidget />
    </>
  );
}
