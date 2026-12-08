"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { MarketSummary } from "@/lib/api/types";
import { level, pct, pctSigned, price } from "@/lib/format";
import { chance as geoChance } from "@/lib/levels";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { FeedDot, type Feed } from "./feed";
import s from "./landing.module.css";
import { useAnchoredLevels } from "./motion";

const SPEED_PX_S = 42;

/**
 * 01 Home — Live Ticker (mgadj): a light strip on the page canvas with thin top/bottom rules, "● Live price" then
 * each market (symbol 13/600, price Inter 13/500, 48 × 16 spark of the last 48 h, change Inter 12),
 * 40 px apart. Endless right-to-left marquee: two identical halves (each repeated
 * until wider than the strip) slide one half left. Pauses on hover and focus; scrollable and
 * still under reduced motion.
 */
export function LiveTicker({
  markets,
  feed = "live",
}: {
  markets: readonly MarketSummary[] | undefined;
  feed?: Feed;
}) {
  const reduced = usePrefersReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const setRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ reps: 3, setWidth: 0 });
  const list = markets ?? [];

  useEffect(() => {
    const box = boxRef.current;
    const set = setRef.current;
    if (!box || !set) return;
    const measure = () => {
      const w = set.offsetWidth;
      if (!w) return;
      const reps = Math.max(1, Math.ceil(box.offsetWidth / w));
      setFit((f) => (f.reps === reps && f.setWidth === w ? f : { reps, setWidth: w }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(set);
    return () => ro.disconnect();
  }, [list.length, reduced]);

  const half = (copy: number) =>
    Array.from({ length: fit.reps }, (_, r) => (
      <div key={`${copy}-${r}`} ref={copy === 0 && r === 0 ? setRef : undefined} className="flex shrink-0 items-center">
        {list.map((m) => (
          <TickerItem key={m.symbol} m={m} hidden={copy > 0 || r > 0} />
        ))}
        {/* Each market's live headline question too: with only a few Phoenix markets the strip
            still reads as varied (price, question, price, …) instead of the same three tickers. */}
        {list.map((m) => (
          <TickerQuestion key={`q-${m.symbol}`} m={m} hidden={copy > 0 || r > 0} />
        ))}
      </div>
    ));

  const halfWidth = fit.setWidth * fit.reps;
  const style = {
    "--marquee-duration": `${halfWidth ? Math.round(halfWidth / SPEED_PX_S) : 40}s`,
  } as CSSProperties;

  return (
    <section aria-label="Live prices" className="border-y border-line bg-canvas">
      <div className="mx-auto flex h-12 max-w-[1440px] items-center gap-2 overflow-hidden pl-5 md:pl-14">
        <span className="flex shrink-0 items-center gap-2 text-[12px] leading-[15px] text-ink-2">
          <FeedDot feed={feed} />
          {feed === "stale" ? "Last price" : "Live price"}
        </span>
        <div ref={boxRef} className={`${s.marqueeBox} h-full min-w-0 flex-1 pl-[112px] ${reduced ? "overflow-x-auto [scrollbar-width:none]" : "overflow-hidden"}`}>
          {list.length === 0 ? (
            <p role="status" className="flex h-full items-center text-[12px] leading-[15px] text-ink-2">
              {feed === "offline" ? "Phoenix isn’t answering · retrying every few seconds" : "Loading prices from Phoenix…"}
            </p>
          ) : reduced ? (
            <div className="flex h-full w-max items-center">{half(0)}</div>
          ) : (
            <div className={`${s.marquee} h-full items-center`} style={style}>
              {half(0)}
              {half(1)}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function TickerItem({ m, hidden }: { m: MarketSummary; hidden: boolean }) {
  const up = m.change24h >= 0;
  return (
    <Link
      href={`/m/${m.symbol}`}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
      className="flex h-12 items-center gap-2 pr-10 transition-opacity hover:opacity-80"
    >
      <span className="text-[13px] font-semibold leading-4 text-ink">{m.symbol}</span>
      <span key={m.mark} className={`num text-[13px] font-medium leading-4 text-ink-2 ${s.xfade}`}>
        {price(m.mark, m.tick)}
      </span>
      <MiniSpark values={m.closes} />
      <span className={`num text-[12px] leading-[15px] ${up ? "text-up-text" : "text-down-text"}`}>{pctSigned(m.change24h, 2)}</span>
    </Link>
  );
}

/**
 * "SOL $69 before $58? 31.4%" on one line: the market's headline levels and the chance at the live
 * mark (b / (a + b)). The $10 outcome lives on the hero card and the market page, not in the strip.
 */
function TickerQuestion({ m, hidden }: { m: MarketSummary; hidden: boolean }) {
  const levels = useAnchoredLevels(m.mark);
  if (!levels || m.status !== "active") return null;
  const p = geoChance(m.mark, levels, "up");
  if (!Number.isFinite(p)) return null;
  return (
    <Link
      href={`/m/${m.symbol}?u=${levels.upper}&l=${levels.lower}&s=10`}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
      aria-label={`${m.symbol}: ${level(levels.upper)} before ${level(levels.lower)}? ${pct(p)} chance`}
      className="flex h-12 items-center gap-2 whitespace-nowrap pr-10 transition-opacity hover:opacity-80"
    >
      <span className="text-[13px] font-semibold leading-4 text-ink">{m.symbol}</span>
      <span className="num text-[13px] leading-4 text-ink-2">
        {level(levels.upper)} <span className="font-serif text-[14px] italic">before</span> {level(levels.lower)}?
      </span>
      <span className="num text-[12px] font-medium leading-[15px] text-up-text">{pct(p)}</span>
    </Link>
  );
}

/** 48 × 16 spark (scripts/phoenix-spark.js: line 1.2 px ink-3, 8 % padding, 6 px now-dot). */
function MiniSpark({ values }: { values: readonly number[] }) {
  if (values.length < 2) return null;
  const W = 48;
  const H = 16;
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = (hi - lo) * 0.08 || 1e-9;
  lo -= pad;
  hi += pad;
  const xEnd = W - 5;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * xEnd, ((hi - v) / (hi - lo)) * H] as const);
  const last = pts[pts.length - 1];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="shrink-0 overflow-visible">
      <path
        d={`M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L")}`}
        fill="none"
        stroke="var(--c-ink-3)"
        strokeWidth="1.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {last ? <circle cx={last[0]} cy={last[1]} r="3" fill="var(--c-ink-3)" /> : null}
    </svg>
  );
}
