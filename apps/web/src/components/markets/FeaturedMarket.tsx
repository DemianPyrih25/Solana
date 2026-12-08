"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, pctSigned, price } from "@/lib/format";
import { useCandles } from "@/lib/hooks/use-markets";
import type { Levels } from "@/lib/levels";
import { outcomeCopy } from "@/lib/outcomes";
import { Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { WhyChanceButton } from "../ui/WhyChanceButton";
import { LevelLine, Pending, lastPoint } from "./charts";
import { fieldLevel, levelRange, liveCloses } from "./market-utils";

export const betHref = (symbol: string, l: Levels, stake = 10) => `/m/${symbol}?u=${l.upper}&l=${l.lower}&s=${stake}`;

/** How long a featured chart's series covers: the 7-day candles, or the 48 h fallback. */
export type CloseSpan = "7d" | "48h";
export const spanWords = (span: CloseSpan) => (span === "7d" ? "last 7 days" : "last 48 hours");

/**
 * Live 1h closes for the last 7 days (168), the last one replaced by the live mark. If the candles
 * request fails, the market's own 48 h closes stand in (labelled as such: `span` "48h") while the
 * candles are retried every few seconds.
 */
export function useWeekCloses(market: MarketSummary): { values: number[]; span: CloseSpan } {
  const candles = useCandles(market.symbol, "1h");
  const { reload, error } = candles;
  const failed = !candles.data && !!error;
  useEffect(() => {
    if (!failed) return;
    const id = window.setTimeout(reload, 6_000);
    return () => window.clearTimeout(id);
  }, [failed, error, reload]);
  return useMemo(() => {
    // Until the 7-day candles arrive, draw nothing (the 48 h closes would read as a different week).
    const week = !!candles.data;
    const closes = candles.data ? candles.data.candles.map((c) => c.close) : failed ? market.closes : [];
    return { values: liveCloses(closes, market.mark), span: week ? "7d" : "48h" };
  }, [candles.data, failed, market.closes, market.mark]);
}

/** Lucide grip-horizontal (the mockup's handle icon). */
function GripH() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {[5, 12, 19].map((x) => [9, 15].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" />))}
    </svg>
  );
}

export function Dot({ className = "bg-up" }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block size-1.5 shrink-0 rounded-full ${className}`} />;
}

/** Card / chart-box geometry, measured so the shader's level bands line up with the chart. */
function useGeometry() {
  const card = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [g, setG] = useState({ field: 440, top: 40, height: 360 });
  useEffect(() => {
    const c = card.current;
    const b = box.current;
    if (!c || !b) return;
    const measure = () => {
      const cr = c.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      if (cr.height > 0 && br.height > 0) setG({ field: cr.height, top: br.top - cr.top, height: br.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(c);
    ro.observe(b);
    return () => ro.disconnect();
  }, []);
  return { card, box, g };
}

/**
 * 04 Markets › Featured Market (ieQIq), last on the page: a 440 px grain level field (r14,
 * hairline). Left (52/56 in, 500 × 328): live label, the 60 px question, the distances and the
 * formula, then "Bet on SOL" · Chance · If right · If wrong · "Why 31.9%?". Right: the Phoenix chart
 * (box x 600, y 40, 712 × 360, now at 62 %) with the target and floor handles on the field's level
 * bands and the live chip by the dot; caption 8 px under the box.
 */
export function FeaturedMarket({
  market,
  levels,
  quote,
  chance,
  onWhy,
}: {
  market: MarketSummary;
  levels: Levels;
  quote: Quote | undefined;
  chance: number;
  onWhy?: () => void;
}) {
  const { values, span } = useWeekCloses(market);
  const { card, box, g } = useGeometry();
  const range = useMemo(() => (values.length > 1 ? levelRange(values, levels) : { lo: levels.lower * 0.85, hi: levels.upper * 1.1 }), [values, levels]);
  const NOW_AT = 0.62;
  const uniforms = useMemo(
    () => ({
      u_target: fieldLevel(levels.upper, range, { top: g.top, height: g.height }, g.field),
      u_floor: fieldLevel(levels.lower, range, { top: g.top, height: g.height }, g.field),
    }),
    [levels, range, g],
  );
  const yOf = (p: number) => ((range.hi - p) / (range.hi - range.lo)) * 100;
  const dot = lastPoint(values, range.lo, range.hi, NOW_AT);
  const t = market.tick;
  const a = levels.upper - market.mark;
  const b = market.mark - levels.lower;
  const o = quote?.outcomes;
  const c = o ? outcomeCopy(10, o) : null;
  const sym = market.symbol;
  const bare = (v: number) => price(v, t).slice(1);

  return (
    <section aria-labelledby="featured-title" className="relative isolate overflow-hidden rounded-card border border-line">
      <div ref={card} className="relative isolate flex flex-col lg:block lg:h-[440px]">
        <Grain fill="markets.featuredMarket" layer uniforms={uniforms} />

        {/* Copy (EKuP5): 52/56 in, 500 × 328, top block and bottom row spread apart. */}
        <div className="relative z-10 flex flex-col justify-between gap-10 px-8 pb-6 pt-10 lg:absolute lg:left-[52px] lg:top-[56px] lg:h-[328px] lg:w-[500px] lg:gap-0 lg:p-0">
          <div className="flex flex-col gap-[18px]">
            <p className="flex items-center gap-2 text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-2">
              <Dot /> Featured · {market.name} · Phoenix {sym}-PERP
            </p>
            <h2 id="featured-title" className="font-display text-[48px] leading-[1.02] tracking-[-2px] text-ink lg:text-[60px]">
              <span className="block">
                Will {sym} hit <span className="num">{level(levels.upper)}</span>
              </span>
              <span className="mt-0.5 block">
                <span className="before-word">before</span> <span className="num">{level(levels.lower)}</span>?
              </span>
            </h2>
            <p className="max-w-[460px] text-[16px] leading-[1.55] text-ink-2">
              <Nums>
                {sym} is {price(a, t)} below the target and {price(b, t)} above the floor.
              </Nums>
              <br />
              <Nums>
                Chance = {bare(b)} ÷ ({bare(a)} + {bare(b)}) = {pct(chance)}.
              </Nums>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-4 lg:w-[680px]">
            <Link href={betHref(sym, levels)} className="btn btn-primary px-6 py-[13px] text-[15px] leading-[18px]">
              Bet on {sym}
            </Link>
            <div className="flex flex-col gap-[3px]">
              <span className="t-stat-label">Chance</span>
              <span className="t-stat text-ink">{pct(chance)}</span>
            </div>
            <Stat label="If right" value={c ? c.right : <Pending width={76} />} sub={c ? `get back ${c.backRight}` : null} tone="up" />
            <Stat label="If wrong" value={c ? c.wrong : <Pending width={92} />} sub={c ? `get back ${c.backWrong}` : null} tone="down" />
            {onWhy ? <WhyChanceButton chance={chance} onClick={onWhy} /> : null}
          </div>
        </div>

        {/* Chart box (Aey25): x 600, y 40, 712 × 360 on the 1376 card; now at 62 % across. */}
        <div ref={box} className="relative mx-8 mb-12 h-[300px] lg:absolute lg:inset-y-10 lg:left-[max(43.6%,560px)] lg:right-16 lg:m-0 lg:h-auto">
          <LevelLine
            values={values}
            lo={range.lo}
            hi={range.hi}
            nowAt={NOW_AT}
            className="absolute inset-0"
            label={`${sym} price, 1 hour closes, ${spanWords(span)}, now ${price(market.mark, t)}; target ${level(levels.upper)}, floor ${level(levels.lower)}`}
          />
          <span className="level-handle absolute right-1 shadow-none" data-level="target" style={{ top: `calc(${yOf(levels.upper)}% - 13px)` }}>
            <GripH />
            {`TARGET  ${price(levels.upper, t)}  ${pctSigned(a / market.mark)}`}
          </span>
          <span className="level-handle absolute right-1 shadow-none" data-level="floor" style={{ top: `calc(${yOf(levels.lower)}% - 13px)` }}>
            <GripH />
            {`FLOOR  ${price(levels.lower, t)}  ${pctSigned(-b / market.mark)}`}
          </span>
          <span
            className="live-chip absolute hidden sm:inline-flex"
            style={{ left: `min(calc(${dot.x * 100}% + 18px), calc(100% - 200px))`, top: `calc(${dot.y * 100}% - 38px)` }}
          >
            <Dot />
            <span>
              <Nums>
                {sym} {price(market.mark, t)} · live price
              </Nums>
            </span>
          </span>
          <p className="absolute left-0 top-[calc(100%+8px)] text-[12px] leading-[15px] text-ink-2">Fig. 1 — {sym}, Phoenix mark price, 1h, {spanWords(span)}</p>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, tone, sub }: { label: string; value: React.ReactNode; tone: "up" | "down"; sub?: string | null }) {
  return (
    <div className="flex flex-col gap-[3px]">
      <span className="t-stat-label">{label}</span>
      <span className={`t-kpi num leading-none ${tone === "up" ? "text-up" : "text-down"}`}>{value}</span>
      {sub ? (
        <span className="text-[12px] leading-[15px] text-ink-3">
          <Nums>{sub}</Nums>
        </span>
      ) : null}
    </div>
  );
}
