"use client";

import Link from "next/link";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { outcomeCopy } from "@/lib/outcomes";
import { pct, price } from "@/lib/format";
import { useQuote } from "@/lib/hooks/use-quote";
import { chance, headlineLevels } from "@/lib/levels";
import { Grain } from "../ui/Grain";
import { AmountsLoading, AssetDot, BetQuestionText } from "./bits";
import { LevelSpark } from "./LevelSpark";
import { WhyChanceTrigger } from "../why/WhyChanceTrigger";

const FILLS = ["emptyBets.chanceBarTug", "emptyBets.chanceBarTug2", "emptyBets.chanceBarTug3"] as const;

export const suggestHref = (m: MarketSummary) => {
  const l = headlineLevels(m.mark);
  return `/m/${m.symbol}?u=${l.upper}&l=${l.lower}&s=10`;
};

/** 14 "Start with one of these" (Suggestion SOL/BTC/ETH): live question, 48 h spark, chance tug, $10 payout. */
/**
 * `shared`: quotes the page already holds for some markets (key present = use it, even while it is
 * still loading), so a card and the page's worked example never disagree.
 */
export function SuggestionCards({ markets, shared = {} }: { markets: readonly MarketSummary[]; shared?: Readonly<Record<string, Quote | undefined>> }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {markets.slice(0, 3).map((m, i) => (
        <Suggestion key={m.symbol} market={m} fill={FILLS[i] ?? FILLS[0]} {...(m.symbol in shared ? { shared: { data: shared[m.symbol] } } : {})} />
      ))}
    </div>
  );
}

function Suggestion({ market, fill, shared }: { market: MarketSummary; fill: (typeof FILLS)[number]; shared?: { data: Quote | undefined } }) {
  const levels = headlineLevels(market.mark);
  const p = chance(market.mark, levels, "up");
  const own = useQuote(shared ? null : { symbol: market.symbol, direction: "up", upper: levels.upper, lower: levels.lower, stake: 10 });
  const q = { data: shared ? shared.data : own.data };
  const out = q.data?.outcomes;
  const href = suggestHref(market);
  return (
    <article className="flex flex-col gap-3.5 rounded-[12px] border border-line bg-card p-5">
      <header className="flex items-center justify-between">
        <span className="flex items-center gap-2">
          <AssetDot symbol={market.symbol} size={24} />
          <span className="text-[13px] font-medium leading-4 text-ink">{market.symbol}</span>
          <span className="text-[12px] leading-[15px] text-ink-3">
            now <span className="num">{price(q.data?.mark ?? market.mark, market.tick)}</span>
          </span>
        </span>
        <Link href={href} className="btn btn-secondary btn-sm h-[30px] px-3.5 py-0">
          <span>
            Bet <span className="num">$10</span>
          </span>
          <span className="sr-only"> on {market.symbol}</span>
        </Link>
      </header>
      <BetQuestionText bet={{ direction: "up", upper: levels.upper, lower: levels.lower }} size={28} tracking={-0.8} gap={8} lineHeight={1.1} tinted question={false} />
      <LevelSpark values={market.closes.slice(-48)} target={levels.upper} floor={levels.lower} height={46} area={false} tone="ink-2" />
      <Grain fill={fill} uniforms={{ u_chance: p }} className="h-3" />
      <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <WhyChanceTrigger symbol={market.symbol} direction="up" upper={levels.upper} lower={levels.lower} stake={10} chance={p} quote={q.data ?? undefined} ctaHref={href} ctaLabel="Bet $10">
          {(open) => (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={open}
              className="rounded-sm text-[14px] font-semibold leading-[17px] text-ink decoration-ink-3 decoration-dotted underline-offset-[3px] hover:underline"
            >
              <span className="num">{pct(q.data?.chance ?? p)}</span> chance<span className="sr-only">. Why?</span>
            </button>
          )}
        </WhyChanceTrigger>
        {out ? (
          <span className="flex items-center gap-2 text-[13px] leading-4">
            <span className="text-up-text">
              If right <span className="num">{outcomeCopy(10, out).right}</span>
            </span>
            <span className="text-down-text">
              If wrong <span className="num">{outcomeCopy(10, out).wrong}</span>
            </span>
          </span>
        ) : (
          <AmountsLoading />
        )}
      </p>
    </article>
  );
}
