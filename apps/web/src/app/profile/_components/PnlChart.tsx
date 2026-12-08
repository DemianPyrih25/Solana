"use client";

import { usdSigned } from "@/lib/format";

export interface PnlPoint {
  /** ms */
  readonly t: number;
  /** cumulative realised P&L after this settlement */
  readonly v: number;
}

const W = 748;

const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).toUpperCase();

function niceStep(span: number): number {
  const raw = span / 4;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/** Smallest $ range the grid spans: small P&L (a −$0.30 demo cash-out) still reads off the $0 line. */
export const PNL_MIN_SPAN = 1;

/**
 * The grid for a P&L series: $0 always inside, at least five ticks on a 1-2-2.5-5 step, sized to
 * the data (never a fixed $20 range that flattens a few cents onto the $0 line).
 */
export function pnlScale(values: readonly number[]): { lo: number; hi: number; step: number; ticks: number[] } {
  const vals = [0, ...values];
  const lo0 = Math.min(...vals);
  const hi0 = Math.max(...vals);
  const step = niceStep(Math.max(hi0 - lo0, PNL_MIN_SPAN));
  const lo = Math.floor(lo0 / step) * step;
  const hi = Math.max(lo + 4 * step, Math.ceil(hi0 / step) * step);
  const n = Math.round((hi - lo) / step);
  // By index and rounded, so $0 is exactly 0 (no 5.6e-17 from adding 0.1 three times).
  const ticks = Array.from({ length: n + 1 }, (_, i) => Math.round((lo + i * step) * 1e6) / 1e6 || 0);
  return { lo, hi, step, ticks };
}

/**
 * "PL Chart" (I1f8X, 808×228): realised P&L as a step line over the window — hairline grid with
 * right-hand $ labels, a soft area, the best call marked in sage, a dot at now, five date ticks.
 * Crisp SVG, no grain on the line (allowed deviation 2).
 */
export function PnlChart({ points, from, to, best }: { points: readonly PnlPoint[]; from: number; to: number; best: { t: number; label: string } | null }) {
  const { lo, hi, step, ticks } = pnlScale(points.map((p) => p.v));
  // Grid band 8..162 in the mockup (top tick at y 8, $0 at y 162 for 5 ticks) → map to [8, 8 + 154].
  const top = 8;
  const span = 154 * ((ticks.length - 1) / 4);
  const y = (v: number) => top + ((hi - v) / (hi - lo || 1)) * span;
  const x = (t: number) => ((t - from) / (to - from || 1)) * W;
  const steps: [number, number][] = [[0, y(0)]];
  let cur = 0;
  for (const p of points) {
    const px = Math.max(0, Math.min(W, x(p.t)));
    steps.push([px, y(cur)], [px, y(p.v)]);
    cur = p.v;
  }
  steps.push([W - 4, y(cur)]);
  const d = `M${steps.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join(" L")}`;
  const base = y(Math.max(lo, Math.min(0, hi)));
  const area = `${d} L${W - 4} ${base.toFixed(1)} L0 ${base.toFixed(1)} Z`;
  const bestPt = best ? points.find((p) => p.t === best.t) : undefined;
  const dates = [0, 0.25, 0.5, 0.75, 1].map((f) => from + f * (to - from));
  const chartH = top + span + 66;

  return (
    // I1f8X is 808 wide: plot 748, $ labels 11 px after it; wider cards keep that and leave the rest empty.
    <div className="relative w-full max-w-[808px]" style={{ height: Math.max(228, chartH) }}>
      <svg viewBox={`0 0 ${W} ${top + span + 8}`} preserveAspectRatio="none" className="absolute left-0 top-0 w-[calc(100%-60px)] overflow-visible" style={{ height: top + span + 8 }} aria-hidden="true">
        <defs>
          <linearGradient id="pnl-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--c-up)" stopOpacity="0.14" />
            <stop offset="1" stopColor="var(--c-up)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <line key={v} x1={0} x2={W} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--c-ink-a2)" : "var(--c-line)"} vectorEffect="non-scaling-stroke" />
        ))}
        <path d={area} fill="url(#pnl-area)" />
        <path d={d} fill="none" stroke="var(--c-ink)" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* Dots and labels in CSS px so they stay round at any width. */}
      <div className="pointer-events-none absolute left-0 top-0 w-[calc(100%-60px)]" style={{ height: top + span + 8 }}>
        <span className="absolute size-2 -translate-1/2 rounded-full bg-ink" style={{ left: `${((W - 4) / W) * 100}%`, top: y(cur) }} />
        {bestPt && best ? (
          <>
            <span className="absolute size-[7px] -translate-1/2 rounded-full border border-up bg-card" style={{ left: `${(x(bestPt.t) / W) * 100}%`, top: y(bestPt.v) }} />
            <span
              className="absolute hidden -translate-x-full whitespace-nowrap pr-3 font-mono text-[11px] leading-[14px] text-up-text sm:block"
              style={{ left: `${(x(bestPt.t) / W) * 100}%`, top: y(bestPt.v) - 7 }}
            >
              {best.label}
            </span>
            <MobileBestLabel label={best.label} fx={x(bestPt.t) / W} py={y(bestPt.v)} />
          </>
        ) : null}
      </div>
      {ticks.map((v) => (
        <span key={v} className="absolute right-0 w-[46px] font-mono text-[11px] leading-[14px] text-ink-3" style={{ top: y(v) - 7 }}>
          {v === 0 ? "$0" : `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: step < 1 ? 2 : 0, maximumFractionDigits: 2 })}`}
        </span>
      ))}
      <div className="absolute left-0 flex w-[calc(100%-60px)] justify-between font-mono text-[11px] leading-[14px] text-ink-3" style={{ top: top + span + 50 }}>
        {/* Phones keep three ticks (start · middle · now) so the dates never run edge to edge. */}
        {dates.map((t, i) => (
          <span key={i} className={i % 2 ? "hidden sm:inline" : undefined}>
            {dayLabel(t)}
          </span>
        ))}
      </div>
      {points.length === 0 ? (
        <p className="t-mono-xs absolute left-0 top-1/2 w-[calc(100%-60px)] -translate-y-1/2 text-center text-ink-3">No settled bets in this window · {usdSigned(0)}</p>
      ) : null}
    </div>
  );
}

/**
 * Phones: the best-bet note sits next to its point on two short lines ("Best bet · Nov 28" /
 * "SUI +$46.67"), opening towards the roomier side and above the point unless it is at the top.
 */
function MobileBestLabel({ label, fx, py }: { label: string; fx: number; py: number }) {
  const cut = label.lastIndexOf(" · ");
  const [a, b] = cut > 0 ? [label.slice(0, cut), label.slice(cut + 3)] : [label, ""];
  const right = fx >= 0.5;
  const above = py > 44;
  return (
    <span
      className={`absolute flex flex-col whitespace-nowrap font-mono text-[11px] leading-[14px] text-up-text sm:hidden ${right ? "items-end text-right" : "items-start"}`}
      style={{
        ...(right ? { right: `calc(${(1 - fx) * 100}% - 4px)` } : { left: `calc(${fx * 100}% - 4px)` }),
        top: above ? py - 10 : py + 10,
        transform: above ? "translateY(-100%)" : undefined,
      }}
    >
      <span>{a}</span>
      {b ? <span>{b}</span> : null}
    </span>
  );
}
