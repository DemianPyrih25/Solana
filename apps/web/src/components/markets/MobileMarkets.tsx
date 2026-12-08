"use client";

import { MarketCardSkeleton, Shimmer } from "@/components/skeleton/Skeletons";
import Link from "next/link";
import { useMemo } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, pctSigned, price, usd } from "@/lib/format";
import { chance, type Levels } from "@/lib/levels";
import { useSession } from "@/lib/session/SessionProvider";
import { Grain } from "../ui/Grain";
import { ArrowUpRight, Wallet } from "../ui/icons";
import { OutcomeLine } from "../ui/Outcome";
import { WhyChanceButton } from "../ui/WhyChanceButton";
import { LevelLine, Pending, RangeTrack } from "./charts";
import { betHref, Dot, spanWords, useWeekCloses } from "./FeaturedMarket";
import { chanceOf, changeTone, fieldLevel, levelRange } from "./market-utils";
import { useQuestionLevels } from "./use-anchors";
import { useCoinFlipLevels } from "./OpenBetsStrip";
import { useFrozenOrder } from "./use-frozen-order";
import { useTenDollarQuote } from "./use-shared-quote";

/**
 * M3 Markets (egGbx), below md: greeting + "Markets" + balance pill, asset chips, the featured
 * card (150 px level field over a paper body), then "Open questions" cards sorted by chance.
 */
export function MobileMarkets({
  markets,
  featured,
  featuredQuote,
  selected,
  onSelect,
  hello,
  balance,
  connected,
  loading,
  failed,
  onRetry,
  onWhy,
  starters = [],
}: {
  markets: readonly MarketSummary[];
  featured: MarketSummary | undefined;
  featuredQuote: Quote | undefined;
  selected: string | null;
  onSelect: (symbol: string | null) => void;
  hello: string;
  balance: number | null;
  connected: boolean;
  loading: boolean;
  /** The list request failed and there is nothing to show. */
  failed: boolean;
  onRetry: () => void;
  onWhy: (market: MarketSummary, levels: Levels) => void;
  /** "Start with one of these — closest to a coin flip" (user fix #15), before the first bet; empty hides it. */
  starters?: readonly MarketSummary[];
}) {
  const { anchorOf } = useQuestionLevels();
  // "by chance", ranked once per visit (and when the featured coin changes), not on every refresh.
  const featuredSymbol = featured?.symbol;
  const rest = useFrozenOrder(
    markets,
    (m) => m.symbol,
    (xs) => xs.filter((m) => m.symbol !== featuredSymbol).sort((a, b) => (chanceOf(b, anchorOf(b)) || 0) - (chanceOf(a, anchorOf(a)) || 0)),
    featuredSymbol ?? "",
  );
  return (
    // M3 Markets Content: padding 8/20/24 under the 62 px status bar; on a phone that bar is the
    // OS's (safe-area inset), so the greeting sits just under it, 24 px down in a plain browser.
    <div className="flex flex-col gap-6 px-5 pb-6 pt-[max(24px,calc(env(safe-area-inset-top)+8px))] md:hidden">
      <header className="flex items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-[14px] leading-[17px] text-ink-3">{hello}</p>
          <h1 className="font-display text-[36px] leading-[1.05] tracking-[-1.1px] text-ink">Markets</h1>
        </div>
        <BalancePill connected={connected} balance={balance} />
      </header>

      {failed ? (
        // Same notice as the desktop list (04): nothing to show yet, so say why and offer a retry.
        <div role="alert" className="flex flex-col gap-3 rounded-card border border-line bg-card p-[18px]">
          <p className="font-display text-[22px] leading-[1.15] tracking-[-0.4px] text-ink">Prices are unavailable right now</p>
          <p className="text-[14px] leading-[1.5] text-ink-2">Betting is paused until Phoenix prices are back. We retry every few seconds.</p>
          <button type="button" className="btn btn-secondary btn-compact self-start" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]" role="group" aria-label="Pick a market">
            <button type="button" className="chip shrink-0 !px-4 !py-[9px]" aria-pressed={selected === null} onClick={() => onSelect(null)}>
              All
            </button>
            {markets.map((m) => (
              <button key={m.symbol} type="button" className="chip shrink-0 !px-4 !py-[9px]" aria-pressed={selected === m.symbol} onClick={() => onSelect(m.symbol)}>
                {m.symbol}
              </button>
            ))}
          </div>

          {featured ? <FeaturedCard market={featured} quote={featuredQuote} onWhy={onWhy} /> : <Shimmer className="h-[364px] rounded-card" />}

          {starters.length > 0 ? <Starters markets={starters} onWhy={onWhy} /> : null}

          <div className="flex items-center justify-between pt-2">
            <h2 className="font-display text-[22px] leading-none tracking-[-0.5px] text-ink">Open questions</h2>
            <span className="text-[12px] leading-[15px] text-ink-3">by chance</span>
          </div>
          {rest.map((m) => (
            <QuestionCard key={m.symbol} market={m} onWhy={onWhy} />
          ))}
          {loading || markets.length === 0 ? [0, 1].map((i) => <MarketCardSkeleton key={i} className="h-[220px]" />) : null}
        </>
      )}
    </div>
  );
}

