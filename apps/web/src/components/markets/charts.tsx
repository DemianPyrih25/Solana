"use client";

import { useId } from "react";
import s from "./markets.module.css";

/**
 * The mockup's chart scripts (scripts/phoenix-chart.js, phoenix-spark.js) as crisp SVG: a thin ink
 * line, an optional ink-to-transparent area, a dashed "now" rule and the dot with its halo. No
 * texture on the line (the grain lives in the field behind it). Colours are theme tokens.
 */

/** A payout that hasn't arrived yet: a quiet bar the width of the number, so nothing shifts. */
export function Pending({ width = 38 }: { width?: number }) {
  return (
    <>
      <span aria-hidden="true" className="inline-block h-[0.8em] animate-pulse rounded-[3px] bg-ink-a2 align-[-0.05em]" style={{ width }} />
      <span className="sr-only">loading</span>
    </>
  );
}

/** Phoenix chart (featured market): line over the left `nowAt` of the box, dot at now. */
export function LevelLine({
  values,
  lo,
  hi,
  nowAt,
  lineWidth = 1.5,
  area = false,
  dot = true,
  dotSize = "md",
  className = "",
  label,
}: {
  values: readonly number[];
  lo: number;
  hi: number;
  /** 0–1: where "now" sits across the box. */
  nowAt: number;
  lineWidth?: number;
  area?: boolean;
  dot?: boolean;
  /** "lg": the phone card's bigger now-dot (r 4.5 with a 16 px soft halo, M3). */
  dotSize?: "md" | "lg";
  className?: string;
  label: string;
}) {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, "");
  if (values.length < 2 || !(hi > lo)) return <div className={className} />;
  // Drawn in a 1000 × 1000 box stretched to the element; strokes don't scale.
  const W = 1000;
  const H = 1000;
  const xNow = W * nowAt;
  const y = (p: number) => ((hi - p) / (hi - lo)) * H;
  const pts = values.map((p, i) => [(i / (values.length - 1)) * xNow, y(p)] as const);
  const d = `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L")}`;
  const last = pts[pts.length - 1] ?? [xNow, H / 2];
  const lx = `${(last[0] / W) * 100}%`;
  const ly = `${(last[1] / H) * 100}%`;
  return (
    <div className={className.includes("absolute") ? className : `relative ${className}`} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        {area ? (
          <>
            <defs>
              <linearGradient id={`a${gid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--c-ink)" stopOpacity="0.07" />
                <stop offset="1" stopColor="var(--c-ink)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={`${d} L${xNow.toFixed(1)} ${H} L0 ${H} Z`} fill={`url(#a${gid})`} />
          </>
        ) : null}
        {dot ? <path d={`M${xNow} 0 L${xNow} ${H}`} stroke="var(--c-ink)" strokeOpacity="0.18" strokeWidth="1" strokeDasharray="2 5" vectorEffect="non-scaling-stroke" /> : null}
        <path d={d} fill="none" stroke="var(--c-ink)" strokeWidth={lineWidth} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {dot ? (
        <span aria-hidden="true" className="absolute" style={{ left: lx, top: ly }}>
          {dotSize === "lg" ? (
            <>
              <span className={`${s.halo} absolute -left-4 -top-4 h-8 w-8 rounded-full bg-ink-a2`} />
              <span className="absolute -left-1.5 -top-1.5 h-3 w-3 rounded-full border-[1.5px] border-canvas bg-ink" />
            </>
          ) : (
            <>
              <span className={`${s.halo} absolute -left-[14px] -top-[14px] h-7 w-7 rounded-full bg-ink-a1`} />
              <span className="absolute -left-[5px] -top-[5px] h-2.5 w-2.5 rounded-full border-2 border-canvas bg-ink" />
            </>
          )}
        </span>
      ) : null}
    </div>
  );
}

/** Where the last point of a {@link LevelLine} sits, as fractions of the box (for chips). */
export function lastPoint(values: readonly number[], lo: number, hi: number, nowAt: number): { x: number; y: number } {
  const p = values[values.length - 1] ?? (lo + hi) / 2;
  return { x: nowAt, y: (hi - p) / (hi - lo) };
}

/** Phoenix spark (market rows): 160 × 40, flat ink-a1 area, dashed target/floor, dot at now. */
export function RowSpark({
  values,
  upper,
  lower,
  width = 160,
  height = 40,
  className = "",
}: {
  values: readonly number[];
  upper: number;
  lower: number;
  width?: number;
  height?: number;
  className?: string;
}) {
  if (values.length < 2) return <div style={{ width, height }} className={className} />;
  const W = width;
  const H = height;
  let lo = Math.min(...values, lower);
  let hi = Math.max(...values, upper);
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;
  const y = (p: number) => ((hi - p) / (hi - lo)) * H;
  const xEnd = W - 5;
  const pts = values.map((p, i) => [(i / (values.length - 1)) * xEnd, y(p)] as const);
  const d = `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L")}`;
  const last = pts[pts.length - 1] ?? [xEnd, H / 2];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className={`shrink-0 overflow-visible ${className}`} aria-hidden="true">
      <path d={`M0 ${y(upper).toFixed(1)} L${W} ${y(upper).toFixed(1)}`} stroke="var(--c-up)" strokeWidth="1" strokeDasharray="3 3" />
      <path d={`M0 ${y(lower).toFixed(1)} L${W} ${y(lower).toFixed(1)}`} stroke="var(--c-down)" strokeWidth="1" strokeDasharray="3 3" />
      <path d={`${d} L${xEnd.toFixed(1)} ${H} L0 ${H} Z`} fill="var(--c-ink-a1)" />
      <path d={d} fill="none" stroke="var(--c-ink)" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="3" fill="var(--c-ink)" />
    </svg>
  );
}

/**
 * Range track (M3 cards, open-bet strip): floor part (clay) from the left to "now", target part
 * (sage) to the right, a 14 px ring at now. `progress` 0 = at the floor, 1 = at the target.
 */
export function RangeTrack({
  progress,
  tone = "paper",
  target = "upper",
  label,
}: {
  progress: number;
  tone?: "paper" | "night";
  /** Which end wins: "upper" (default) puts sage on the right; "lower" flips the colours. */
  target?: "upper" | "lower";
  label?: string;
}) {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0.5));
  const night = tone === "night";
  const sage = night ? "bg-up-night" : "bg-up";
  const clay = night ? "bg-down-night" : "bg-down";
  const [left, right] = target === "upper" ? [clay, sage] : [sage, clay];
  return (
    <div className="relative h-3.5 w-full" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className={`absolute left-0 top-1.5 h-0.5 ${left}`} style={{ width: `${p * 100}%` }} />
      <span className={`absolute right-0 top-1.5 h-0.5 ${right}`} style={{ width: `${(1 - p) * 100}%` }} />
      <span
        className={`absolute top-0 h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 transition-[left] duration-500 ${night ? "border-on-night bg-night" : "border-ink bg-card"}`}
        style={{ left: `${p * 100}%` }}
      />
    </div>
  );
}
