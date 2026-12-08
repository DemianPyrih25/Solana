"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, pctSigned, price } from "@/lib/format";
import { chance as geoChance } from "@/lib/levels";
import { outcomeCopy, outcomeLine } from "@/lib/outcomes";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { useTenDollarQuote } from "../markets/use-shared-quote";
import { FeedDot, type Feed } from "./feed";
import s from "./landing.module.css";
import { useAnchoredLevels } from "./motion";

const SPEED_PX_S = 42;

/**
 * 01 Home — Live Ticker (mgadj / dark goOrC): a night strip, 16 × 56 padding, "● Live price" then
 * each market (symbol 13/600, price Inter 13/500, 48 × 16 spark of the last 48 h, change Inter 12),
 * 40 px apart. Endless right-to-left marquee: two identical halves (each repeated
 * until wider than the strip) slide one half left. Pauses on hover and focus; scrollable and
 * still under reduced motion.
 */
export function LiveTicker({
  markets,
  feed = "live",
  shared,
}: {
  markets: readonly MarketSummary[] | undefined;
  feed?: Feed;
  /** The landing's own $10 SOL quote on the headline levels: reused so the ticker and the hero card show the same numbers. */
  shared?: Quote | undefined;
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
          <TickerQuestion key={`q-${m.symbol}`} m={m} shared={shared} hidden={copy > 0 || r > 0} />
        ))}
      </div>
    ));

  const halfWidth = fit.setWidth * fit.reps;
  const style = {
    "--marquee-duration": `${halfWidth ? Math.round(halfWidth / SPEED_PX_S) : 40}s`,
  } as CSSProperties;

  return (
    <section aria-label="Live prices" className={`bg-night ${s.darkRules}`}>
      <div className="mx-auto flex h-12 max-w-[1440px] items-center gap-2 overflow-hidden pl-5 md:pl-14">
        <span className="flex shrink-0 items-center gap-2 text-[12px] leading-[15px] text-on-night-2">
          <FeedDot feed={feed} night />
          {feed === "stale" ? "Last price" : "Live price"}
        </span>
        <div ref={boxRef} className={`${s.marqueeBox} h-full min-w-0 flex-1 pl-[46px] ${reduced ? "overflow-x-auto [scrollbar-width:none]" : "overflow-hidden"}`}>
          {list.length === 0 ? (
            <p role="status" className="flex h-full items-center text-[12px] leading-[15px] text-on-night-2">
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
      <span className="text-[13px] font-semibold leading-4 text-on-night">{m.symbol}</span>
      <span key={m.mark} className={`num text-[13px] font-medium leading-4 text-on-night-2 ${s.xfade}`}>
        {price(m.mark, m.tick)}
      </span>
      <MiniSpark values={m.closes} />
      <span className={`num text-[12px] leading-[15px] ${up ? "text-up-night" : "text-down-night"}`}>{pctSigned(m.change24h, 2)}</span>
    </Link>
  );
}

/**
 * "SOL $69 before $58? 31.4%" then the one card outcome format (user fix #11), stacked in the strip:
 *   If right +$21.90 · If wrong −$4.44
 *   get back $31.90 if right · $5.56 if wrong
 * The market's headline levels, chance at the live mark (b / (a + b)) and the engine's $10 outcome.
 * SOL reuses the landing's own quote (same numbers as the hero card); the others share the quote
 * cache with the market cards below.
 */
function TickerQuestion({ m, shared, hidden }: { m: MarketSummary; shared: Quote | undefined; hidden: boolean }) {
  const levels = useAnchoredLevels(m.mark);
  const active = !!levels && m.status === "active";
  const reuse =
    !!shared && !!levels && shared.symbol === m.symbol && shared.direction === "up" && shared.upper === levels.upper && shared.lower === levels.lower && shared.stake === 10;
  const own = useTenDollarQuote(active && !reuse ? m.symbol : undefined, active && !reuse ? levels : null);
  const o = (reuse ? shared : own)?.outcomes;
  if (!levels || !active) return null;
  const p = geoChance(m.mark, levels, "up");
  if (!Number.isFinite(p)) return null;
  const c = o ? outcomeCopy(10, o) : null;
  return (
    <Link
      href={`/m/${m.symbol}?u=${levels.upper}&l=${levels.lower}&s=10`}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
      aria-label={`${m.symbol}: ${level(levels.upper)} before ${level(levels.lower)}? ${pct(p)} chance${o ? `. $10: ${outcomeLine(10, o)}, ${c?.back ?? ""}` : ""}`}
            className="flex h-12 items-center gap-2 pr-10 transition-opacity hover:opacity-80"
    >
      <span className="text-[13px] font-semibold leading-4 text-on-night">{m.symbol}</span>
      <span className="num text-[13px] leading-4 text-on-night-2">
        {level(levels.upper)} <span className="font-serif text-[14px] italic">before</span> {level(levels.lower)}?
      </span>
      <span className="num text-[12px] font-medium leading-[15px] text-up-night">{pct(p)}</span>
      {c ? (
        <span className="num flex flex-col whitespace-nowrap text-on-night-2">
          <span className="text-[12px] leading-[15px]">
            If right <span className="text-up-night">{c.right}</span> · If wrong <span className="text-down-night">{c.wrong}</span>
          </span>
          <span className="text-[11px] leading-[14px] opacity-80">{c.back}</span>
        </span>
      ) : null}
    </Link>
  );
}

/** 48 × 16 spark (scripts/phoenix-spark.js: line 1.2 px on-night-2, 8 % padding, 6 px now-dot). */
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
        stroke="var(--c-on-night-2)"
        strokeWidth="1.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {last ? <circle cx={last[0]} cy={last[1]} r="3" fill="var(--c-on-night-2)" /> : null}
    </svg>
  );
}
