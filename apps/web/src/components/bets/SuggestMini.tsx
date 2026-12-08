"use client";

import Link from "next/link";
import type { MarketSummary } from "@/lib/api/types";
import { outcomeCopy } from "@/lib/outcomes";
import { pct, price } from "@/lib/format";
import { useQuote } from "@/lib/hooks/use-quote";
import { chance, headlineLevels } from "@/lib/levels";
import { Nums } from "../ui/Nums";
import { BetQuestionText } from "./bits";
import { LevelSpark } from "./LevelSpark";

/** 08 "Suggested Market" box (O564pG): canvas panel with a live question, spark and $10 payout. */
export function SuggestMini({ market }: { market: MarketSummary }) {
  const levels = headlineLevels(market.mark);
  const p = chance(market.mark, levels, "up");
  const q = useQuote({ symbol: market.symbol, direction: "up", upper: levels.upper, lower: levels.lower, stake: 10 });
  const out = q.data?.outcomes;
  return (
    <Link
      href={`/m/${market.symbol}?u=${levels.upper}&l=${levels.lower}&s=10`}
      className="flex w-full flex-col gap-2.5 rounded-[10px] bg-canvas p-5 transition-colors hover:bg-ink-a1 lg:w-[300px] lg:shrink-0"
    >
      <span className="t-label">Open on {market.symbol} now</span>
      <BetQuestionText bet={{ direction: "up", upper: levels.upper, lower: levels.lower }} size={22} tracking={0} gap={6} lineHeight={1} />
      <LevelSpark values={market.closes.slice(-48)} target={levels.upper} floor={levels.lower} height={40} lineWidth={1.2} />
      <span className="flex flex-wrap justify-between gap-x-3 text-[12px] leading-[15px]">
        <span className="num text-ink-2">
          {price(market.mark, market.tick)} · {pct(p)}
        </span>
        <span className="text-up-text">
          <Nums>{out ? `If right ${outcomeCopy(10, out).right}` : "$10 stake"}</Nums>
        </span>
      </span>
      {out ? (
        <span className="-mt-1 text-right text-[12px] leading-[15px] text-down-text">
          If wrong <Nums>{outcomeCopy(10, out).wrong}</Nums>
        </span>
      ) : null}
    </Link>
  );
}
