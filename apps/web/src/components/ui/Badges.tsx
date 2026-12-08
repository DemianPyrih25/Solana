import type { Source } from "@/lib/api/client";
import { Info } from "./icons";

/** Says out loud that a screen is showing mock data (NEXT_PUBLIC_USE_MOCKS). */
export function MockBadge({ source, className = "" }: { source: Source | undefined; className?: string }) {
  if (source !== "mock") return null;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-dashed border-line-2 px-2.5 py-1 font-mono text-[11px] text-ink-2 ${className}`}
      title="Mock data (NEXT_PUBLIC_USE_MOCKS). Not live Phoenix data or real bets."
    >
      <Info size={12} /> Mock data
    </span>
  );
}

export function LiveDot({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`live-dot inline-block size-1.5 rounded-full bg-up ${className}`} />;
}
