"use client";

import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import s from "./onboarding.module.css";

/** Size of an element, kept current with a ResizeObserver (0 × 0 until mounted). */
export function useBox(ref: RefObject<HTMLElement | null>): {
  w: number;
  h: number;
} {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox((b) =>
        Math.abs(b.w - r.width) < 0.5 && Math.abs(b.h - r.height) < 0.5
          ? b
          : { w: r.width, h: r.height },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/** Price range for a chart: the data and every level in view, plus `pad` of the span each side. */
export function priceRange(
  values: readonly number[],
  keep: readonly number[],
  pad = 0.08,
): { lo: number; hi: number } {
  const all = [...values, ...keep].filter(Number.isFinite);
  if (all.length === 0) return { lo: 0, hi: 1 };
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  const span = hi - lo || Math.abs(hi) * 0.1 || 1;
  lo -= span * pad;
  hi += span * pad;
  return { lo, hi };
}

/**
 * The mockup's chart script (scripts/phoenix-chart.js) as crisp SVG: a thin ink line of hourly
 * Phoenix mark closes from the left edge to `nowAt` of the width, a faint ink area under it, a
 * dotted "now" rule and the now dot with a soft pulsing halo. Prices map linearly from `hi` (top)
 * to `lo` (bottom) of the box. Draws in once; still under reduced motion. Decorative (aria-hidden):
 * the screen states the numbers in text.
 */
export function PriceLine({
  values,
  lo,
  hi,
  nowAt,
  width,
  height,
  lineWidth = 1.5,
  area = true,
  dot = true,
  ruleSpan,
  className = "",
  style,
}: {
  values: readonly number[];
  lo: number;
  hi: number;
  /** Where the last point sits, as a fraction of the width. */
  nowAt: number;
  width: number;
  height: number;
  lineWidth?: number;
  area?: boolean;
  dot?: boolean;
  /** Top and bottom (px in this box) of the dotted now rule; full height by default. */
  ruleSpan?: readonly [number, number];
  className?: string;
  style?: CSSProperties;
}) {
  const gid = useId().replace(/:/g, "");
  if (values.length < 2 || width <= 0 || height <= 0 || !(hi > lo)) {
    return (
      <svg
        aria-hidden="true"
        className={className}
        style={style}
        width={width || undefined}
        height={height || undefined}
      />
    );
  }
  const xNow = width * nowAt;
  const y = (p: number) => ((hi - p) / (hi - lo)) * height;
  const pts = values.map(
    (p, i) => [(i / (values.length - 1)) * xNow, y(p)] as const,
  );
  const d = `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L")}`;
  const last = pts[pts.length - 1] ?? [xNow, height / 2];
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      overflow="visible"
    >
      <defs>
        <linearGradient id={`a${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop
            offset="0"
            style={{ stopColor: "var(--c-ink)", stopOpacity: 0.07 }}
          />
          <stop
            offset="1"
            style={{ stopColor: "var(--c-ink)", stopOpacity: 0 }}
          />
        </linearGradient>
      </defs>
      {area ? (
        <path
          className={s.fadeIn}
          d={`${d} L${xNow.toFixed(1)} ${height} L0 ${height} Z`}
          fill={`url(#a${gid})`}
        />
      ) : null}
      <path
        className={s.draw}
        d={d}
        pathLength={1}
        fill="none"
        stroke="var(--c-ink)"
        strokeWidth={lineWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      {dot ? (
        <g className={s.fadeIn}>
          <line
            x1={xNow + 0.5}
            x2={xNow + 0.5}
            y1={ruleSpan ? ruleSpan[0] : 0}
            y2={ruleSpan ? ruleSpan[1] : height}
            stroke="var(--c-ink)"
            strokeOpacity={0.18}
            strokeWidth={1}
            strokeDasharray="2 5"
          />
          <circle
            className={s.halo}
            cx={last[0]}
            cy={last[1]}
            r={13}
            fill="var(--c-ink)"
            fillOpacity={0.14}
          />
          <circle
            cx={last[0]}
            cy={last[1]}
            r={4}
            fill="var(--c-ink)"
            stroke="var(--c-canvas)"
            strokeWidth={2}
          />
        </g>
      ) : null}
    </svg>
  );
}
