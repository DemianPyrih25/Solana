"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, pctSigned, price } from "@/lib/format";
import { useTenDollarQuote } from "../markets/use-shared-quote";
import { chance as geoChance, headlineLevels, type Levels } from "@/lib/levels";
import { popularLevels, sameLevels, straddles } from "../markets/market-utils";
import { Grain } from "../ui/Grain";
import { OutcomeLine } from "../ui/Outcome";
import { WhyChanceTrigger } from "../why";
import { ArrowRight } from "./icons";
import s from "./landing.module.css";
import type { Feed } from "./feed";
import { RevealSection, Rv, useAnchoredLevels } from "./motion";
import { SectionHeader } from "./SectionHeader";

/**
 * 01 Home — Markets (PQUJz / dark iXEZz): on the canvas, 128 × 56 padding. Header with the
 * "Browse markets" pill, then a card per Phoenix market (3 per row, 20 px gaps): live question on
 * round levels, the 48 h spark with both levels dashed, the odds tug and the live $10 quote.
 */
export function MarketsSection({
  markets,
  shared,
  feed = "live",
  onRetry,
}: {
  markets: readonly MarketSummary[] | undefined;
  /** Landing's SOL quote on the headline levels: the SOL card reuses it instead of asking again. */
  shared?: Quote | undefined;
  feed?: Feed;
  onRetry?: () => void;
}) {
  const n = markets?.length ?? 0;
  return (
    <RevealSection aria-labelledby="markets-title">
      <div className="page flex flex-col gap-12 py-[72px] md:gap-14 md:py-[128px]">
        <SectionHeader
          id="markets-title"
          eyebrow="SOL, ETH and BTC · any price · any moment"
          title={
            <>
              Ask anything the
              <br />
              market can answer.
            </>
          }
          aside={
            <Link
              href="/markets"
              className="inline-flex items-center gap-2 rounded-full border border-line-2 px-5 py-3 text-[14px] leading-[17px] text-ink transition-colors hover:bg-ink-a1"
            >
              {n >= 6 ? `Browse ${n} markets` : "Browse all markets"} <ArrowRight size={16} />
            </Link>
          }
        />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {markets ? (
            markets.map((m, i) => (
              <Rv key={m.symbol} i={i + 2} className="h-full">
                <MarketCard market={m} shared={shared} />
              </Rv>
            ))
          ) : feed === "offline" ? (
            <div role="status" className="flex flex-col items-start gap-4 rounded-[14px] bg-card p-[26px] outline outline-1 -outline-offset-1 outline-line md:col-span-2 lg:col-span-3">
              <span className="flex items-center gap-2 text-[12px] leading-[15px] text-ink-2">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-down" />
                Retrying
              </span>
              <p className="font-serif text-[28px] leading-[32px] tracking-[-0.5px] text-ink">Markets are paused while Phoenix is unreachable.</p>
              <p className="max-w-[560px] text-[15px] leading-[23px] text-ink-2">
                Every question here is priced from Phoenix’s live mark. We retry every few seconds; the cards come back on their own.
              </p>
              {onRetry ? (
                <button type="button" onClick={onRetry} className="btn btn-compact border border-line-2 px-4 text-ink hover:bg-ink-a1">
                  Try again now
                </button>
              ) : null}
            </div>
          ) : (
            [0, 1, 2].map((i) => <div key={i} className="h-[378px] animate-pulse rounded-[14px] bg-card outline outline-1 -outline-offset-1 outline-line" />)
          )}
        </div>
        {/* The mockup shows two rows (6 markets). Phoenix lists fewer today, so the second row offers
            the same live markets at other levels instead of leaving the section short. */}
        {markets && n > 0 && n < 6 ? (
          <Rv i={n + 2}>
            <OtherLevels markets={markets} />
          </Rv>
        ) : null}
      </div>
    </RevealSection>
  );
}

/** Second row: two more level pairs per market (a closer and a wider one), chance at the live mark. */
function OtherLevels({ markets }: { markets: readonly MarketSummary[] }) {
  return (
    <section aria-labelledby="other-levels-title" className="flex flex-col gap-5 rounded-[14px] bg-card p-[26px] outline outline-1 -outline-offset-1 outline-line">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 id="other-levels-title" className="font-serif text-[24px] leading-[30px] tracking-[-0.4px] text-ink">
          Other levels
        </h3>
        <p className="text-[13px] leading-5 text-ink-3">Same live markets, closer or wider prices. More assets arrive as Phoenix lists them.</p>
      </div>
      <ul className="grid grid-cols-1 gap-x-5 gap-y-3 md:grid-cols-2 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none lg:grid-rows-2">
        {markets.map((m) => (
          <OtherPairs key={m.symbol} market={m} />
        ))}
      </ul>
    </section>
  );
}