function QuestionLine({ symbol, levels, size }: { symbol: string; levels: Levels; size: 36 | 30 }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[13px] leading-4 text-ink-3">Will {symbol} hit</p>
      <p className="flex items-end gap-2 font-display leading-none tracking-[-0.9px]" style={{ fontSize: size }}>
        {/* Mono prices run wider than the old serif: a touch tighter so "$1,600 before $1,350?" still fits the 390 card. */}
        <span className="num tracking-[-0.07em] text-up">{level(levels.upper)}</span>
        <span className="before-word">before</span>
        <span className="text-down">
          <span className="num tracking-[-0.07em]">{level(levels.lower)}</span>?
        </span>
      </p>
    </div>
  );
}

/** Chart box inside the 150 px field (BaKS1: y 10, 140 tall). */
const BOX = { top: 10, height: 140 } as const;
/** The line's lowest point stays this far above the field's bottom edge: above the badge (14 + 26 px). */
const BOTTOM_CLEAR = 44;

function FeaturedCard({ market, quote, onWhy }: { market: MarketSummary; quote: Quote | undefined; onWhy: (market: MarketSummary, levels: Levels) => void }) {
  const { headlineOf } = useQuestionLevels();
  const head = headlineOf(market);
  const levels = useMemo(() => ({ upper: head.upper, lower: head.lower }), [head.upper, head.lower]);
  const p = chance(market.mark, levels, "up");
  const { values, span } = useWeekCloses(market);
  const range = useMemo(() => {
    if (values.length < 2) return { lo: levels.lower * 0.9, hi: levels.upper * 1.07 };
    const r = levelRange(values, levels, 5 / 12, 0.5);
    // The mockup's line stays inside the field: when a dip widens the range down to the box's
    // bottom, open it further so the low sits BOTTOM_CLEAR above the edge (above the badge).
    const min = Math.min(...values);
    const yMin = BOX.top + ((r.hi - min) / (r.hi - r.lo)) * BOX.height;
    const limit = 150 - BOTTOM_CLEAR;
    if (yMin <= limit) return r;
    // Solve for lo so that min maps to `limit`.
    const k = (limit - BOX.top) / BOX.height;
    return { lo: r.hi - (r.hi - min) / k, hi: r.hi };
  }, [values, levels]);
  const uniforms = useMemo(
    () => ({ u_target: fieldLevel(levels.upper, range, BOX, 150), u_floor: fieldLevel(levels.lower, range, BOX, 150) }),
    [levels, range],
  );
  const yPx = (v: number) => BOX.top + ((range.hi - v) / (range.hi - range.lo)) * BOX.height;
  const o = quote?.outcomes;
  const href = betHref(market.symbol, levels);
  return (
    <article className="overflow-hidden rounded-card border border-line bg-card">
      <div className="relative isolate h-[150px] overflow-hidden border-b border-line">
        <Grain fill="mMarkets.levelField" layer uniforms={uniforms} />
        <LevelLine
          values={values}
          lo={range.lo}
          hi={range.hi}
          nowAt={0.86}
          lineWidth={1.25}
          area
          dotSize="lg"
          className="absolute inset-x-0 bottom-0 top-[10px]"
          label={`${market.symbol} price, ${spanWords(span)}`}
        />
        <span className="absolute right-3.5 font-mono text-[11px] font-medium leading-[14px] text-up-text" style={{ top: yPx(levels.upper) - 16 }}>
          {level(levels.upper)}
        </span>
        <span className="absolute right-3.5 font-mono text-[11px] font-medium leading-[14px] text-down-text" style={{ top: yPx(levels.lower) - 16 }}>
          {level(levels.lower)}
        </span>
        <span className="absolute bottom-[14px] left-3.5 inline-flex items-center gap-1.5 rounded-md border border-line bg-glass px-[9px] py-[5px] font-mono text-[11px] leading-[14px] text-ink">
          <Dot /> Featured · Phoenix {market.symbol}-PERP
        </span>
      </div>
      <div className="flex flex-col gap-4 p-[18px]">
        <div className="flex items-center justify-between text-[12px] leading-[15px]">
          <span className="whitespace-pre text-ink-2">
            {market.symbol}  <span className="num">{price(market.mark, market.tick)}</span> · live
          </span>
          <span className={changeTone(market.change24h)}>
            <span className="num">{pctSigned(market.change24h, 2)}</span> 24h
          </span>
        </div>
        <QuestionLine symbol={market.symbol} levels={levels} size={36} />
        <RangeTrack progress={p} label={`${pct(p)} chance ${level(levels.upper)} comes first`} />
        <div className="flex flex-col gap-1">
          <p className="text-[13px] leading-4 text-ink-2">
            <span className="num">{pct(p)}</span> chance
          </p>
          <OutcomeLine stake={10} outcomes={o} pending={<Pending width={44} />} />
        </div>
        <div className="flex items-center justify-between gap-3 pt-1">
          <WhyChanceButton chance={p} onClick={() => onWhy(market, levels)} />
          <Link href={href} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-ink text-on-ink" aria-label={`Bet on ${market.symbol}: ${level(levels.upper)} before ${level(levels.lower)}`}>
            <ArrowUpRight size={18} />
          </Link>
        </div>
      </div>
    </article>
  );
}

