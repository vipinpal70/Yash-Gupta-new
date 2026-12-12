import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import Link from "next/link";
import CopyCode from "@/components/site/CopyCode";
import { cn } from "@/components/ui";
import SupportButton from "@/components/support/SupportButton";
import { getPartners, type Partner } from "@/lib/site";

export const metadata = { title: "Partner brokers & prop firms", description: "Official partner links and codes for Elefin, XM, CoinSwitch and partner prop firms, plus cashback for the community." };
export const dynamic = "force-dynamic";

const panel = "overflow-hidden rounded-[1.5rem] border border-line bg-white";

const STEPS = [
  { t: "Open the partner link", d: "Use the Open account button here, so the account is registered under Yash." },
  { t: "Use the code at sign-up", d: "Enter the partner code if the form asks for one. Tap a code to copy it." },
  { t: "Connect it on the site", d: "Add the account in My account to unlock 5X Traders, the videos and cashback." },
];

function Logo({ p }: { p: Partner }) {
  if (p.logo_url)
    return (
      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-white p-1.5 sm:size-12">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.logo_url} alt="" className="max-h-full max-w-full object-contain" />
      </span>
    );
  return <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink font-display text-sm font-bold text-white sm:size-12">{p.name.slice(0, 2)}</span>;
}

function Row({ p }: { p: Partner }) {
  return (
    <li className="grid grid-cols-1 gap-3.5 px-4 py-4 sm:flex sm:items-center sm:gap-5 sm:px-6 sm:py-5">
      <div className="flex min-w-0 flex-1 items-center gap-3.5 sm:gap-4">
        <Logo p={p} />
        <div className="min-w-0">
          <div className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">{p.name}</div>
          {p.description && <p className="text-[13px] leading-snug text-muted sm:text-sm">{p.description}</p>}
        </div>
      </div>
      <div className="flex items-center gap-2.5 sm:shrink-0 sm:gap-3">
        {p.code ? <CopyCode code={p.code} className="sm:min-w-[8.5rem]" /> : <span className="inline-flex h-9 shrink-0 items-center px-1 text-[13px] text-muted sm:min-w-[8.5rem] sm:justify-center sm:px-0">No code needed</span>}
        <a
          href={`/go/${p.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-ink/85 sm:h-10 sm:px-5 sm:text-sm"
        >
          Open account <ArrowUpRight className="size-4" aria-hidden />
        </a>
      </div>
    </li>
  );
}

function Group({ title, text, items, footer }: { title: string; text: string; items: Partner[]; footer?: React.ReactNode }) {
  return (
    <section className={panel}>
      <div className="border-b border-line px-4 py-4 sm:px-6 sm:py-5">
        <h2 className="font-display text-lg font-bold tracking-tight text-ink sm:text-xl">{title}</h2>
        <p className="mt-0.5 text-[13px] text-muted sm:text-sm">{text}</p>
      </div>
      <ul className="divide-y divide-line">
        {items.map((p) => (
          <Row key={p.id} p={p} />
        ))}
      </ul>
      {footer}
    </section>
  );
}

export default async function PartnersPage() {
  const partners = await getPartners();
  const brokers = partners.filter((p) => p.kind === "broker");
  const props = partners.filter((p) => p.kind === "prop");

  return (
    <>
      <header className="relative overflow-clip">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[30rem] bg-[radial-gradient(50%_70%_at_85%_0%,rgba(37,99,235,0.10),transparent)]" />
        <div className="gutter relative mx-auto max-w-[72rem] pb-10 pt-28 sm:pb-14 sm:pt-36">
          <h1 className="max-w-[16ch] font-display text-[clamp(2.4rem,6vw,4.25rem)] font-bold leading-[0.98] tracking-[-0.04em] text-ink">Partner brokers &amp; prop firms</h1>
          <p className="mt-4 max-w-[56ch] text-[15px] leading-relaxed text-body sm:mt-5 sm:text-lg">
            Open your account through these official links. That’s how it counts for 5X Traders, the exclusive videos and cashback.
          </p>
          <ul className="mt-6 flex flex-wrap gap-2">
            {["Official partner links", "Tap a code to copy", "Cashback on Elefin"].map((c) => (
              <li key={c} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-[13px] font-medium text-ink">
                <Check className="size-3.5 text-gain" aria-hidden /> {c}
              </li>
            ))}
          </ul>
        </div>
      </header>

      <div className="bg-soft">
        <div className="gutter mx-auto grid max-w-[72rem] grid-cols-1 gap-5 py-10 sm:gap-6 sm:py-14 [&>*]:min-w-0">
          {brokers.length > 0 && <Group title="Brokers" text="Trading accounts that unlock the community, the videos and cashback." items={brokers} />}

          {props.length > 0 && (
            <Group
              title="Prop firms"
              text="Funded challenges. Use the code at checkout."
              items={props}
              footer={
                <div className="flex flex-col gap-3 border-t border-line bg-soft/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <p className="text-[13px] text-body sm:text-sm">Bought a challenge with a partner code? Raise a ticket for your cashback.</p>
                  <SupportButton subject="Cashback" className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-full border border-line bg-white px-4 text-[13px] font-semibold text-ink transition-colors hover:border-ink sm:self-auto">
                    Raise a ticket <ArrowUpRight className="size-3.5" aria-hidden />
                  </SupportButton>
                </div>
              }
            />
          )}

          <section className={cn(panel, "p-5 sm:p-7")}>
            <h2 className="font-display text-lg font-bold tracking-tight text-ink sm:text-xl">How to sign up</h2>
            <ol className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-3 sm:gap-6">
              {STEPS.map((s, i) => (
                <li key={s.t} className="flex gap-3.5 sm:block">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft font-mono text-xs font-bold text-accent-ink">{i + 1}</span>
                  <div className="sm:mt-3.5">
                    <div className="text-[15px] font-semibold text-ink">{s.t}</div>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-muted sm:text-sm">{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section id="cashback" className="relative scroll-mt-24 overflow-hidden rounded-[1.5rem] bg-[#0b1220] p-6 text-white sm:p-8">
            <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 size-80 rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.45),transparent_70%)]" />
            <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">Cashback on your Elefin trades</h2>
                <p className="mt-1.5 max-w-[52ch] text-sm leading-relaxed text-white/65">Part of the commission on every trade comes back to you. Credited daily, withdrawn in USDT.</p>
              </div>
              <Link href="/cashback" className="btn-grad inline-flex h-11 shrink-0 items-center justify-center gap-2 self-stretch rounded-full px-6 text-sm font-semibold sm:self-auto">
                See cashback <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
