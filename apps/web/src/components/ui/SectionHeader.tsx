import type { ReactNode } from "react";

/**
 * Home-page section header (design.pen "How Header", "Markets Header", "Liquidity Header" …):
 * eyebrow (Inter 14 ink-3), 18 px, serif title (t-h1 64/1.02 by default); on desktop an intro
 * paragraph (17/1.55 ink-2, 420 px) sits bottom-right of the 1328 px row, or `aside` (e.g. a
 * "Browse 60+ markets" button). Stacks on phones.
 *
 * Put an italic "before"-style phrase in the title with <em className="before-word not-italic…">,
 * or use <Italic> below.
 */
export function SectionHeader({
  eyebrow,
  title,
  intro,
  aside,
  size = "h1",
  tone = "ink",
  id,
  className = "",
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  aside?: ReactNode;
  size?: "h1" | "h2" | "display-3";
  /** "night" inside a .band-night section. */
  tone?: "ink" | "night";
  id?: string;
  className?: string;
}) {
  const night = tone === "night";
  return (
    <div className={`flex flex-col gap-6 md:flex-row md:items-end md:justify-between md:gap-12 ${className}`}>
      <div className="flex max-w-[640px] flex-col gap-[18px]">
        {eyebrow ? <p className={`eyebrow ${night ? "text-on-night-2" : ""}`}>{eyebrow}</p> : null}
        <h2 id={id} className={`t-${size} ${night ? "text-on-night" : "text-ink"}`}>
          {title}
        </h2>
      </div>
      {intro ? <p className={`t-lead max-w-[420px] md:shrink-0 ${night ? "text-on-night-2" : ""}`}>{intro}</p> : null}
      {aside ? <div className="md:shrink-0">{aside}</div> : null}
    </div>
  );
}

/** The light italic second line of serif titles ("before", "just geometry.", "liquidity."). */
export function Italic({ children, tone = "ink-3" }: { children: ReactNode; tone?: "ink-3" | "night" }) {
  return <em className={`font-light italic ${tone === "night" ? "text-on-night-2" : "text-ink-3"}`}>{children}</em>;
}