function QuestionCard({ market, onWhy }: { market: MarketSummary; onWhy: (market: MarketSummary, levels: Levels) => void }) {
  const levels = useQuestionLevels().headlineOf(market);
  const p = chance(market.mark, levels, "up");
  const o = useTenDollarQuote(market.symbol, levels)?.outcomes;
  return (
    <article className="flex flex-col gap-4 rounded-card border border-line bg-card p-[18px]">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-[9px]">
          <span aria-hidden="true" className="inline-flex size-[22px] items-center justify-center rounded-full bg-ink font-display text-[12px] leading-none text-on-ink">
            {coinGlyph(market.symbol)}
          </span>
          <span className="text-[14px] font-semibold leading-[17px] text-ink">{market.symbol}</span>
          <span className="num text-[14px] leading-[17px] text-ink-2">{price(market.mark, market.tick)}</span>
        </span>
        <span className={`num text-[12px] leading-[15px] ${changeTone(market.change24h)}`}>{pctSigned(market.change24h, 2)}</span>
      </div>
      <QuestionLine symbol={market.symbol} levels={levels} size={30} />
      <RangeTrack progress={p} label={`${pct(p)} chance ${level(levels.upper)} comes first`} />
      <div className="flex items-center justify-between gap-3 border-t border-line pt-3.5">
        <div className="flex flex-col items-start gap-[3px]">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => onWhy(market, levels)}
            className="border-b border-ink-3 pb-px text-[14px] font-semibold leading-[17px] text-ink transition-colors hover:border-ink"
            aria-label={`${pct(p)} chance. Why ${pct(p)}?`}
          >
            <span className="num">{pct(p)}</span> chance
          </button>
          <OutcomeLine stake={10} outcomes={o} pending={<Pending width={42} />} />
        </div>
        <Link
          href={betHref(market.symbol, levels)}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line-2 text-ink"
          aria-label={`Bet on ${market.symbol}: ${level(levels.upper)} before ${level(levels.lower)}`}
        >
          <ArrowUpRight size={16} />
        </Link>
      </div>
    </article>
  );
}

/**
 * Phone version of the desktop "Start with one of these" strip (user fix #15): the three markets
 * closest to a coin flip, levels worked out from the live price (useCoinFlipLevels, ≈ 50 %), as a
 * swipeable row of compact cards, each one tap from a $10 ticket.
 */
