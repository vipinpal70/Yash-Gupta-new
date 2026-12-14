import { ArrowRight, LogIn, UserRound } from "lucide-react";
import Link from "next/link";
import HeroHeadline from "@/components/site/HeroHeadline";
import HeroPortrait from "@/components/site/HeroPortrait";
import { CashbackSection, OfferingsSection, RiskSection } from "@/components/site/HomeSections";
import { CommunitySection, IndicatorsSection, VideosSection } from "@/components/site/ProductSections";
import Reveal, { RevealGroup, RevealItem } from "@/components/site/Reveal";
import { ButtonLink } from "@/components/ui";
import { rows } from "@/lib/db";
import { getMember } from "@/lib/member/session";
import { getSetting, getSiteSettings } from "@/lib/settings";
import { getPartners } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [site, partners, member, videos, videoBot, elefinSignup] = await Promise.all([
    getSiteSettings(),
    getPartners(),
    getMember().catch(() => null),
    rows<{ title: string }>("SELECT title FROM videos WHERE is_active = 1 ORDER BY sort_order, id LIMIT 100").catch(() => []),
    getSetting("telegram.bot_username").catch(() => ""),
    getSetting("broker.elefin.signup_url").catch(() => ""),
  ]);
  const signedIn = !!member;

  return (
    <>
      {/* ---------- Hero ---------- */}
      <section className="relative overflow-hidden border-b border-[#d6e2f7] bg-[linear-gradient(180deg,#ffffff_0%,#f3f7ff_55%,#e4edfd_100%)]">
        <div aria-hidden className="dot-texture pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_70%_40%,black,transparent_65%)]" />
        <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 size-[44rem] rounded-full bg-[radial-gradient(closest-side,rgba(56,189,248,0.16),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute -left-48 bottom-0 size-[30rem] rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.08),transparent)]" />
        <div className="gutter relative mx-auto grid max-w-[90rem] items-center gap-10 pt-32 sm:pt-36 lg:min-h-[max(100svh,40rem)] lg:grid-cols-[1fr_1fr] lg:gap-12 lg:pt-24">
          <div className="lg:pb-16">
            <HeroHeadline
              text={site.tagline}
              highlight="The Trader Circle"
              className="max-w-[15ch] pb-1 font-display text-[clamp(2.6rem,4.8vw,4.3rem)] font-bold leading-[1.02] tracking-[-0.04em] text-ink"
            />
            <Reveal delay={0.6}>
              <p className="mt-6 max-w-[50ch] text-lg leading-relaxed text-body sm:text-xl">{site.heroText}</p>
            </Reveal>
            <Reveal delay={0.75} className="mt-8 flex flex-wrap gap-3">
              {signedIn ? (
                <ButtonLink href="/account" size="lg">
                  <UserRound className="size-4" aria-hidden /> Go to my account
                </ButtonLink>
              ) : (
                <ButtonLink href="/login" size="lg">
                  <LogIn className="size-4" aria-hidden /> Log in
                </ButtonLink>
              )}
            </Reveal>
            {!signedIn && (
              <p className="mt-4 text-sm text-muted">
                New here?{" "}
                <Link href="/partners" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">
                  Open an account with a partner broker
                </Link>
              </p>
            )}
          </div>
          <HeroPortrait />
        </div>
      </section>

      {/* ---------- What Yash offers ---------- */}
      <OfferingsSection signedIn={signedIn} />


      {/* ---------- Elefin cashback ---------- */}
      {/* <CashbackSection signedIn={signedIn} signupUrl={elefinSignup || null} > */}

      {/* ---------- 5X Traders community ---------- */}
      <CommunitySection signedIn={signedIn} botUsername={site.vipBot} />

      {/* ---------- Exclusive videos ---------- */}
      {site.videosEnabled && <VideosSection signedIn={signedIn} titles={videos.map((v) => v.title)} videoBot={videoBot} />}

      {/* ---------- MTF indicators ---------- */}
      <IndicatorsSection />

      {/* ---------- Partners ---------- */}
      <section>
        <div className="gutter mx-auto max-w-[90rem] py-24">
          <Reveal className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <h2 className="font-display text-4xl font-bold tracking-[-0.03em] sm:text-5xl">Brokers and prop firms Yash works with.</h2>
              <p className="mt-3 text-lg text-body">Open your account through an official link, then connect it to your account here to unlock the community, the videos and cashback on eligible trading.</p>
            </div>
            <ButtonLink href="/partners" variant="outline">
              Partner links &amp; codes <ArrowRight className="size-4" aria-hidden />
            </ButtonLink>
          </Reveal>
          <RevealGroup className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" stagger={0.07}>
            {partners.map((p) => (
              <RevealItem key={p.id} from="scale" className="h-full">
              <a
                href={`/go/${p.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="group grid h-full place-items-center gap-1 rounded-2xl border border-line bg-white px-4 py-6 text-center transition-[border-color,box-shadow] hover:border-accent/40 hover:shadow-[0_20px_40px_-30px_rgba(37,99,235,0.5)]"
              >
                {p.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.logo_url} alt={p.name} className="h-8 w-auto object-contain" />
                ) : (
                  <span className="font-display text-xl font-bold tracking-tight">{p.name}</span>
                )}
                <span className="text-xs text-muted">{p.kind === "prop" ? "Prop firm" : "Broker"}{p.code ? ` · code ${p.code}` : ""}</span>
              </a>
              </RevealItem>
            ))}
          </RevealGroup>
        </div>
      </section>

      {/* ---------- Trade responsibly ---------- */}
      <RiskSection />
    </>
  );
}
