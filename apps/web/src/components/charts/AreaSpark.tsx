"use client";

import { useEffect, useId, useRef, useState } from "react";
import { level as fmtLevel, pctSigned } from "@/lib/format";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";

export interface AreaSparkProps {
  readonly values: readonly number[];
  /** Fixed height in px; width follows the container. */
  readonly height: number;
  /**
   * Target (upper, sage) and floor (lower, clay). With `ahead`, they are drawn from "now" to the
   * right only, so past prices crossing them don't read as "already hit".
   */
  readonly levels?: { readonly upper: number; readonly lower: number };
  /** Fraction of the width kept free right of "now" for the levels (0 = none). */
  readonly ahead?: number;
  /** Label each level at the right edge ("Target $69 · +12.9%"). Needs `ahead`. */
  readonly labels?: boolean;
  /** Which level is the target: "up" → upper. */
  readonly direction?: "up" | "down";
  /** Draw the line in on first paint. */
  readonly drawIn?: boolean;
  readonly className?: string;
  readonly label?: string;
}

/**
 * Clean SVG price line: 1.5 px ink stroke, soft ink-to-transparent area, a live dot at "now".
 * Rendered in real pixels (measured), so strokes, dots and labels never stretch. No texture.
 */
export function AreaSpark({ values, height, levels, ahead = 0, labels = false, direction = "up", drawIn = false, className = "", label }: AreaSparkProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const haloRef = useRef<SVGCircleElement>(null);
  const [width, setWidth] = useState(0);
  const reduce = usePrefersReducedMotion();
  const gid = useId().replace(/[:«»]/g, "");

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Draw-in once, when the first real path exists.
  const drawn = useRef(false);
  useEffect(() => {
    const p = pathRef.current;
    if (!drawIn || drawn.current || reduce || !p || width === 0) return;
    drawn.current = true;
    p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 1100, easing: "cubic-bezier(0.33, 1, 0.68, 1)" });
  }, [drawIn, reduce, width]);

  // Soft pulse around the now-dot.
  useEffect(() => {
    const h = haloRef.current;
    if (!h || reduce || width === 0) return;
    const a = h.animate([{ transform: "scale(1)", opacity: 0.35 }, { transform: "scale(2.6)", opacity: 0 }], { duration: 1800, iterations: Infinity, easing: "ease-out" });
    return () => a.cancel();
  }, [reduce, width]);

  const ok = values.length >= 2 && width > 0;
  let body = null;
  if (ok) {
    const padY = labels ? 22 : 6;
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (levels && ahead > 0) {
      lo = Math.min(lo, levels.lower);
      hi = Math.max(hi, levels.upper);
    }
    if (hi - lo < 1e-9) {
      hi += 1;
      lo -= 1;
    }
    const xEnd = width * (1 - ahead) - (ahead > 0 ? 0 : 4);
    const y = (p: number) => padY + ((hi - p) / (hi - lo)) * (height - padY * 2);
    const pts = values.map((p, i) => [(i / (values.length - 1)) * xEnd, y(p)] as const);
    const d = `M${pts.map(([x, yy]) => `${x.toFixed(1)} ${yy.toFixed(1)}`).join(" L")}`;
    const [nx, ny] = pts[pts.length - 1] ?? [0, 0];
    const now = values[values.length - 1] ?? 0;
    const lv = levels && ahead > 0 ? (["upper", "lower"] as const).map((k) => ({ k, p: levels[k], y: y(levels[k]) })) : [];
    const isTarget = (k: "upper" | "lower") => (direction === "up" ? k === "upper" : k === "lower");
    body = (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block overflow-visible" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <defs>
          <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--c-ink)" stopOpacity="0.12" />
            <stop offset="100%" stopColor="var(--c-ink)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {lv.map(({ k, y: ly }) => (
          <g key={k}>
            <line x1={nx} x2={width} y1={ly} y2={ly} stroke={k === "upper" ? "var(--c-up)" : "var(--c-down)"} strokeWidth="1.25" strokeDasharray="4 4" />
            <line x1={nx} x2={nx} y1={ny} y2={ly} stroke="var(--c-ink-a2)" strokeWidth="1" strokeDasharray="2 3" />
          </g>
        ))}
        <path d={`${d} L${xEnd.toFixed(1)} ${height} L0 ${height} Z`} fill={`url(#g${gid})`} />
        <path ref={pathRef} d={d} pathLength={1} strokeDasharray={drawIn ? 1 : undefined} fill="none" stroke="var(--c-ink)" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle ref={haloRef} cx={nx} cy={ny} r="3.5" fill="var(--c-ink)" style={{ transformBox: "fill-box", transformOrigin: "center" }} opacity="0" />
        <circle cx={nx} cy={ny} r="3.5" fill="var(--c-ink)" stroke="var(--c-card)" strokeWidth="1.5" />
        {labels
          ? lv.map(({ k, p, y: ly }) => (
              <text
                key={k}
                x={width - 2}
                y={k === "upper" ? ly - 7 : ly + 15}
                textAnchor="end"
                className="font-mono"
                fontSize="11"
                fill={k === "upper" ? "var(--c-up)" : "var(--c-down)"}
              >
                {isTarget(k) ? "Target" : direction === "up" ? "Floor" : "Ceiling"} {fmtLevel(p)} · {pctSigned(p / now - 1)}
              </text>
            ))
          : null}
      </svg>
    );
  }
  return (
    <div ref={wrapRef} className={`relative w-full ${className}`} style={{ height }}>
      {body}
    </div>
  );
}
