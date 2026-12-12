import { cn } from "../ui";

/** "The Trader Circle" wordmark. */
export default function Brand({ dark = false, className }: { dark?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center px-1.5 font-display text-[1.2rem] font-bold leading-none tracking-[-0.03em]", dark ? "text-white" : "text-ink", className)}>
      The Trader&nbsp;<span className={dark ? "text-sky-400" : "text-accent"}>Circle</span>
    </span>
  );
}
