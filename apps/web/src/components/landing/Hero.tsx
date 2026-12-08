"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, ViewTransition, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, pctSigned, price } from "@/lib/format";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { useQuote } from "@/lib/hooks/use-quote";
import { outcomeCopy } from "@/lib/outcomes";
import { chance as geoChance, constrainLevel, snap, type Levels } from "@/lib/levels";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { BetCard, BetCardBody, BetCardHead, BetQuestion, LiveLabel, Stat, StatRow } from "../ui/BetCard";
import { Grain } from "../ui/Grain";
import { Logo } from "../ui/Logo";
import { PhoneMenu } from "../chrome/Header";
import { WhyChanceTrigger } from "../why";
import { FeedDot, type Feed } from "./feed";
import { GripHorizontal } from "./icons";
import s from "./landing.module.css";
import { LevelChart, pinnedScale, yFrac, type ChartStatus, type Scale } from "./LevelChart";
import { RollingNumber, useGlide, useSpring } from "./motion";

/*
 * 01 Home — Hero (design.pen I3lKgM / dark Puwsx) and, below md, M1 Cover (VZupw).
 *
 * Desktop: 1440 × 920 "Level Field" shader behind everything; headline + side copy at y 118; the
 * live SOL chart (Phoenix mark, 1h, last 7 days) fills y 430–900 with its "now" at 66 % of the
 * width; target and floor handles sit on the chart's left edge; the Bet Card (kh56F) floats at the
 * right. The levels are pinned where the mockup draws them ($70 at 23 % and $58 at 69 % of the
 * chart), and the shader's level lines are fed the same heights, so they line up exactly.
 */

/** Level heights of the hero chart (script inputs lo 50 / hi 76 over 470 px: $70 → 108.5, $58 → 325.4). */
const HERO_PIN = { top: 108.46 / 470, bottom: 325.38 / 470 };
/** M1 Cover chart (lo 52 / hi 75 over 282 px). */
const COVER_PIN = { top: 61.3 / 282, bottom: 208.4 / 282 };
const STAKE = 10;

export interface HeroProps {
  readonly sol: MarketSummary | undefined;
  /** 1h Phoenix mark closes, last 7 days (oldest first). */
  readonly closes: readonly number[];
  /** Round headline levels for SOL ("$70 before $58"). */
  readonly levels: Levels | undefined;
  /** Candle/markets fetch state: a quiet status chip shows while loading (after a beat) or retrying. */
  readonly chart?: ChartStatus;
  /** The shared $10 "target first" quote on `levels` (Landing); the card asks for its own only after a drag. */
  readonly quote?: Quote | undefined;
  /** Live-data state: the card pauses (no numbers, no bet button) while Phoenix is offline. */
  readonly feed?: Feed;
  readonly onRetry?: () => void;
}

/**
 * Chart values: the hourly closes with the live mark as the last point. If the history can't be
 * fetched, the live mark alone still places the now-dot, handles and live chip (no invented line).
 */
function chartValues(closes: readonly number[], mark: number | undefined, chart: ChartStatus | undefined): readonly number[] {
  if (closes.length > 1 && mark) return [...closes.slice(0, -1), mark];
  if (chart === "failed" && mark) return [mark];
  return closes;
}

