import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { indicatorAttention } from "@/lib/indicators";

/** Red notice when people who lost 5X Traders access (inactivity cleanup, kick, ban, block) still have indicator access. */
export default async function IndicatorRemovalNotice() {
  const { removal } = await indicatorAttention().catch(() => ({ removal: 0 }));
  if (!removal) return null;
  return (
    <Link
      href="/spaceship/indicators?f=removal"
      className="flex items-center gap-2.5 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-[13px] text-red-200 hover:bg-red-500/15"
    >
      <TriangleAlert className="size-4 shrink-0 text-red-300" aria-hidden />
      <span>
        <b className="font-semibold text-red-100">5X Traders revoked: remove indicator access.</b> {removal} {removal === 1 ? "person still has" : "people still have"} MTF indicator access
        after losing 5X Traders. Review →
      </span>
    </Link>
  );
}
