import Link from "next/link";

/**
 * Logo (design.pen gfvn3 / z4b9R1): a 22 px ink disc holding two 10 × 1.5 px level lines 4 px
 * apart, then "Before" in Newsreader 27/500, −0.6 px, 9 px gap.
 *
 * tone "brand" (marketing pages, footer, onboarding, OG): sage + clay lines — #8DB89A / #E0937A on
 * the light page, #4E7A5D / #B5654A on the dark page (globals.css .logo-brand).
 * tone "app" (app top bars): canvas-coloured lines, the lower one at 60 %.
 */
export function LogoMark({ size = 22, tone = "brand" }: { size?: number; tone?: "brand" | "app" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true" focusable="false" className={`logo-${tone} shrink-0`}>
      <circle cx="11" cy="11" r="11" fill="var(--c-ink)" />
      <rect className="logo-l1" x="6" y="7.5" width="10" height="1.5" />
      <rect className="logo-l2" x="6" y="13" width="10" height="1.5" />
    </svg>
  );
}

export function Logo({ href = "/", tone = "brand", className = "" }: { href?: string | null; tone?: "brand" | "app"; className?: string }) {
  const inner = (
    <>
      <LogoMark tone={tone} />
      <span className="font-serif text-[27px] font-medium leading-none tracking-[-0.6px] text-ink">Before</span>
    </>
  );
  if (href === null) {
    return <span className={`inline-flex shrink-0 items-center gap-[9px] ${className}`}>{inner}</span>;
  }
  return (
    <Link href={href} className={`inline-flex shrink-0 items-center gap-[9px] rounded-md ${className}`} aria-label="Before, home">
      {inner}
    </Link>
  );
}
