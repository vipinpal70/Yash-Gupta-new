import Nav from "@/components/spaceship/Nav";
import { requireAdminPage } from "@/lib/auth/admin";
import Link from "next/link";
import { scalar } from "@/lib/db";
import { indicatorAttention } from "@/lib/indicators";
import { supportAttention } from "@/lib/support/tickets";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "Spaceship", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function PanelLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  const a = await requireAdminPage();
  const incidents = await scalar("SELECT COUNT(*) FROM incidents WHERE status = 'open'");
  const payouts = await scalar("SELECT COUNT(*) FROM cashback_withdrawals WHERE status = 'pending'");
  const indicators = (await indicatorAttention().catch(() => ({ total: 0 }))).total;
  const support = await supportAttention().catch(() => 0);
  const email = await getSettings("email.");
  const devEmail = email["email.dev_mode"] === "1" ? (email["email.dev_email"] || "").trim() : "";
  // `spaceship-theme` switches the whole document to the dark, compact admin theme (app/globals.css).
  return (
    <div className="spaceship-theme min-h-screen bg-[#0a0a0a] text-[13px] text-ink lg:flex">
      <Nav username={a.username} role={a.role} counts={{ incidents, payouts, indicators, support }} />
      <main className="min-w-0 flex-1">
        {devEmail && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-[#f97316]/40 bg-[#f97316]/15 px-5 py-2 text-[12.5px] text-orange-200">
            <span>
              <b className="font-semibold text-orange-100">Dev email mode is on.</b> Every email, sign-in codes included, goes to {devEmail}.
            </span>
            <Link href="/spaceship/integrations/keys#dev-email" className="font-semibold text-orange-100 underline underline-offset-2 hover:text-white">
              Turn off
            </Link>
          </div>
        )}
        {children}
      </main>
      {modal}
    </div>
  );
}
