"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import s from "./landing.module.css";
import { useGlide } from "./motion";

/** SOL candle state for the home charts: "loading" until the first answer, "failed" while retrying. */
export type ChartStatus = "ready" | "loading" | "failed";

/** Price range drawn by a chart: `hi` at the top edge, `lo` at the bottom. */
export interface Scale {
  readonly lo: number;
  readonly hi: number;
}

/**
 * The mockup pins the two levels at fixed heights of each chart (design.pen script inputs lo/hi:
 * hero $70 at 23 % and $58 at 69 % of the 470 px chart …) so the grain field's level lines sit
 * exactly behind them. This returns the price range that puts `upper` at `pinTop` and `lower` at
 * `pinBottom` (fractions of the height from the top); if real prices leave that range it widens
 * just enough to keep the whole line in view (callers then move the shader lines to match).
 */
export function pinnedScale(values: readonly number[], upper: number, lower: number, pinTop: number, pinBottom: number): Scale {
  const span = upper - lower;
  const unit = span / (pinBottom - pinTop);
  let hi = upper + pinTop * unit;
  let lo = lower - (1 - pinBottom) * unit;
  const finite = values.filter(Number.isFinite);
  if (finite.length) {
    const max = Math.max(...finite);
    const min = Math.min(...finite);
    const pad = (hi - lo) * 0.04;
    if (max > hi - pad) hi = max + pad;
    if (min < lo + pad) lo = min - pad;
  }
  return { lo, hi };
}

/** Fraction of the height (from the top) where `price` sits on `scale`. */
export function yFrac(price: number, { lo, hi }: Scale): number {
  return (hi - price) / (hi - lo);
}

export interface LevelChartProps {
  /** Closes, oldest first. The last point follows `mark` when given. */
  readonly values: readonly number[];
  readonly mark?: number | undefined;
  readonly scale: Scale | null;
  /** Where "now" sits, as a fraction of the width (the line ends there). */
  readonly nowAt: number;
  readonly area?: boolean;
  readonly lineWidth?: number;
  readonly dot?: boolean;
  /** Draw the line in (900 ms, left → right) once data is there and `play` is true. */
  readonly drawIn?: boolean;
  /** Earliest start of the draw-in after mount (01b: the chart draws at 600–1500 ms). */
  readonly drawDelay?: number;
  /** The now-dot's 28 px halo pulses (hero, 01b); elsewhere it is the mockup's still halo. */
  readonly pulse?: boolean;
  readonly play?: boolean;
  /** Called with the now-dot's position in px whenever it moves. */
  readonly onNow?: (x: number, y: number) => void;
  readonly className?: string;
  readonly label?: string;
}

/**
 * The mockup's "Live SOL Chart (Phoenix)" (scripts/phoenix-chart.js) as a crisp SVG: an ink line
 * (1.75 px, round joins), an ink area fading 7 % → 0 down the chart, a dashed now-rule, and the
 * now-dot (10 px, 2 px canvas ring) with a 28 px halo (pulsing on the hero). The line's last point glides to each new
 * Phoenix mark (120 ms).
 */
export function LevelChart({
  values,
  mark,
  scale,
  nowAt,
  area = true,
  lineWidth = 1.75,
  dot = true,
  drawIn = false,
  drawDelay = 600,
  pulse = false,
  play = true,
  onNow,
  className = "",
  label,
}: LevelChartProps) {
  const id = useId().replace(/:/g, "");
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const reduced = usePrefersReducedMotion();
  const live = useGlide(mark ?? Number.NaN, { duration: 120 });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize((p) => (p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // With no history yet (or a failed candle fetch) a single value still places the live now-dot.
  const ready = values.length > 0 && scale !== null && size.w > 0;
  const line = values.length > 1;
  const [due, setDue] = useState(!drawIn || drawDelay <= 0);
  useEffect(() => {
    if (due) return;
    const t = window.setTimeout(() => setDue(true), drawDelay);
    return () => window.clearTimeout(t);
  }, [due, drawDelay]);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!ready || !line || !play || !due || drawn) return;
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setDrawn(true)));
    return () => cancelAnimationFrame(raf);
  }, [ready, line, play, due, drawn]);
  const animate = drawIn && !reduced;
  const flag = animate && line ? (drawn ? "true" : "false") : "true";

  const W = size.w;
  const H = size.h;
  const xNow = W * nowAt;
  const pts = ready
    ? values.map((v, i) => {
        const p = i === values.length - 1 && Number.isFinite(live) ? live : v;
        return [values.length > 1 ? (i / (values.length - 1)) * xNow : xNow, yFrac(p, scale) * H] as const;
      })
    : [];
  const d = pts.length > 1 ? `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L")}` : "";
  const last = pts[pts.length - 1];

  const nowRef = useRef(onNow);
  useEffect(() => {
    nowRef.current = onNow;
  });
  const lx = last?.[0];
  const ly = last?.[1];
  useEffect(() => {
    if (lx !== undefined && ly !== undefined) nowRef.current?.(lx, ly);
  }, [lx, ly]);

  return (
    <div ref={box} className={className.split(" ").includes("absolute") ? className : `relative ${className}`}>
      {ready ? (
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="absolute inset-0 overflow-visible"
          role={label ? "img" : undefined}
          aria-label={label}
          aria-hidden={label ? undefined : true}
        >
          {area && d ? (
            <>
              <defs>
                <linearGradient id={`a${id}`} x1="0" x2="0" y1="0" y2={H} gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="var(--c-ink)" stopOpacity="0.0706" />
                  <stop offset="1" stopColor="var(--c-ink)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={`${d} L${xNow.toFixed(1)} ${H} L0 ${H} Z`} fill={`url(#a${id})`} className={animate ? s.areaDraw : undefined} data-drawn={flag} />
            </>
          ) : null}
          {dot ? <line x1={xNow + 0.5} x2={xNow + 0.5} y1={0} y2={H} stroke="var(--c-ink)" strokeOpacity="0.18" strokeWidth="1" strokeDasharray="2 5" /> : null}
          {d ? (
          <path
            d={d}
            fill="none"
            stroke="var(--c-ink)"
            strokeWidth={lineWidth}
            strokeLinejoin="round"
            strokeLinecap="round"
            pathLength={animate ? 1 : undefined}
            className={animate ? s.draw : undefined}
            data-drawn={flag}
          />
          ) : null}
          {dot && last ? (
            <g className={animate ? s.dotPop : undefined} data-drawn={flag}>
              <circle cx={last[0]} cy={last[1]} r="14" fill="var(--c-ink)" fillOpacity="0.08" />
              {pulse && !reduced ? <circle cx={last[0]} cy={last[1]} r="14" fill="var(--c-ink)" fillOpacity="0.08" className={s.halo} /> : null}
              <circle cx={last[0]} cy={last[1]} r="5" fill="var(--c-ink)" stroke="var(--c-canvas)" strokeWidth="2" />
            </g>
          ) : null}
        </svg>
      ) : null}
    </div>
  );
}
