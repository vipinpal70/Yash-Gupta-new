import { ArrowDown, House, Route, Users, type LucideIcon } from "lucide-react";
import Image from "next/image";
import OneOnOneCard from "@/components/mentorship/OneOnOneCard";
import ProgramCta from "@/components/mentorship/ProgramCta";
import SupportButton from "@/components/support/SupportButton";
import { btnClass, ButtonLink } from "@/components/ui";
import { mentorship, type Program } from "@/lib/programs";

export const metadata = {
  title: "Mentorship",
  description: "Learn Yash Gupta’s multi-timeframe system for Bitcoin and Gold: Marathon, Circle, Villa and 1-on-1 mentorship.",
};

function ProgramCard({ program, icon: Icon }: { program: Program; icon: LucideIcon }) {
  return (
    <article className="mentor-card flex h-full flex-col rounded-[22px] p-6 sm:p-8">
      <div className="flex items-start justify-between gap-3">
        <span className="m-icon grid size-11 shrink-0 place-items-center rounded-xl">
          <Icon className="size-5" strokeWidth={1.7} aria-hidden />
        </span>
        <span className="m-pill rounded-full px-2.5 py-1 text-xs font-semibold">{program.tag}</span>
      </div>
      <h3 className="m-title mt-8 font-display text-3xl font-bold leading-none tracking-[-0.035em]">{program.title}</h3>
      <p className="m-body mt-4 max-w-[46ch] leading-relaxed">{program.description}</p>
      <div className="mt-auto pt-8">
        <ProgramCta label={program.cta} href={program.href} />
      </div>
    </article>
  );
}

/** The highlighted program: navy, with the blue corner glow the site uses for its featured products. */
function FeaturedProgram({ program, icon: Icon }: { program: Program; icon: LucideIcon }) {
  return (
    <article className="relative flex h-full flex-col overflow-hidden rounded-[22px] bg-navy p-6 text-white shadow-[0_40px_90px_-45px_rgba(37,99,235,0.85)] sm:p-8 lg:p-10">
      <span aria-hidden className="dot-texture-light pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom_left,black,transparent_60%)]" />
      <span aria-hidden className="pointer-events-none absolute -right-32 -top-40 size-[34rem] rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.6),transparent)]" />
      <div className="relative flex items-start justify-between gap-3">
        <span className="btn-grad grid size-11 shrink-0 place-items-center rounded-xl">
          <Icon className="size-5" strokeWidth={1.7} aria-hidden />
        </span>
        <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold ring-1 ring-white/15">{program.tag}</span>
      </div>
      <div className="relative mt-auto pt-14">
        <h3 className="font-display text-[clamp(3rem,6vw,5rem)] font-bold leading-none tracking-[-0.045em]">{program.title}</h3>
        <p className="mt-4 max-w-[48ch] text-lg leading-relaxed text-white/70">{program.description}</p>
        <ProgramCta label={program.cta} href={program.href} className="mt-8" />
      </div>
    </article>
  );
}

export default function MentorshipPage() {
  const { title, description, marathon, circle, villa, oneOnOne } = mentorship;
  return (
    <div className="relative overflow-clip">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[34rem] bg-[radial-gradient(60%_80%_at_85%_0%,rgba(37,99,235,0.08),transparent)]" />

      {/* ---------- hero ---------- */}
      <section className="gutter relative mx-auto grid max-w-[90rem] items-center gap-10 pt-24 sm:pt-32 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
        <div>
          <h1 className="max-w-[12ch] font-display text-[clamp(2.6rem,6vw,5rem)] font-bold leading-[1] tracking-[-0.045em] text-ink">
            {title.text} <span className="text-gradient-blue">{title.highlight}</span>
          </h1>
          <p className="mt-6 max-w-[50ch] text-lg leading-relaxed text-body">{description}</p>
          <div className="mt-8">
            <ButtonLink href="#formats" size="lg">
              See the formats <ArrowDown className="size-4" aria-hidden />
            </ButtonLink>
          </div>
        </div>
        <div className="relative h-[22rem] overflow-hidden rounded-[2rem] bg-navy sm:h-[28rem] lg:h-[min(34rem,calc(100svh-11rem))]">
          <span aria-hidden className="dot-texture-light absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
          <span aria-hidden className="absolute inset-x-0 -bottom-1/4 mx-auto aspect-square h-full rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.85),transparent)]" />
          <Image src="/images/yg-hero.webp" alt="Yash Gupta, crypto and gold trader" fill priority sizes="(min-width: 1024px) 40rem, 100vw" className="object-contain object-bottom pt-6" />
        </div>
      </section>

      {/* ---------- the four formats ---------- */}
      <section id="formats" className="gutter relative mx-auto max-w-[90rem] scroll-mt-24 pt-20 sm:pt-28">
        <h2 className="font-display text-4xl font-bold tracking-[-0.03em] sm:text-5xl">Four ways to learn with me.</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-6"><ProgramCard program={marathon} icon={Route} /></div>
          <div className="lg:col-span-6"><ProgramCard program={circle} icon={Users} /></div>
          <div className="md:col-span-2 lg:col-span-7"><FeaturedProgram program={villa} icon={House} /></div>
          <div className="md:col-span-2 lg:col-span-5"><OneOnOneCard program={oneOnOne} /></div>
        </div>
      </section>

      {/* ---------- before you join ---------- */}
      <section className="gutter relative mx-auto max-w-[90rem] py-20 sm:py-28">
        <div className="flex flex-col items-start justify-between gap-8 border-t border-line pt-12 md:flex-row md:items-center">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-[-0.03em]">Not sure which one fits?</h2>
            <p className="mt-3 max-w-[60ch] leading-relaxed text-body">
              Tell the team where you are with your trading and they’ll help you choose. They confirm dates, format, location, seats and fees with you before you join.
            </p>
          </div>
          <SupportButton subject="Mentorship" className={`${btnClass("outline", "lg")} shrink-0`}>
            Ask the team
          </SupportButton>
        </div>
      </section>
    </div>
  );
}
