"use client";

import { useResolvedTheme } from "@/lib/hooks/use-theme";
import { Art } from "../ui/Art";
import { Grain } from "../ui/Grain";

/**
 * The "nothing here yet" artwork of 14 Empty (Empty Art n2r0mM / k2YIgE) and the 08 settled empty
 * state (Empty Image b50DMp / tMX3L). Light: the sphere-on-a-line image. Dark: the mockup swaps it
 * for a level field (sage target 22 % from the top, clay floor 80 %) with a short now line and a
 * light dot in the middle, so the dark screen never shows a pale photo block.
 */
const DARK = { u_light: "#1F1F1D", u_shade: "#141413", u_target: 0.78, u_floor: 0.2, u_start: 0, u_now: 0.5, u_grain: 0.05, u_speed: 0.6, u_showLine: 0 };

export function EmptyArt({ variant, className = "", priority = false }: { variant: "hero" | "small"; className?: string; priority?: boolean }) {
  const theme = useResolvedTheme();
  if (theme !== "dark") return <Art name="empty" small={variant === "small"} className={className} priority={priority} />;
  // Geometry from the dark frames: hero 700 × 470 (line 126–574 at y 230, dot 28 at x 372); small 300 × 200 (line 54–246 at y 100, dot 18 at x 150).
  const g = variant === "hero" ? { left: 18, width: 64, top: 49.4, dot: 28, dotX: 53.1 } : { left: 18, width: 64, top: 50, dot: 18, dotX: 50 };
  return (
    <Grain fill="betDetail.levelField" darkUniforms={DARK} radius={0} className={`${className.includes("absolute") ? "" : "relative "}${className}`}>
      <span aria-hidden="true" className="absolute h-0.5 bg-ink-a3" style={{ left: `${g.left}%`, width: `${g.width}%`, top: `${g.top}%` }} />
      <span
        aria-hidden="true"
        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink"
        style={{ width: g.dot, height: g.dot, left: `${g.dotX}%`, top: `calc(${g.top}% + 1px)` }}
      />
    </Grain>
  );
}
