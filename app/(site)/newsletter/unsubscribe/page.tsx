import { CheckCircle2, MailX, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { btnClass } from "@/components/ui";
import { one } from "@/lib/db";
import { verifyUnsubscribe } from "@/lib/newsletter/unsubscribe.mjs";
import { getSiteSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Opening the link never unsubscribes on its own (mail scanners open links); the button below does. */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const site = await getSiteSettings();
  const name = site.name || "The Trader Circle";
  const e = str(q.e);
  const t = str(q.t);
  const email = e && t ? verifyUnsubscribe(e, t) : null;

  let state: "preview" | "done" | "already" | "confirm" | "invalid";
  if (str(q.preview)) state = "preview";
  else if (str(q.done) && email) state = "done";
  else if (!email) state = "invalid";
  else {
    const row = await one<{ email: string }>("SELECT email FROM newsletter_unsubscribes WHERE email = ?", [email]).catch(() => null);
    state = row ? "already" : "confirm";
  }

  const copy = {
    preview: { icon: MailX, title: "This was a preview copy", text: "Unsubscribe links in preview and test emails don’t do anything. Each member’s copy has a link of its own." },
    done: { icon: CheckCircle2, title: "You’re unsubscribed", text: `${email} won’t get newsletters from ${name} any more. Emails about your account, such as sign-in codes, still arrive.` },
    already: { icon: CheckCircle2, title: "Already unsubscribed", text: `${email} doesn’t get newsletters from ${name}.` },
    confirm: { icon: MailX, title: "Unsubscribe from the newsletters?", text: `${email} will stop getting the weekly trade results and the week-ahead emails from ${name}.` },
    invalid: { icon: TriangleAlert, title: "This link doesn’t work", text: "It may have been cut short when it was copied. Open the Unsubscribe link at the bottom of one of our newsletter emails again." },
  }[state];
  const Icon = copy.icon;

  return (
    <section className="gutter mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center pb-24 pt-32 text-center sm:pt-40">
      <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-ink">
        <Icon className="size-7" aria-hidden />
      </span>
      <h1 className="mt-6 font-display text-[clamp(1.9rem,5vw,2.6rem)] font-bold leading-tight tracking-[-0.03em] text-ink">{copy.title}</h1>
      <p className="mt-4 max-w-[46ch] text-[15px] leading-relaxed text-body sm:text-base">{copy.text}</p>
      {state === "confirm" && (
        <form method="post" action={`/api/newsletter/unsubscribe?e=${encodeURIComponent(e)}&t=${encodeURIComponent(t)}`} className="mt-8">
          <button type="submit" className={btnClass("primary", "lg")}>
            Unsubscribe
          </button>
        </form>
      )}
      {state !== "confirm" && (
        <Link href="/" className={`${btnClass("outline", "md")} mt-8`}>
          Go to the homepage
        </Link>
      )}
    </section>
  );
}
