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
 * The settled charts' paper (the earlier touch-hero look): warm grey, lighter top-left and darker toward
 * the bottom, soft mottling, a light vignette and fine grain. Static. Needs a `.paper-art` ancestor
 * (globals.css) for the theme's paper colours; place it as the first child of a `relative` box.
 */
export function PaperBackground() {
  const id = useId().replace(/:/g, "");
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 block size-full">
      <defs>
        {/* g = 0.5·(1 − y) + 0.22·(1 − x) + mottling: the shader's mix(u_shade, u_light, g). */}
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0.531" y2="1.206">
          <stop offset="0" stopColor="var(--paper-l)" stopOpacity={0.87} />
          <stop offset="1" stopColor="var(--paper-l)" stopOpacity={0.15} />
        </linearGradient>
        <radialGradient id={`${id}-v`} cx="0.5" cy="0.5" r="0.95">
          <stop offset="0.32" stopColor="#000" stopOpacity={0} />
          <stop offset="1" stopColor="#000" stopOpacity={0.09} />
        </radialGradient>
        <filter id={`${id}-lit`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.0045" numOctaves="4" seed="4" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.4 0 0 0 -0.62" result="a" />
          <feComposite in="SourceGraphic" in2="a" operator="in" />
        </filter>
        <filter id={`${id}-shade`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.0045" numOctaves="4" seed="4" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1.4 0 0 0 0.78" result="a" />
          <feComposite in="SourceGraphic" in2="a" operator="in" />
        </filter>
        {/* Grain: ± a few percent per pixel, lighter and darker alike, so it reads in both themes. */}
        <filter id={`${id}-gl`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.95" numOctaves="2" seed="21" stitchTiles="stitch" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2 0 0 0 -1" result="a" />
          <feComposite in="SourceGraphic" in2="a" operator="in" />
        </filter>
        <filter id={`${id}-gd`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.95" numOctaves="2" seed="21" stitchTiles="stitch" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2 0 0 0 1" result="a" />
          <feComposite in="SourceGraphic" in2="a" operator="in" />
        </filter>
      </defs>
      <rect width="100%" height="100%" fill="var(--paper-s)" />
      <rect width="100%" height="100%" fill={`url(#${id}-g)`} />
      <rect width="100%" height="100%" fill="var(--paper-l)" opacity={0.5} filter={`url(#${id}-lit)`} />
      <rect width="100%" height="100%" fill="var(--paper-s)" opacity={0.5} filter={`url(#${id}-shade)`} />
      <rect width="100%" height="100%" fill={`url(#${id}-v)`} />
      <rect width="100%" height="100%" fill="#fff" style={{ opacity: "var(--paper-grain)" }} filter={`url(#${id}-gl)`} />
      <rect width="100%" height="100%" fill="#000" style={{ opacity: "var(--paper-grain)" }} filter={`url(#${id}-gd)`} />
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
   * "paper": the settled page's look (same data and markers) over <PaperBackground />: thin solid
   * target/floor lines with their labels above, a thin black price line, a small black end dot with a
   * thin ring and a faint dotted drop line. Static. Needs a `.paper-art` ancestor.
   */
  variant?: "plain" | "paper";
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
    const paper = variant === "paper";
    const exitAbove = exitTone === "ink" ? ey > (yTop + yBot) / 2 : crowded ? !onUpper : onUpper;
    const paperSvg = (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 block overflow-visible" aria-hidden="true">
        <defs>
          {/* A faint ink shade just under the line (the shader's 5 %), not a fill. */}
          <linearGradient id={`${uid}-wash`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--c-ink)" stopOpacity={0.05} />
            <stop offset="0.35" stopColor="var(--c-ink)" stopOpacity={0.012} />
            <stop offset="1" stopColor="var(--c-ink)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <line x1={-2000} x2={w + 2000} y1={tY} y2={tY} stroke="var(--c-up)" strokeOpacity={0.9} strokeWidth={1.25} />
        <line x1={-2000} x2={w + 2000} y1={fY} y2={fY} stroke="var(--c-down)" strokeOpacity={0.9} strokeWidth={1.25} />
        {real ? <path d={area} fill={`url(#${uid}-wash)`} /> : null}
        {state !== "loading" ? <line x1={ex} x2={ex} y1={ey + 12} y2={h} stroke="var(--c-ink)" strokeOpacity={0.22} strokeWidth={1} strokeDasharray="2 4" /> : null}
        <path
          d={d}
          fill="none"
          stroke={real ? "var(--c-ink)" : "var(--c-ink-3)"}
          strokeOpacity={real ? 0.88 : 1}
          strokeWidth={real ? 1.4 : 1.25}
          strokeDasharray={real ? undefined : "2 5"}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle cx={nx} cy={ny} r={3} fill="var(--paper-l)" stroke="var(--c-ink)" strokeWidth={1.25} />
        {state !== "loading" ? (
          <>
            <circle cx={ex} cy={ey} r={9} fill="none" stroke="var(--c-ink)" strokeOpacity={0.28} strokeWidth={1} />
            <circle cx={ex} cy={ey} r={4} fill="var(--c-ink)" />
          </>
        ) : null}
      </svg>
    );
    // Paper labels: no chips; a soft paper halo keeps them legible where the line passes behind.
    const halo = paper ? "[text-shadow:0_0_3px_var(--paper-l),0_0_6px_var(--paper-l),0_0_10px_var(--paper-l)]" : "";
    body = (
      <>
        {paper ? (
          paperSvg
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
        <span className={`absolute whitespace-pre font-mono text-[12px] leading-4 text-up-text ${halo}`} style={{ left: x0, top: tY + (paper || upTop ? -20 : 4) }}>
          {targetLabel}
        </span>
        <span className={`absolute whitespace-pre font-mono text-[12px] leading-4 text-down-text ${halo}`} style={{ left: x0, top: fY + (!paper && upTop ? 4 : -20) }}>
          {floorLabel}
        </span>
        <span
          className={`absolute whitespace-nowrap font-mono text-[12px] leading-4 text-ink-2 ${paper ? halo : "rounded-full bg-card/85 px-1.5"}`}
          style={{ left: Math.min(nx + 4, w - 8), top: entryBelow ? ny + 10 : ny - 26, maxWidth: Math.max(80, x1 - nx) }}
        >
          {entry.label}
        </span>
        {state !== "loading" ? (
          <span
            className={`absolute whitespace-nowrap text-right font-mono text-[12px] leading-4 ${paper ? `text-ink ${halo}` : `rounded-full bg-card/85 px-1.5 ${TEXT[exitTone]}`}`}
            style={{ left: Math.min(ex - 12, w), top: exitAbove ? ey - 26 : ey + 10, transform: "translateX(-100%)" }}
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