/** Shown in the chart band while SOL's history loads (after 900 ms) or while Phoenix is retried. */
function ChartNote({ chart, className = "" }: { chart: ChartStatus | undefined; className?: string }) {
  if (!chart || chart === "ready") return null;
  const failed = chart === "failed";
  return (
    <span
      role="status"
      className={`live-chip absolute z-[1] ${s.fadeIn} ${className}`}
      style={{ "--d": failed ? "0ms" : "900ms" } as CSSProperties}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${failed ? "bg-down" : "bg-ink-3"} ${s.breathe}`} />
      {failed ? "Phoenix isn’t answering · retrying" : "Loading SOL prices from Phoenix…"}
    </span>
  );
}

export function Hero(props: HeroProps) {
  return (
    <>
      <DesktopHero {...props} />
      <MobileCover {...props} />
    </>
  );
}

/* ------------------------------------------------------------------------------------------ */

/** The level lines' sweep (shader u_start): hidden past the right edge, then drawn in right → left. */
const LINES_HIDDEN = 1.2;
/** Until the lines come in, the still under the canvas is the hero poster with its two lines painted out. */
const NO_LINES_POSTER = {
  "--grain-pl": 'url("/art/posters/home.hero-nolines-light.webp")',
  "--grain-pd": 'url("/art/posters/home.hero-nolines-dark.webp")',
} as CSSProperties;

function DesktopHero({ sol, closes, levels, chart, quote, feed = "live", onRetry }: HeroProps) {
  const mark = sol?.mark;
  const tick = sol?.tick ?? 0.01;
  // Handles snap to $0.50 on release (01b); drag in fine steps.
  const dragStep = sol?.niceStep ?? 0.1;
  const releaseStep = dragStep * 5;

  const [custom, setCustom] = useState<Levels | null>(null);
  const [frozen, setFrozen] = useState<Scale | null>(null);
  const [dragging, setDragging] = useState<"upper" | "lower" | null>(null);
  const [dragY, setDragY] = useState<number | null>(null);
  const shown = custom ?? levels ?? null;

  const values = useMemo(() => chartValues(closes, mark, chart), [closes, mark, chart]);
  const fitted = useMemo(
    () => (levels && values.length > 0 ? pinnedScale(values, levels.upper, levels.lower, HERO_PIN.top, HERO_PIN.bottom) : null),
    [levels, values],
  );
  const scale = frozen ?? fitted;

  // Stage geometry, for the shader's level lines (fractions of the whole hero, from the bottom).
  const heroRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState({ hero: 920, top: 430, h: 470, w: 1328 });
  useLayoutEffect(() => {
    const hero = heroRef.current;
    const stage = stageRef.current;
    if (!hero || !stage) return;
    const measure = () => {
      const next = {
        hero: hero.offsetHeight,
        top: stage.offsetTop,
        h: stage.offsetHeight,
        w: stage.offsetWidth,
      };
      setGeo((g) => (g.hero === next.hero && g.top === next.top && g.h === next.h && g.w === next.w ? g : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(hero);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  const yOf = (p: number | undefined) => (p !== undefined && scale ? yFrac(p, scale) * geo.h : Number.NaN);
  const targetYU = dragging === "upper" && dragY !== null ? dragY : yOf(shown?.upper);
  const targetYL = dragging === "lower" && dragY !== null ? dragY : yOf(shown?.lower);
  const yU = useSpring(targetYU);
  const yL = useSpring(targetYL);

  // 01b step 4 (1300–2200 ms): the level lines come in with the card and handles, not on the first
  // frame. The field shader shows its lines right of u_start, so u_start glides from past the right
  // edge to 0 over 900 ms (soft 16 % edge). Reduced motion: there from the start.
  const reduced = usePrefersReducedMotion();
  const [linesOn, setLinesOn] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setLinesOn(true), reduced ? 0 : 1300);
    return () => window.clearTimeout(t);
  }, [reduced]);
  const sweep = useGlide(linesOn ? 0 : LINES_HIDDEN, { duration: 900, from: LINES_HIDDEN });
  const uStart = Number.isFinite(sweep) ? Math.max(0, sweep) : LINES_HIDDEN;

  const uniforms = useMemo<Record<string, number>>(() => {
    if (!Number.isFinite(yU) || !Number.isFinite(yL) || !geo.hero) return { u_start: uStart } as Record<string, number>;
    return {
      u_target: 1 - (geo.top + yU) / geo.hero,
      u_floor: 1 - (geo.top + yL) / geo.hero,
      u_start: uStart,
    };
  }, [yU, yL, geo, uStart]);

  // The now-dot sits 72 px left of the card on wide screens (mockup: 66 % of 1328).
  const wide = geo.w >= 900;
  const nowAt = wide ? Math.min(0.66, (geo.w - 380 - 72) / geo.w) : 0.86;
  const [now, setNow] = useState<{ x: number; y: number } | null>(null);
  const onNow = useCallback((x: number, y: number) => setNow({ x, y }), []);

  // Quote for whatever the card shows ($10 on "target first"): the shared one on the headline
  // levels, its own only once the prices have been dragged or tried.
  const own = useQuote(
    custom
      ? {
          symbol: "SOL",
          direction: "up",
          upper: custom.upper,
          lower: custom.lower,
          stake: STAKE,
        }
      : null,
  );
  const cardQuote = custom ? own.data : quote;

  // "Why X%?" → "Try other prices" → back to the bet: the card takes the tried prices.
  const usePrices = useCallback((lv: Levels) => {
    setFrozen(null);
    setCustom(lv);
  }, []);

  // Dragging: follow the pointer, keep the scale still, snap to $0.50 on release.
  const startDrag = (which: "upper" | "lower", e: PointerEvent<HTMLButtonElement>) => {
    if (!scale || !mark || !shown) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setFrozen(scale);
    setDragging(which);
    setDragY(yOf(which === "upper" ? shown.upper : shown.lower));
  };
  const moveDrag = (which: "upper" | "lower", e: PointerEvent<HTMLButtonElement>) => {
    if (dragging !== which || !scale || !mark || !shown || !stageRef.current) return;
    const r = stageRef.current.getBoundingClientRect();
    const y = Math.min(r.height - 6, Math.max(6, e.clientY - r.top));
    const raw = scale.hi - (y / r.height) * (scale.hi - scale.lo);
    const p = constrainLevel(which, raw, mark, dragStep);
    setDragY(yFrac(p, scale) * r.height);
    setCustom(which === "upper" ? { upper: p, lower: shown.lower } : { upper: shown.upper, lower: p });
  };
  const endDrag = (which: "upper" | "lower") => {
    if (dragging !== which || !mark || !shown) return;
    const p = constrainLevel(which, snap(which === "upper" ? shown.upper : shown.lower, releaseStep), mark, dragStep);
    setCustom(which === "upper" ? { upper: p, lower: shown.lower } : { upper: shown.upper, lower: p });
    setDragging(null);
    setDragY(null);
  };
  const onKey = (which: "upper" | "lower", e: KeyboardEvent<HTMLButtonElement>) => {
    if (!mark || !shown || !scale) return;
    const dir = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    setFrozen(scale);
    const cur = which === "upper" ? shown.upper : shown.lower;
    const p = constrainLevel(which, cur + dir * (e.shiftKey ? releaseStep * 2 : releaseStep), mark, dragStep);
    setCustom(which === "upper" ? { upper: p, lower: shown.lower } : { upper: shown.upper, lower: p });
  };

  const handle = (which: "upper" | "lower") => {
    const lv = which === "upper" ? shown?.upper : shown?.lower;
    const y = which === "upper" ? yU : yL;
    if (lv === undefined || !mark || !Number.isFinite(y)) return null;
    const name = which === "upper" ? "Target" : "Floor";
    return (
      <button
        type="button"
        role="slider"
        aria-label={`${name} price`}
        aria-valuenow={lv}
        aria-valuetext={`${name} ${price(lv, tick)}, ${pctSigned((lv - mark) / mark)} from now`}
        aria-orientation="vertical"
        data-level={which === "upper" ? "target" : "floor"}
        className={`level-handle absolute left-0 z-10 cursor-ns-resize touch-none select-none ${s.fadeIn}`}
        style={{ top: y - 13, "--d": "1300ms" } as CSSProperties}
        onPointerDown={(e) => startDrag(which, e)}
        onPointerMove={(e) => moveDrag(which, e)}
        onPointerUp={() => endDrag(which)}
        onPointerCancel={() => endDrag(which)}
        onKeyDown={(e) => onKey(which, e)}
      >
        <GripHorizontal size={14} />
        {`${name.toUpperCase()}  ${price(lv, tick)}  ${pctSigned((lv - mark) / mark)}`}
      </button>
    );
  };

  return (
    <section ref={heroRef} aria-labelledby="hero-title" className="relative isolate hidden overflow-hidden pb-5 md:flex md:flex-1 md:flex-col">
      {/* 01b "Page change": the Level Field is shared with /intro and /start (same name there), so its lines slide to the new levels. */}
      <ViewTransition name="level-field" share="level-field" default="none">
        <Grain fill="home.hero" layer uniforms={uniforms} {...(linesOn ? {} : { style: NO_LINES_POSTER })} />
      </ViewTransition>
      <div className="page flex w-full flex-1 flex-col pt-[102px]">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
          <div className="flex flex-col">
          <p className={`text-[13px] font-medium leading-[29px] text-ink-2 ${s.rise}`} style={{ "--d": "120ms" } as CSSProperties}>
            Price prediction markets on Solana
          </p>
          <h1 id="hero-title" className="t-display text-ink" aria-label="Call the price before it moves.">
            <span className={`block ${s.rise}`} style={{ "--d": "200ms" } as CSSProperties}>
              Call the price
            </span>
            <span className="flex items-end gap-[0.23em]">
              <span className={`before-word ${s.unblur}`} style={{ "--d": "290ms" } as CSSProperties}>
                before
              </span>
              <span className={s.rise} style={{ "--d": "290ms" } as CSSProperties}>
                it moves.
              </span>
            </span>
          </h1>
          </div>
          <div className={`flex w-full max-w-[400px] shrink-0 flex-col gap-6 pb-2 ${s.rise}`} style={{ "--d": "380ms" } as CSSProperties}>
            <p className="text-[17px] leading-[26px] text-ink-2">
              Pick a price above and a price below. If SOL touches the top one first, you win. Your stake is the most you can lose. Live prices from Phoenix.
            </p>
            <div className="flex items-center gap-3">
              <Link href="/markets" className="btn btn-primary btn-lg">
                Browse markets
              </Link>
              <Link href="/intro" className="btn btn-lg h-12 border border-line-2 px-[22px] py-0 text-ink hover:bg-ink-a1">
                How it works
              </Link>
            </div>
          </div>
        </div>

        <div ref={stageRef} className="relative mt-10 h-[420px] lg:mt-8 lg:h-auto lg:min-h-[440px] lg:flex-1">
          <LevelChart
            className="absolute inset-0"
            values={values}
            mark={mark}
            scale={scale}
            nowAt={nowAt}
            drawIn
            pulse
            onNow={onNow}
            label={mark ? `SOL mark price on Phoenix, hourly, last 7 days; now ${price(mark, tick)}` : undefined}
          />
          <ChartNote chart={chart} className="left-[calc(33%-120px)] top-[46%]" />
          {handle("upper")}
          {handle("lower")}
          {now && mark ? (
            // Below-left of the now-dot, ending 10 px before the dashed now-rule (mockup x 922 vs dot 932).
            <span
              className={`live-chip absolute z-[1] -translate-x-full ${s.fadeIn} ${wide ? "" : "hidden"}`}
              style={
                {
                  left: now.x - 10,
                  top: now.y + 26,
                  "--d": "1500ms",
                } as CSSProperties
              }
            >
              <FeedDot feed={feed} />
              <span>
                SOL{" "}
                <span key={mark} className={s.xfade}>
                  {price(mark, tick)}
                </span>{" "}
                · {feed === "stale" ? "last price" : "live price"}
              </span>
            </span>
          ) : null}
          <div
            className={`z-20 mx-auto mt-6 w-full max-w-[380px] lg:absolute lg:right-0 lg:top-0 lg:mt-0 ${s.cardIn}`}
            style={{ "--d": "1300ms" } as CSSProperties}
          >
            <HeroBetCard sol={sol} levels={shown} quote={cardQuote} feed={feed} onRetry={onRetry} onUsePrices={usePrices} />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */

/** Bet Card (kh56F): every number is the live /api/quote for $10 on the shown prices. */
function HeroBetCard({
  sol,
  levels,
  quote,
  feed,
  onRetry,
  onUsePrices,
}: {
  sol: MarketSummary | undefined;
  levels: Levels | null;
  quote: Quote | undefined;
  feed: Feed;
  onRetry: (() => void) | undefined;
  onUsePrices: (levels: Levels) => void;
}) {
  // Keep the last answer on screen while the next one is in flight.
  const [held, setHeld] = useState<Quote | undefined>(quote);
  if (quote && quote !== held) setHeld(quote);
  const q = quote ?? held;
  const reduced = usePrefersReducedMotion();
  // Odds roll in once the card has landed (1300 ms + a beat).
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setLanded(true), reduced ? 0 : 1500);
    return () => window.clearTimeout(t);
  }, [reduced]);

  const mark = sol?.mark;
  const tick = sol?.tick ?? 0.01;
  const U = levels?.upper;
  const L = levels?.lower;
  // One mark for the whole hero: the chance, the range track, the handles, the chart chip and the
  // card's price all read the live Phoenix mark of this render, so they always agree. The chance is
  // the engine's own formula (b / (a + b), packages/core) at that mark; the quote (refreshed every
  // 5 s on its own mark snapshot) supplies only the payouts.
  const p = mark && levels ? geoChance(mark, levels, "up") : Number.NaN;
  const fresh = !!q && !!levels && q.upper === levels.upper && q.lower === levels.lower;
  const c = fresh && q ? outcomeCopy(STAKE, q.outcomes) : null;
  // Normal motion: digits roll in from zero once the card lands. Reduced motion: values swap in
  // instantly (never a "00.0%" frame that reads like data).
  const show = (v: string | null) => (landed && v ? <RollingNumber value={v} start={!reduced} /> : "—");
  const href = levels ? `/m/SOL?u=${levels.upper}&l=${levels.lower}&s=${STAKE}` : "/m/SOL";

  const status =
    feed === "live" ? (
      <LiveLabel>Live</LiveLabel>
    ) : (
      <span className="inline-flex items-center gap-1.5 text-[12px] leading-[15px] text-ink-2">
        <FeedDot feed={feed} />
        {feed === "loading" ? "Connecting" : feed === "stale" ? "Last price · retrying" : "Retrying"}
      </span>
    );

  if (feed === "offline") {
    // Phoenix hasn't answered yet: no question, numbers or bet button, just what is going on.
    return (
      <BetCard className="w-full">
        <BetCardHead symbol="SOL" price="" right={status} />
        <BetCardBody>
          <div role="status" className="flex flex-col gap-2.5">
            <p className="font-serif text-[30px] leading-[34px] tracking-[-0.6px] text-ink">Prices are paused.</p>
            <p className="text-[14px] leading-[22px] text-ink-2">
              Phoenix isn’t answering right now, so nothing can be priced. We retry every few seconds and the odds come back on their own.
            </p>
          </div>
          <div className="flex items-center gap-3 border-t border-line pt-[18px]">
            {onRetry ? (
              <button type="button" onClick={onRetry} className="btn btn-compact border border-line-2 px-4 text-ink hover:bg-ink-a1">
                Try again now
              </button>
            ) : null}
            <Link href="/faq" className="text-[13px] leading-4 text-ink-2 underline decoration-line-2 underline-offset-4 hover:text-ink">
              How odds work
            </Link>
          </div>
        </BetCardBody>
      </BetCard>
    );
  }

  return (
    <BetCard className="w-full">
      <BetCardHead
        symbol="SOL"
        price={
          <span key={mark} className={s.xfade}>
            {mark ? price(mark, tick) : "—"}
          </span>
        }
        right={status}
      />
      <BetCardBody>
        <div aria-live="polite">
          <BetQuestion eyebrow="Will SOL hit" target={U ? level(U) : "—"} floor={L ? level(L) : "—"} />
        </div>
        <RangeTrack mark={mark} levels={levels} />
        <StatRow>
          <Stat label="Chance" figure="serif" value={show(Number.isFinite(p) ? pct(p) : null)} />
          <Stat label="Stake" value={`$${STAKE}`} />
          <Stat label="If right" tone="up" value={show(c ? c.right : null)} />
          <Stat label="If wrong" tone="down" value={show(c ? c.wrong : null)} />
        </StatRow>
        {/* The "get back" amounts as the secondary line, as on every card. */}
        <p className="t-payout num -mt-2">{c ? c.back.replace(/^get/, "Get") : " "}</p>
        <Link href={href} className="btn btn-primary btn-block w-full">
          Bet ${STAKE} on {U ? level(U) : "the target"} first
        </Link>
        {Number.isFinite(p) && levels ? (
          <WhyChanceTrigger
            symbol="SOL"
            direction="up"
            upper={levels.upper}
            lower={levels.lower}
            stake={STAKE}
            chance={p}
            mark={mark}
            tick={tick}
            quote={fresh ? q : undefined}
            onUsePrices={onUsePrices}
            ctaHref={href}
            ctaLabel={`Bet $${STAKE} on ${level(levels.upper)} first`}
          />
        ) : (
          <span className="h-11" aria-hidden="true" />
        )}
      </BetCardBody>
    </BetCard>
  );
}

/** Range track: clay floor → now, sage now → target, a 14 px paper dot with a 2 px ink ring at now. */
function RangeTrack({ mark, levels }: { mark: number | undefined; levels: Levels | null }) {
  const p = mark && levels ? Math.min(1, Math.max(0, (mark - levels.lower) / (levels.upper - levels.lower))) : 0.32;
  const at = `${(p * 100).toFixed(2)}%`;
  return (
    <div className="flex flex-col gap-2">
      <div className="relative h-[14px]" aria-hidden="true">
        <span className="absolute left-0 top-[6px] h-0.5 bg-down transition-[width] duration-500" style={{ width: at }} />
        <span className="absolute right-0 top-[6px] h-0.5 bg-up transition-[left] duration-500" style={{ left: at }} />
        <span
          className="absolute top-0 size-[14px] -translate-x-1/2 rounded-full border-2 border-ink bg-card transition-[left] duration-500"
          style={{ left: at }}
        />
      </div>
      <div className="t-mono-xs flex justify-between whitespace-pre">
        <span className="text-down-text">{mark && levels ? `${level(levels.lower)}  ${pctSigned((levels.lower - mark) / mark)}` : " "}</span>
        <span className="text-ink-3">{mark ? `now ${price(mark)}` : " "}</span>
        <span className="text-up-text">{mark && levels ? `${pctSigned((levels.upper - mark) / mark)}  ${level(levels.upper)}` : " "}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */

/** Someone who has connected a wallet or made a profile here before (read after hydration). */
const noop = () => () => {};
function useReturning(): boolean {
  return useSyncExternalStore(
    noop,
    () => {
      try {
        return !!(localStorage.getItem("before.wallet") || localStorage.getItem("before-profile"));
      } catch {
        return false;
      }
    },
    () => false,
  );
}

/**
 * M1 Cover level annotations: plain mono 11 on the grain field, as in the mockup. A soft paper-coloured
 * halo (text-shadow, no plate) keeps the words legible where the live line passes behind them.
 */
const KNOCKOUT =
  "absolute left-[26px] z-[1] font-mono text-[11px] leading-[13px] tracking-[0.3px] [text-shadow:0_0_2px_var(--c-canvas),0_0_5px_var(--c-canvas),0_0_9px_var(--c-canvas)]";

/** M1 Cover (VZupw): the whole first screen on phones. */
function MobileCover({ sol, closes, levels, chart, feed = "live" }: HeroProps) {
  const wallet = useWallet();
  const connected = wallet.status === "connected" && !!wallet.account;
  // Daily use: a returning player goes straight to the markets and their bets, not onboarding.
  const returning = useReturning() || connected;
  const mark = sol?.mark;
  const tick = sol?.tick ?? 0.01;
  const values = useMemo(() => chartValues(closes, mark, chart), [closes, mark, chart]);
  const scale = useMemo(
    () => (levels && values.length > 0 ? pinnedScale(values, levels.upper, levels.lower, COVER_PIN.top, COVER_PIN.bottom) : null),
    [levels, values],
  );

  const coverRef = useRef<HTMLElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState({ h: 844, top: 117, ch: 282 });
  useLayoutEffect(() => {
    const cover = coverRef.current;
    const chart = chartRef.current;
    if (!cover || !chart) return;
    const measure = () => {
      const next = {
        h: cover.offsetHeight,
        top: chart.offsetTop,
        ch: chart.offsetHeight,
      };
      setGeo((g) => (g.h === next.h && g.top === next.top && g.ch === next.ch ? g : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(cover);
    return () => ro.disconnect();
  }, []);
  const yU = levels && scale ? yFrac(levels.upper, scale) * geo.ch : Number.NaN;
  const yL = levels && scale ? yFrac(levels.lower, scale) * geo.ch : Number.NaN;
  const uniforms =
    Number.isFinite(yU) && Number.isFinite(yL)
      ? {
          u_target: 1 - (geo.top + yU) / geo.h,
          u_floor: 1 - (geo.top + yL) / geo.h,
        }
      : undefined;
  const p = mark && levels ? geoChance(mark, levels, "up") : Number.NaN;
  const [now, setNow] = useState<{ x: number; y: number } | null>(null);
  const onNow = useCallback((x: number, y: number) => setNow({ x, y }), []);

  return (
    <section ref={coverRef} aria-labelledby="cover-title" className="relative isolate flex min-h-[max(100svh,680px)] flex-col md:hidden">
      <Grain fill="mCover.levelField" layer {...(uniforms ? { uniforms } : {})} />
      {/* Cover top bar: logo · live pill · menu (the shared header only slides in below the cover). */}
      <div className="relative z-20 flex items-center justify-between gap-2 px-6 py-[14px]">
        <Logo />
        <div className="flex items-center gap-1.5">
          <span className="num inline-flex items-center gap-[7px] whitespace-nowrap rounded-full border border-line bg-glass px-3 py-2 text-[12px] leading-[14px] text-ink">
            <FeedDot feed={feed} />
            {mark ? `SOL ${price(mark, tick)} · ${feed === "stale" ? "last" : "live"}` : feed === "offline" ? "SOL · retrying" : "SOL · connecting"}
          </span>
          <PhoneMenu />
        </div>
      </div>

      {/* Chart band at the mockup's 117–399 px, so the poster's level lines already sit behind the handles on first paint. */}
      <div ref={chartRef} className="relative mt-[58px] h-[282px]">
        <LevelChart className="absolute inset-0" values={values} mark={mark} scale={scale} nowAt={0.86} lineWidth={1.5} drawIn pulse onNow={onNow} />
        <ChartNote chart={chart} className="left-1/2 top-[44%] -translate-x-1/2 whitespace-nowrap" />
        {levels && mark && Number.isFinite(yU) ? (
          <>
            <span
              className="absolute left-6 inline-flex items-center rounded-[5px] bg-up px-[9px] py-[5px] font-mono text-[11px] font-medium leading-[13px] tracking-[0.4px] text-on-ink"
              style={{ top: yU - 11.5 }}
            >
              TARGET {level(levels.upper)}
            </span>
            {/* Paper knock-out behind the annotations, so the live line never runs through the words. */}
            <span className={`${KNOCKOUT} text-up-text`} style={{ top: yU + 17 }}>
              {pctSigned((levels.upper - mark) / mark)} · {Number.isFinite(p) ? pct(p) : "—"} first
            </span>
            <span
              className="absolute left-6 inline-flex items-center rounded-[5px] bg-down px-[9px] py-[5px] font-mono text-[11px] font-medium leading-[13px] tracking-[0.4px] text-on-ink"
              style={{ top: yL - 11.5 }}
            >
              FLOOR {level(levels.lower)}
            </span>
            <span className={`${KNOCKOUT} text-down-text`} style={{ top: yL + 17 }}>
              {pctSigned((levels.lower - mark) / mark)} · {Number.isFinite(p) ? pct(1 - p) : "—"} first
            </span>
          </>
        ) : null}
        {now && mark ? (
          <span className="absolute font-mono text-[11px] font-medium leading-[13px] text-ink" style={{ left: Math.min(now.x + 10, 345), top: now.y - 21 }}>
            {price(mark, tick)}
          </span>
        ) : null}
      </div>

      <div className="flex-1" />

      <div className="flex flex-col gap-7 px-6 pb-[30px] pt-2.5">
        <div className="flex flex-col gap-4">
          <p className="text-[13px] font-medium leading-4 text-ink-2">Price prediction markets on Solana</p>
          <h1 id="cover-title" aria-label="Call the price before it moves." className="font-serif text-[54px] font-normal leading-[55px] tracking-[-1.7px] text-ink">
            <span className={`block ${s.rise}`} style={{ "--d": "200ms" } as CSSProperties}>
              Call the price
            </span>
            <span className="flex items-end gap-3">
              <span className={`before-word ${s.unblur}`} style={{ "--d": "290ms" } as CSSProperties}>
                before
              </span>
              <span className={s.rise} style={{ "--d": "290ms" } as CSSProperties}>
                it moves.
              </span>
            </span>
          </h1>
          <p className="text-[16px] leading-6 text-ink-2">
            Pick a price above and a price below. If SOL touches the top one first, you win. Your stake is the most you can lose.
          </p>
        </div>
        <div className="flex flex-col items-center gap-2.5">
          <Link href="/markets" className="btn btn-primary h-14 w-full text-[16px]">
            {returning ? "Browse markets" : "Get started"}
          </Link>
          {returning ? (
            <Link href="/bets" className="btn h-14 w-full border border-line-2 bg-glass-2 text-[16px] text-ink">
              My bets
            </Link>
          ) : (
            <Link href="/intro" className="btn h-14 w-full border border-line-2 bg-glass-2 text-[16px] text-ink">
              How it works
            </Link>
          )}
          <p className="text-[12px] leading-[15px] text-ink-3">18+ · Your stake is the most you can lose</p>
        </div>
      </div>
    </section>
  );
}
