import { ArrowUpRight } from "lucide-react";
import SupportButton from "../support/SupportButton";

/** A section: paragraphs, then an optional bullet list, then optional closing paragraphs. */
export type LegalSection = { h: string; p?: string[]; list?: string[]; after?: string[] };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** Long-form legal text: centred header, a contents list, numbered sections and a contact line at the end. */
export default function LegalPage({ title, intro, updated, sections }: { eyebrow?: string; title: string; intro: string; updated: string; sections: LegalSection[] }) {
  return (
    <>
      <header className="relative overflow-clip">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[26rem] bg-[radial-gradient(50%_70%_at_50%_0%,rgba(37,99,235,0.09),transparent)]" />
        <div className="gutter relative mx-auto max-w-3xl pb-12 pt-32 text-center sm:pb-14 sm:pt-40">
          <h1 className="font-display text-[clamp(2.4rem,6vw,4rem)] font-bold leading-[1] tracking-[-0.04em] text-ink">{title}</h1>
          <p className="mx-auto mt-5 max-w-[54ch] text-[15px] leading-relaxed text-body sm:text-lg">{intro}</p>
          <p className="mt-6 inline-flex rounded-full border border-line bg-white px-3.5 py-1.5 text-[13px] text-muted">Last updated {updated}</p>
        </div>
      </header>

      <article className="gutter mx-auto max-w-3xl pb-24">
        <nav aria-label="Contents" className="rounded-[1.5rem] border border-line bg-soft/60 px-5 py-5 sm:px-7 sm:py-6">
          <div className="text-sm font-semibold text-ink">Contents</div>
          <ol className="mt-3 gap-x-8 text-[14px] sm:columns-2">
            {sections.map((s, i) => (
              <li key={s.h} className="mb-1.5 flex break-inside-avoid gap-2.5">
                <span className="w-5 shrink-0 text-right font-mono text-xs leading-6 text-muted">{i + 1}</span>
                <a href={`#${slug(s.h)}`} className="leading-6 text-body transition-colors hover:text-accent-ink">
                  {s.h}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {sections.map((s, i) => (
          <section key={s.h} id={slug(s.h)} className="scroll-mt-28 border-b border-line py-9 last:border-0 sm:py-10">
            <h2 className="flex items-baseline gap-3 font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
              <span className="font-mono text-sm font-semibold text-accent">{String(i + 1).padStart(2, "0")}</span>
              {s.h}
            </h2>
            {s.p?.map((p, j) => (
              <p key={j} className="mt-3 text-[15px] leading-relaxed text-body sm:text-base">
                {p}
              </p>
            ))}
            {s.list && (
              <ul className="mt-3 grid gap-2">
                {s.list.map((l) => (
                  <li key={l} className="flex gap-3 text-[15px] leading-relaxed text-body sm:text-base">
                    <span aria-hidden className="mt-[0.7em] size-1.5 shrink-0 rounded-full bg-accent" />
                    <span>{l}</span>
                  </li>
                ))}
              </ul>
            )}
            {s.after?.map((p, j) => (
              <p key={j} className="mt-3 text-[15px] leading-relaxed text-body sm:text-base">
                {p}
              </p>
            ))}
          </section>
        ))}

        <div className="mt-4 flex flex-col gap-4 rounded-[1.5rem] bg-[#0b1220] px-6 py-6 text-white sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div>
            <div className="font-display text-lg font-bold tracking-tight">Questions about this page?</div>
            <p className="mt-1 text-sm text-white/60">Raise a support ticket. The team replies personally, usually within a day.</p>
          </div>
          <SupportButton subject="Something else" className="btn-grad inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold">
            Contact support <ArrowUpRight className="size-4" aria-hidden />
          </SupportButton>
        </div>
      </article>
    </>
  );
}
