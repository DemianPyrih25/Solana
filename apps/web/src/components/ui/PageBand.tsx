import type { ReactNode } from "react";
import type { GrainFillName } from "@/lib/grain-fills";
import { Grain } from "./Grain";

/**
 * Title band for pages the mockup does not draw (FAQ, legal, /proof, 404, geo-restricted…), in the
 * mockup's language: the home "Closing" treatment — a live contour field with a radial canvas
 * shade (design.pen "Closing Shade": radial, canvas 95 % → 0) so the serif title stays legible —
 * plus a soft canvas halo right behind the text block, then content on the plain canvas. Keeps those
 * pages from being one flat colour without lines crossing the copy.
 */
export function PageBand({
  eyebrow,
  title,
  intro,
  children,
  fill = "home.closingField",
  className = "",
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  /** Extra content under the intro (buttons, chips). */
  children?: ReactNode;
  fill?: GrainFillName;
  className?: string;
}) {
  return (
    <section className={`relative isolate overflow-hidden border-b border-line ${className}`}>
      <Grain fill={fill} layer radius={0} />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-[1]"
        style={{ background: "radial-gradient(90% 80% at 50% 50%, color-mix(in srgb, var(--c-canvas) 95%, transparent), transparent)" }}
      />
      <div className="page py-16 md:py-24">
        {/* The calm area under the text: a soft canvas halo that follows the text block, so no contour
            line crosses the title or the intro at full contrast on any width (daily-use readability). */}
        <div className="relative isolate flex max-w-[880px] flex-col gap-[18px]">
          <div
            aria-hidden="true"
            // Phones: the copy runs edge to edge, so the halo reaches past the gutters (the band clips it) and is a little denser.
            className="pointer-events-none absolute -inset-x-12 -inset-y-10 -z-[1] rounded-[56px] blur-[20px] md:-inset-x-14 md:blur-[26px]"
            style={{ background: "color-mix(in srgb, var(--c-canvas) 93%, transparent)" }}
          />
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          {/* t-h1 at 34 → 52 px (not 40 → 64): Inter 500 sets 20–25 % wider than the Newsreader it replaced, so titles keep their line breaks. */}
          <h1 className="t-h1 text-[clamp(34px,calc(34px_+_18*(100vw_-_390px)/1050),52px)] text-ink">{title}</h1>
          {intro ? <p className="t-lead max-w-[560px]">{intro}</p> : null}
          {children}
        </div>
      </div>
    </section>
  );
}