/** Pairs worked out once and kept while the mark stays between them (no jumping links). */
function OtherPairs({ market }: { market: MarketSummary }) {
  const [anchor, setAnchor] = useState(market.mark);
  const pick = (at: number) => {
    const head = headlineLevels(at);
    return popularLevels(at).filter((l) => !sameLevels(l, head));
  };
  const pairs = pick(anchor);
  if (pairs.some((l) => !straddles(l, market.mark)) && anchor !== market.mark) setAnchor(market.mark);
  return (
    <>
      {pairs.map((l) => (
        <OtherPair key={`${l.upper}:${l.lower}`} market={market} levels={l} />
      ))}
    </>
  );
}

function OtherPair({ market, levels }: { market: MarketSummary; levels: Levels }) {
  const p = geoChance(market.mark, levels, "up");
  const paused = market.status !== "active";
  const U = level(levels.upper);
  const L = level(levels.lower);
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="w-11 shrink-0 text-[13px] font-semibold leading-4 text-ink">{market.symbol}</span>
        <span className="flex items-end gap-x-1.5 truncate font-serif text-[20px] leading-6 tracking-[-0.3px] text-ink">
          <span>{U}</span>
          <span className="before-word">before</span>
          <span>{L}?</span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <span className="t-figure num text-ink">{Number.isFinite(p) ? pct(p) : "—"}</span>
        {paused ? <span className="text-[13px] leading-4 text-ink-3">Paused</span> : <ArrowRight size={14} className={`text-ink-2 ${s.nudge}`} />}
      </span>
    </>
  );
  const row = "flex items-center justify-between gap-4 rounded-[10px] border border-line px-4 py-3";
  return (
    <li>
      {paused ? (
        <div className={row}>{body}</div>
      ) : (
        <Link
          href={`/m/${market.symbol}?u=${levels.upper}&l=${levels.lower}&s=10`}
          aria-label={`${market.symbol}: ${U} before ${L}? ${Number.isFinite(p) ? pct(p) : ""} chance of ${U} first`}
          className={`${row} ${s.otherRow} transition-colors hover:bg-ink-a1`}
        >
          {body}
        </Link>
      )}
    </li>
  );
}

