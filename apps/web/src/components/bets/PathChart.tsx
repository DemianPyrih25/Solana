"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { PricePoint } from "@/lib/price-path";

/** A labelled point on the path: the entry (or a simulation's start) and the exit. */
export interface PathMarker {
  readonly time: number;
  readonly price: number;
  readonly label: string;
}

export type PathChartState = "loading" | "recorded" | "simulated" | "unavailable";

/**
 * Fine paper grain for a whole area (the settled hero): static fractal noise tinted with the ink colour,
 * so it reads as paper in both themes. Place it as the first child of a `relative` box.
 */
export function PaperGrain({ className = "" }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg aria-hidden="true" className={`pointer-events-none absolute inset-0 block size-full ${className}`}>
      <defs>
        <filter id={`${id}-fine`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="11" stitchTiles="stitch" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.6 0 0 0 -0.45" result="a" />
          <feComposite in="SourceGraphic" in2="a" operator="in" />
        </filter>
        <filter id={`${id}-fibre`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.006 0.03" numOctaves="4" seed="3" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.2 0 0 0 -0.9" result="a" />
          <feComposite in="SourceGraphic" in2="a" operator="in" />
        </filter>
      </defs>
      <rect width="100%" height="100%" fill="var(--c-ink)" opacity={0.018} filter={`url(#${id}-fibre)`} />
      <rect width="100%" height="100%" fill="var(--c-ink)" opacity={0.085} filter={`url(#${id}-fine)`} />
    </svg>
  );
}

const TONE = { up: "var(--c-up)", down: "var(--c-down)", ink: "var(--c-ink-2)" } as const;
const TEXT = { up: "text-up-text", down: "text-down-text", ink: "text-ink" } as const;

/**
 * A settled bet's price path, static (user item 1): the target (sage) and floor (clay) as dashed
 * lines with their prices, the path from the entry to the exit, a marker with price and time at each
 * end. `state`: "recorded" (the Phoenix mark), "simulated" (a demo Fast-forward walk), "loading" (a
 * flat placeholder at the entry price) or "unavailable" (a plain line from entry to exit, said so in
 * the caption the caller passes). Drawn in real pixels: labels never scale with the box.
 */
export function PathChart({
  points,
  state,
  target,
  floor,
  targetLabel,
  floorLabel,
  entry,
  exit,
  exitTone,
  caption,
  captionAt = "bottom",
  inset,
  className = "relative",
  ariaLabel,
  variant = "plain",
}: {
  /** The whole path, entry first and exit last (recorded / simulated). Ignored while loading or unavailable. */
  points: readonly PricePoint[];
  state: PathChartState;
  target: number;
  floor: number;
  targetLabel: string;
  floorLabel: string;
  entry: PathMarker;
  exit: PathMarker;
  exitTone: "up" | "down" | "ink";
  caption: string;
  captionAt?: "top" | "bottom";
  /** Room around the plot, px (chips, captions, overlays). */
  inset: { top: number; right: number; bottom: number; left: number };
  className?: string;
  ariaLabel: string;
  /**
   * "art": the settled hero's finished piece (same data, same markers): ink-drawn line, soft gradient
   * under it, sage/clay glows along the levels, a glowing touch dot. Static. Pair with <PaperGrain />.
   */
  variant?: "plain" | "art";
}) {
  const uid = useId().replace(/:/g, "");
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: Math.round(e?.contentRect.width ?? 0), h: Math.round(e?.contentRect.height ?? 0) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const drawn = useMemo<readonly PricePoint[]>(() => {
    if (state === "loading") return [{ time: entry.time, price: entry.price }, { time: exit.time, price: entry.price }];
    if (state === "unavailable" || points.length < 2) return [{ time: entry.time, price: entry.price }, { time: exit.time, price: exit.price }];
    return points;
  }, [state, points, entry.time, entry.price, exit.time, exit.price]);

  const { w, h } = box;
  let body = null;
  if (w > 0 && h > 0) {
    const x0 = inset.left;
    const x1 = Math.max(x0 + 10, w - inset.right);
    const yTop = inset.top;
    const yBot = Math.max(yTop + 10, h - inset.bottom);
    const prices = drawn.map((p) => p.price);
    let lo = Math.min(target, floor, ...prices);
    let hi = Math.max(target, floor, ...prices);
    const pad = (hi - lo) * 0.06 || 1;
    lo -= pad;
    hi += pad;
    const t0 = drawn[0]!.time;
    const t1 = drawn[drawn.length - 1]!.time;
    const x = (t: number) => (t1 > t0 ? x0 + ((t - t0) / (t1 - t0)) * (x1 - x0) : x0);
    const y = (p: number) => yTop + ((hi - p) / (hi - lo)) * (yBot - yTop);
    const d = "M" + drawn.map((p) => `${x(p.time).toFixed(1)} ${y(p.price).toFixed(1)}`).join(" L");
    const area = `${d} L${x(t1).toFixed(1)} ${yBot} L${x(t0).toFixed(1)} ${yBot} Z`;
    const real = state === "recorded" || state === "simulated";
    const ex = x(drawn[drawn.length - 1]!.time);
    const ey = y(state === "loading" ? entry.price : exit.price);
    const nx = x(t0);
    const ny = y(entry.price);
    const tY = y(target);
    const fY = y(floor);
    const upTop = tY < fY;
    // Entry label: under the dot unless the lower line is too close.
    const entryBelow = Math.max(tY, fY) - ny > 34;
    // Exit label: on the outer side of a touched level (away from the path), else away from the nearer edge.
    // On a narrow chart where it would run into that level's own label (left), it moves to the inner side.
    const CH = 7.3; // px per character, 12 px mono
    const onUpper = Math.abs(ey - Math.min(tY, fY)) < 1;
    const levelLabelEnd = x0 + (onUpper === (tY < fY) ? targetLabel.length : floorLabel.length) * CH + 24;
    const crowded = ex - 12 - exit.label.length * CH - 12 < levelLabelEnd;
    const exitAbove = exitTone === "ink" ? ey > (yTop + yBot) / 2 : crowded ? !onUpper : onUpper;
    // "art": sage if won, clay if stopped (the touch dot, its glow and the wash under the line); ink otherwise.
    const tone = TONE[exitTone];
    const artSvg = (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 block overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-area`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={real ? tone : "var(--c-ink)"} stopOpacity={real ? 0.24 : 0.06} />
            <stop offset="0.55" stopColor={real ? tone : "var(--c-ink)"} stopOpacity={0.07} />
            <stop offset="1" stopColor={real ? tone : "var(--c-ink)"} stopOpacity={0} />
          </linearGradient>
          <radialGradient id={`${uid}-dot`}>
            <stop offset="0" stopColor={tone} stopOpacity={0.55} />
            <stop offset="0.45" stopColor={tone} stopOpacity={0.18} />
            <stop offset="1" stopColor={tone} stopOpacity={0} />
          </radialGradient>
          <filter id={`${uid}-glow`} filterUnits="userSpaceOnUse" x={-2000} y={-40} width={w + 4000} height={h + 80}>
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <filter id={`${uid}-bleed`} filterUnits="userSpaceOnUse" x={-20} y={-20} width={w + 40} height={h + 40}>
            <feGaussianBlur stdDeviation="1.2" />
          </filter>
          {/* Ink: a slight hand wobble and a fibrous edge, fixed seeds (identical on every render). */}
          <filter id={`${uid}-ink`} filterUnits="userSpaceOnUse" x={-20} y={-20} width={w + 40} height={h + 40}>
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="5" result="wobble" />
            <feDisplacementMap in="SourceGraphic" in2="wobble" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="moved" />
            <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="1" seed="9" result="fibre" />
            <feColorMatrix in="fibre" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -0.9 1.25" result="mask" />
            <feComposite in="moved" in2="mask" operator="in" />
          </filter>
        </defs>
        {/* Level glows: soft bands of light along the target (sage) and floor (clay), edge to edge. */}
        <line x1={-2000} x2={w + 2000} y1={tY} y2={tY} stroke="var(--c-up)" strokeOpacity={0.3} strokeWidth={16} filter={`url(#${uid}-glow)`} />
        <line x1={-2000} x2={w + 2000} y1={fY} y2={fY} stroke="var(--c-down)" strokeOpacity={0.3} strokeWidth={16} filter={`url(#${uid}-glow)`} />
        <line x1={-2000} x2={w + 2000} y1={tY} y2={tY} stroke="var(--c-up)" strokeOpacity={0.85} strokeWidth={1} strokeDasharray="4 4" />
        <line x1={-2000} x2={w + 2000} y1={fY} y2={fY} stroke="var(--c-down)" strokeOpacity={0.85} strokeWidth={1} strokeDasharray="4 4" />
        <path d={area} fill={`url(#${uid}-area)`} />
        {real ? (
          <>
            {/* Ink bleed under the stroke, then the stroke itself. */}
            <path d={d} fill="none" stroke="var(--c-ink)" strokeOpacity={0.16} strokeWidth={3.4} strokeLinejoin="round" strokeLinecap="round" filter={`url(#${uid}-bleed)`} />
            <path d={d} fill="none" stroke="var(--c-ink)" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" filter={`url(#${uid}-ink)`} />
          </>
        ) : (
          <path d={d} fill="none" stroke="var(--c-ink-3)" strokeWidth={1.25} strokeDasharray="2 5" strokeLinejoin="round" strokeLinecap="round" />
        )}
        <circle cx={nx} cy={ny} r={4} fill="var(--c-card)" stroke="var(--c-ink)" strokeWidth={1.5} />
        {state !== "loading" ? (
          <>
            <circle cx={ex} cy={ey} r={34} fill={`url(#${uid}-dot)`} />
            <circle cx={ex} cy={ey} r={10} fill="none" stroke={tone} strokeOpacity={0.4} strokeWidth={1} />
            <circle cx={ex} cy={ey} r={5.5} fill={tone} stroke="var(--c-card)" strokeWidth={1.5} />
          </>
        ) : null}
      </svg>
    );
    body = (
      <>
        {variant === "art" ? (
          artSvg
        ) : (
          <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 block" aria-hidden="true">
            {real ? <path d={area} fill="var(--c-ink-a1)" /> : null}
            <line x1={0} x2={w} y1={tY} y2={tY} stroke="var(--c-up)" strokeWidth={1} strokeDasharray="4 4" />
            <line x1={0} x2={w} y1={fY} y2={fY} stroke="var(--c-down)" strokeWidth={1} strokeDasharray="4 4" />
            <path
              d={d}
              fill="none"
              stroke={real ? "var(--c-ink)" : "var(--c-ink-3)"}
              strokeWidth={real ? 1.5 : 1.25}
              strokeDasharray={real ? undefined : "2 5"}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle cx={nx} cy={ny} r={4} fill="var(--c-card)" stroke="var(--c-ink)" strokeWidth={1.5} />
            {state !== "loading" ? (
              <>
                <circle cx={ex} cy={ey} r={9} fill="none" stroke={TONE[exitTone]} strokeOpacity={0.35} strokeWidth={1} />
                <circle cx={ex} cy={ey} r={5} fill={TONE[exitTone]} />
              </>
            ) : null}
          </svg>
        )}
        <span className={`absolute whitespace-pre font-mono text-[12px] leading-4 text-up-text ${variant === "art" ? "-ml-1.5 rounded-full bg-card/85 px-1.5" : ""}`} style={{ left: x0, top: tY + (upTop ? -20 : 4) }}>
          {targetLabel}
        </span>
        <span className={`absolute whitespace-pre font-mono text-[12px] leading-4 text-down-text ${variant === "art" ? "-ml-1.5 rounded-full bg-card/85 px-1.5" : ""}`} style={{ left: x0, top: fY + (upTop ? 4 : -20) }}>
          {floorLabel}
        </span>
        <span
          className="absolute whitespace-nowrap rounded-full bg-card/85 px-1.5 font-mono text-[12px] leading-4 text-ink-2"
          style={{ left: Math.min(nx + 4, w - 8), top: entryBelow ? ny + 10 : ny - 26, maxWidth: Math.max(80, x1 - nx) }}
        >
          {entry.label}
        </span>
        {state !== "loading" ? (
          <span
            className={`absolute whitespace-nowrap rounded-full bg-card/85 px-1.5 text-right font-mono text-[12px] leading-4 ${TEXT[exitTone]}`}
            style={{ right: Math.max(0, w - ex + 12), top: exitAbove ? ey - 26 : ey + 10 }}
          >
            {exit.label}
          </span>
        ) : null}
      </>
    );
  }
  return (
    <div ref={ref} className={className} role="img" aria-label={ariaLabel}>
      {body}
      <span
        className={`absolute max-w-full text-right text-[12px] leading-[15px] text-ink-2 ${captionAt === "top" ? "top-4" : "bottom-3"}`}
        style={{ right: inset.right, left: inset.left }}
      >
        {caption}
      </span>
    </div>
  );
}
