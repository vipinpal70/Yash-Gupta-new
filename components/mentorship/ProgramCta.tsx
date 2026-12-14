import { ArrowRight, ArrowUpRight } from "lucide-react";
import SupportButton from "../support/SupportButton";
import { btnClass, ButtonLink, cn } from "../ui";

/** A program's button: its own link when it has one, otherwise a "Mentorship" support ticket. */
export default function ProgramCta({ label, href, className }: { label: string; href?: string; className?: string }) {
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
