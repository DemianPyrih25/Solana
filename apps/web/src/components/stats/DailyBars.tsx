"use client";

import { useEffect, useRef, useState } from "react";
import type { StatsDay } from "@/lib/api-types";

const H = 200;
const PAD = { top: 16, right: 8, bottom: 28, left: 32 };

const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Nice" axis maximum: 1, 2, 5 × 10^n at or above the data max (never below 4 so small counts stay readable). */
export function niceMax(max: number): number {
  const m = Math.max(4, max);
  const p = 10 ** Math.floor(Math.log10(m));
  for (const k of [1, 2, 5, 10]) if (k * p >= m) return k * p;
  return 10 * p;
}

/**
 * Bets confirmed per UTC day: one series, thin rounded bars anchored to the baseline, a recessive
 * grid, a hover tooltip per bar and a table view for screen readers. No texture, no grain.
 */
export function DailyBars({ days }: { days: readonly StatsDay[] }) {
  const [hover, setHover] = useState<number | null>(null);
  // Draw at the real pixel width so text stays 11 px on every screen.
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setW(Math.max(280, Math.round(e.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor(W / 80))));
  const top = niceMax(Math.max(0, ...days.map((d) => d.bets)));
  const iw = W - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const slot = iw / Math.max(1, days.length);
  const bw = Math.min(28, slot - 6);
  const y = (v: number) => PAD.top + ih - (v / top) * ih;
  const ticks = [0, top / 2, top];
  const h = hover !== null ? days[hover] : undefined;

  return (
    <figure ref={box} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" aria-label="Bets confirmed per day, last 14 days" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--c-line)" strokeWidth={1} />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--c-ink-3)" className="font-mono">
              {Number.isInteger(t) ? t : t.toFixed(1)}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = PAD.left + i * slot + (slot - bw) / 2;
          const bh = (d.bets / top) * ih;
          const r = Math.min(4, bw / 2, bh);
          const base = PAD.top + ih;
          const path =
            bh <= 0
              ? ""
              : `M${x},${base} V${base - bh + r} Q${x},${base - bh} ${x + r},${base - bh} H${x + bw - r} Q${x + bw},${base - bh} ${x + bw},${base - bh + r} V${base} Z`;
          return (
            <g key={d.day}>
              {path ? <path d={path} fill={hover === i ? "var(--c-ink)" : "var(--c-ink-2)"} /> : null}
              {(days.length - 1 - i) % every === 0 ? (
                <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--c-ink-3)" className="font-mono">
                  {dayLabel(d.day)}
                </text>
              ) : null}
              <rect
                x={PAD.left + i * slot}
                y={PAD.top}
                width={slot}
                height={ih}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                aria-label={`${dayLabel(d.day)}: ${d.bets} bets, ${d.settled} settled`}
              />
            </g>
          );
        })}
      </svg>
      {h && hover !== null ? (
        <div
          role="status"
          className="pointer-events-none absolute top-0 whitespace-nowrap rounded-lg border border-line bg-card px-3 py-2 font-mono text-[11px] shadow-sm"
          style={{ left: PAD.left + hover * slot + slot / 2, transform: `translateX(${hover > days.length * 0.75 ? "calc(-100% - 12px)" : hover < days.length * 0.25 ? "12px" : "-50%"})` }}
        >
          <p className="text-ink">{dayLabel(h.day)}</p>
          <p className="text-ink-2">
            {h.bets} bet{h.bets === 1 ? "" : "s"}
            {h.canary ? ` (${h.canary} team test)` : ""}
          </p>
          <p className="text-ink-2">{h.settled} settled</p>
        </div>
      ) : null}
      <details className="mt-3 text-[12px] text-ink-3">
        <summary className="cursor-pointer select-none">Show as table</summary>
        <table className="mt-2 w-full max-w-[420px] font-mono text-[11px]">
          <thead>
            <tr className="text-left">
              <th className="py-1 font-normal">Day (UTC)</th>
              <th className="py-1 text-right font-normal">Bets</th>
              <th className="py-1 text-right font-normal">Team tests</th>
              <th className="py-1 text-right font-normal">Settled</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day} className="border-t border-line">
                <td className="py-1">{d.day}</td>
                <td className="py-1 text-right">{d.bets}</td>
                <td className="py-1 text-right">{d.canary}</td>
                <td className="py-1 text-right">{d.settled}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
