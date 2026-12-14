import { ArrowRight, ArrowUpRight } from "lucide-react";
import SupportButton from "../support/SupportButton";
import { btnClass, ButtonLink, cn } from "../ui";

/** A program's button: disabled while it's coming soon, its own link when it has one, otherwise a "Mentorship" support ticket. */
export default function ProgramCta({ label, href, comingSoon, className }: { label: string; href?: string; comingSoon?: boolean; className?: string }) {
  if (comingSoon)
    return (
      <button type="button" disabled className={cn("m-pill inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold", className)}>
        {label}
      </button>
    );
  if (href)
    return (
      <ButtonLink href={href} external className={cn("h-11 px-5", className)}>
        {label} <ArrowUpRight className="size-4" aria-hidden />
      </ButtonLink>
    );
  return (
    <SupportButton subject="Mentorship" className={cn(btnClass(), "h-11 px-5", className)}>
      {label} <ArrowRight className="size-4" aria-hidden />
    </SupportButton>
  );
}
