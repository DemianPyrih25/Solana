"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRecentPricePath } from "../bets/use-price-path";

/** How much recorded price the thumbnail shows (1m candles: 180 points). */
const WINDOW_SEC = 3 * 3600;

/**
 * "You're in" thumbnail (user item 3): the REAL Phoenix mark so far (the last 3 h of 1m closes, then
 * the live mark at now) between the bet's two levels: target in sage, floor in clay, a dot at the
 * current price. Static; refreshed every 30 s. Loading: a flat line at the current price. Labels sit
 * on the outer side of each level line.
 */
export function LivePriceThumb({
  symbol,
  mark,
  target,
  floor,
  targetLabel,
  floorLabel,
  className = "relative",
}: {
  symbol: string;
  mark: number;
  target: number;
  floor: number;
  targetLabel: ReactNode;
  floorLabel: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: Math.round(e?.contentRect.width ?? 0), h: Math.round(e?.contentRect.height ?? 0) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rec = useRecentPricePath(symbol, WINDOW_SEC, { max: 360 });
  const prices = useMemo(() => {
    const p = rec.points.map((x) => x.price);
    return mark > 0 ? [...p, mark] : p;
  }, [rec.points, mark]);

  const { w, h } = box;
  let body = null;
  if (w > 0 && h > 0) {
    const top = 26;
    const bot = h - 26;
    const xEnd = w - 12;
    const line = prices.length >= 2 ? prices : mark > 0 ? [mark, mark] : [];
    let lo = Math.min(target, floor, ...line);
    let hi = Math.max(target, floor, ...line);
    const pad = (hi - lo) * 0.04 || 1;
    lo -= pad;
    hi += pad;
    const y = (p: number) => top + ((hi - p) / (hi - lo)) * (bot - top);
    const d = line.length ? "M" + line.map((p, i) => `${((i / (line.length - 1)) * xEnd).toFixed(1)} ${y(p).toFixed(1)}`).join(" L") : "";
    const real = prices.length >= 2 && rec.points.length > 0;
    const tY = y(target);
    const fY = y(floor);
    const upper = Math.min(tY, fY);
    body = (
      <>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 block" aria-hidden="true">
          {real ? <path d={`${d} L${xEnd} ${h} L0 ${h} Z`} fill="var(--c-ink-a1)" /> : null}
          <line x1={0} x2={w} y1={tY} y2={tY} stroke="var(--c-up)" strokeWidth={1} strokeDasharray="3 3" />
          <line x1={0} x2={w} y1={fY} y2={fY} stroke="var(--c-down)" strokeWidth={1} strokeDasharray="3 3" />
          {d ? <path d={d} fill="none" stroke={real ? "var(--c-ink)" : "var(--c-ink-3)"} strokeWidth={1.3} strokeDasharray={real ? undefined : "2 4"} strokeLinejoin="round" strokeLinecap="round" /> : null}
          {mark > 0 ? (
            <>
              <circle cx={xEnd} cy={y(mark)} r={7} fill="none" stroke="var(--c-ink)" strokeOpacity={0.25} />
              <circle cx={xEnd} cy={y(mark)} r={3.5} fill="var(--c-ink)" />
            </>
          ) : null}
        </svg>
        <span className="absolute left-2" style={{ top: tY === upper ? tY - 22 : tY + 4 }}>
          {targetLabel}
        </span>
        <span className="absolute left-2" style={{ top: fY === upper ? fY - 22 : fY + 4 }}>
          {floorLabel}
        </span>
        {rec.failed ? <span className="absolute bottom-1.5 right-2 text-[11px] leading-[14px] text-ink-3">Price history unavailable</span> : null}
      </>
    );
  }
  return (
    <div
      ref={ref}
      className={className}
      role="img"
      aria-label={`${symbol} Phoenix mark price, last 3 hours, between the target and the floor; the dot is the current price`}
    >
      {body}
    </div>
  );
}