function MarketCard({ market, shared }: { market: MarketSummary; shared: Quote | undefined }) {
  const levels = useAnchoredLevels(market.mark) ?? headlineLevels(market.mark);
  const reuse = !!shared && shared.symbol === market.symbol && shared.direction === "up" && shared.upper === levels.upper && shared.lower === levels.lower && shared.stake === 10;
  // The same shared quote cache the ticker reads, so a market's card and its ticker line agree.
  const q = useTenDollarQuote(reuse ? undefined : market.symbol, reuse ? null : levels);
  const own = q && q.upper === levels.upper && q.lower === levels.lower ? q : undefined;
  const quote = reuse ? shared : own;
  // The chance at the mark this card shows (engine formula b / (a + b)); the quote supplies payouts.
  const p = geoChance(market.mark, levels, "up");
  const href = `/m/${market.symbol}?u=${levels.upper}&l=${levels.lower}&s=10`;
  const paused = market.status !== "active";
  const up = market.change24h >= 0;
  const U = level(levels.upper);
  const L = level(levels.lower);

  return (
    <article className={`${s.marketCard} relative flex h-full flex-col gap-6 rounded-[14px] bg-card p-[26px]`}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-[9px]">
          <span
            aria-hidden="true"
            className="inline-flex size-6 items-center justify-center rounded-full bg-ink font-serif text-[13px] leading-none text-on-ink"
          >
            {market.symbol.slice(0, 1)}
          </span>
          <span className="text-[14px] font-semibold leading-[17px] text-ink">{market.symbol}</span>
          <span key={market.mark} className={`num text-[14px] leading-[17px] text-ink-3 ${s.xfade}`}>
            {price(market.mark, market.tick)}
          </span>
        </span>
        <span className={`num text-[14px] leading-[17px] ${up ? "text-up-text" : "text-down-text"}`}>{pctSigned(market.change24h, 1)}</span>
      </div>

      <h3 className="flex flex-wrap items-end gap-x-[9px] font-serif text-[34px] leading-[40px] tracking-[-1px] text-ink sm:text-[40px]">
        <span>{U}</span>
        <span className="before-word">before</span>
        <span>{L}?</span>
      </h3>

      <div className="flex flex-col gap-2">
        <Spark
          values={market.closes}
          target={levels.upper}
          floor={levels.lower}
          label={`${market.symbol} mark price, last 48 hours, with ${U} and ${L} dashed`}
        />
        <div className="flex justify-between text-[12px] leading-[15px] text-ink-3">
          <span>Live price · last 48h</span>
          <span className="hidden sm:inline">dashed = your two levels</span>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="num flex justify-between whitespace-pre text-[12px] leading-[15px]">
          <span className="text-up-text">{`${U} first  ${Number.isFinite(p) ? pct(p) : "—"}`}</span>
          <span className="text-down-text">{`${Number.isFinite(p) ? pct(1 - p) : "—"}  ${L} first`}</span>
        </div>
        <Grain fill="home.oddsBar" className="h-2.5 w-full rounded-[5px]" {...(Number.isFinite(p) ? { uniforms: { u_chance: p } } : {})} />
      </div>

      <div className="mt-auto flex flex-col border-t border-line pt-[18px]">
        <div className="flex items-center justify-between gap-3">
          {/* Both engine amounts always show, profit / loss first and "get back" under it (as on the ticket). */}
          <span className="t-payout flex min-w-0 items-center gap-1">
            {Number.isFinite(p) ? (
              <WhyChanceTrigger
                symbol={market.symbol}
                direction="up"
                upper={levels.upper}
                lower={levels.lower}
                stake={10}
                chance={p}
                mark={market.mark}
                tick={market.tick}
                quote={quote}
                ctaHref={href}
                ctaLabel="Bet $10"
              >
                {(open) => (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={open}
                    title={`Why ${pct(p)}?`}
                    className="t-figure relative z-[1] mr-1.5 rounded-xs text-ink decoration-ink-3 decoration-dotted underline-offset-4 hover:underline focus-visible:underline"
                  >
                    {pct(p)}
                    <span className="sr-only"> — why this chance?</span>
                  </button>
                )}
              </WhyChanceTrigger>
            ) : (
              <span className="t-figure mr-1.5 text-ink">—</span>
            )}
            <OutcomeLine stake={10} outcomes={quote?.outcomes} className="num" />
          </span>
          {paused ? (
            <span className="text-[14px] font-medium leading-[17px] text-ink-3">Paused</span>
          ) : (
            <Link
              href={href}
              className="inline-flex shrink-0 items-center gap-1 text-[14px] font-medium leading-[17px] text-ink after:absolute after:inset-0 after:rounded-[14px]"
            >
              Bet{" "}
              <span className="sr-only">
                $10 on {market.symbol}: {U} before {L}
              </span>
              <ArrowRight size={14} className={s.nudge} />
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

/** 64 px spark (scripts/phoenix-spark.js): ink 1.4 line, ink-a1 area, 6 px now-dot, both levels dashed 3/3. */
function Spark({ values, target, floor, label }: { values: readonly number[]; target: number; floor: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 64;
  let lo = Math.min(...values, floor);
  let hi = Math.max(...values, target);
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;
  const y = (v: number) => ((hi - v) / (hi - lo)) * H;
  const xEnd = W - 5;
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * xEnd, y(v)] as const);
  const d = pts.length > 1 ? `M${pts.map((pt) => `${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`).join(" L")}` : "";
  const last = pts[pts.length - 1];
  return (
    <div ref={box} className="h-16 w-full">
      {W > 0 && d ? (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="overflow-visible">
          <line x1="0" x2={W} y1={y(target)} y2={y(target)} stroke="var(--c-up)" strokeWidth="1" strokeDasharray="3 3" />
          <line x1="0" x2={W} y1={y(floor)} y2={y(floor)} stroke="var(--c-down)" strokeWidth="1" strokeDasharray="3 3" />
          <path d={`${d} L${xEnd.toFixed(1)} ${H} L0 ${H} Z`} fill="var(--c-ink-a1)" />
          <path d={d} fill="none" stroke="var(--c-ink)" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
          {last ? <circle cx={last[0]} cy={last[1]} r="3" fill="var(--c-ink)" /> : null}
        </svg>
      ) : null}
    </div>
  );
}