function Starters({ markets, onWhy }: { markets: readonly MarketSummary[]; onWhy: (market: MarketSummary, levels: Levels) => void }) {
  return (
    <section aria-labelledby="m-starters" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 pt-2">
        <h2 id="m-starters" className="font-display text-[22px] leading-none tracking-[-0.5px] text-ink">
          Start with one of these
        </h2>
        <p className="text-[12px] leading-[15px] text-ink-3">closest to a coin flip · <span className="num">$10</span> each · no bets yet</p>
      </div>
      <ul className="-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
        {markets.slice(0, 3).map((m) => (
          <StarterCard key={m.symbol} market={m} onWhy={onWhy} />
        ))}
      </ul>
    </section>
  );
}

function StarterCard({ market, onWhy }: { market: MarketSummary; onWhy: (market: MarketSummary, levels: Levels) => void }) {
  const l = useCoinFlipLevels(market);
  const p = chance(market.mark, l, "up");
  // Live chance in: the amounts are asked again as soon as the chance drifts (never a quote behind).
  const o = useTenDollarQuote(market.symbol, l, p)?.outcomes;
  return (
    <li className="flex w-[85%] max-w-[320px] shrink-0 snap-start flex-col gap-3.5 rounded-card border border-line bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-[9px]">
          <span aria-hidden="true" className="inline-flex size-[22px] items-center justify-center rounded-full bg-ink font-display text-[12px] leading-none text-on-ink">
            {coinGlyph(market.symbol)}
          </span>
          <span className="text-[14px] font-semibold leading-[17px] text-ink">{market.symbol}</span>
          <span className="num text-[13px] leading-4 text-ink-2">{price(market.mark, market.tick)}</span>
        </span>
        <span className="text-[11px] font-medium uppercase leading-[14px] tracking-[0.06em] text-ink-3">Suggested</span>
      </div>
      <p className="flex items-end gap-1.5 font-display text-[24px] leading-none tracking-[-0.6px]">
        <span className="num text-up">{level(l.upper)}</span>
        <span className="before-word">before</span>
        <span className="text-down">
          <span className="num">{level(l.lower)}</span>?
        </span>
      </p>
      <RangeTrack progress={p} label={`${pct(p)} chance ${level(l.upper)} comes first`} />
      <div className="flex flex-col items-start gap-1">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => onWhy(market, l)}
          className="border-b border-ink-3 pb-px text-[14px] font-semibold leading-[17px] text-ink transition-colors hover:border-ink"
          aria-label={`${pct(p)} chance. Why ${pct(p)}?`}
        >
          <span className="num">{pct(p)}</span> chance
        </button>
        <OutcomeLine stake={10} outcomes={o} pending={<Pending width={40} />} wrap />
      </div>
      <Link href={betHref(market.symbol, l)} className="btn btn-secondary btn-compact mt-auto self-start">
        <span>
          Bet <span className="num">$10</span>
        </span>
      </Link>
    </li>
  );
}

/** The coin badge's mark: the currency sign where one is common (M3's BTC "₿"), else the initial. */
function coinGlyph(symbol: string): string {
  return symbol === "BTC" ? "\u20BF" : symbol.slice(0, 1);
}

/**
 * M3 balance pill, session-aware (user fix #4): wallet → Before balance; demo → demo balance marked
 * "Demo"; neither → "Connect wallet" (the same gate as the header). Placeholder while resolving.
 */
function BalancePill({ connected, balance }: { connected: boolean; balance: number | null }) {
  const session = useSession();
  if (!session.ready) return <span aria-hidden="true" className="h-[37px] w-[120px] rounded-full bg-ink-a1" />;
  if (session.kind === "demo" || (session.kind === "wallet" && connected)) {
    const demo = session.kind === "demo";
    const value = demo ? session.balance : balance;
    return (
      <Link href="/profile" className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3.5 py-[9px]">
        <Wallet size={15} className="text-ink-2" />
        <span className="num text-[14px] leading-[17px] text-ink">{value !== null ? usd(value) : "…"}</span>
        {demo ? <span className="text-[13px] font-medium leading-4 text-ink-2">Demo</span> : null}
        <span className="sr-only">{demo ? "demo balance (no real money)" : "Before balance"}</span>
      </Link>
    );
  }
  return (
    // Same action and words as the desktop header's "Connect wallet".
    <button type="button" aria-haspopup="dialog" className="btn btn-paper btn-compact" onClick={() => void session.connectWallet()}>
      Connect wallet
    </button>
  );
}
