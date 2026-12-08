import type { ReactNode } from "react";
import { Rv } from "./motion";

/**
 * Home section header (How / Markets / Liquidity / Live / Share Header in design.pen): eyebrow
 * (Inter 14 ink-3, or Inter 13 for "Share any bet"), 18–20 px, then a serif title
 * (64/65, −2 px; fluid down to 40 on phones). On desktop the 420 px intro or an `aside` sits at
 * the bottom-right of the 1328 px row; everything stacks on phones. Pieces reveal 70 ms apart.
 */
export function SectionHeader({
  id,
  eyebrow,
  title,
  intro,
  aside,
  under,
  mono = false,
  className = "",
}: {
  id: string;
  eyebrow: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  aside?: ReactNode;
  /** Paragraph under the title, in the title column (Live Proof). */
  under?: ReactNode;
  mono?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-8 md:flex-row md:items-end md:justify-between md:gap-12 ${className}`}>
      <div className={`flex flex-col ${mono ? "gap-5" : "gap-[18px]"}`}>
        <Rv i={0} as="p" className={mono ? "text-[13px] leading-4 text-ink-3" : "text-[14px] leading-[17px] text-ink-3"}>
          {eyebrow}
        </Rv>
        <Rv i={1} as="h2" id={id} className="t-h1 text-ink">
          {title}
        </Rv>
        {under ? (
          <Rv i={2} as="p" className="max-w-[420px] text-[17px] leading-[26px] text-ink-2">
            {under}
          </Rv>
        ) : null}
      </div>
      {intro ? (
        <Rv i={2} as="p" className="max-w-[420px] text-[17px] leading-[26px] text-ink-2 md:w-[420px] md:shrink-0">
          {intro}
        </Rv>
      ) : null}
      {aside ? (
        <Rv i={2} className="md:shrink-0">
          {aside}
        </Rv>
      ) : null}
    </div>
  );
}

/** Second title line in italic 400 ink-2 ("liquidity.", "anyone can take."). */
export function Soft({ children }: { children: ReactNode }) {
  return <span className="block italic text-ink-2">{children}</span>;
}
