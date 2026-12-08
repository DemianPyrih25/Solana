"use client";

/**
 * "Why X%?" on the Markets screen (04 featured market, M3 featured card and question cards).
 * One opener for every chance on the page, `openWhy(market, levels)`, and one explainer
 * (17 Why modal ≥ md / M11 Why sheet, components/why/WhyExplainer) for those two prices, fed the
 * same live $10 quote the screen already shows. Its CTA goes to the bet ticket; prices tried in
 * "Try other prices" are carried there.
 */
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import type { MarketSummary } from "@/lib/api/types";
import type { Levels } from "@/lib/levels";
import { WhyExplainer } from "../why/WhyExplainer";
import { betHref } from "./FeaturedMarket";
import { useTenDollarQuote } from "./use-shared-quote";

export interface WhyTarget {
  readonly market: MarketSummary;
  readonly levels: Levels;
}

export function useWhy() {
  const [why, setWhy] = useState<WhyTarget | null>(null);
  const openWhy = useCallback((market: MarketSummary, levels: Levels) => setWhy({ market, levels }), []);
  const closeWhy = useCallback(() => setWhy(null), []);
  return { why, openWhy, closeWhy };
}

export function WhyLayer({ target, onClose }: { target: WhyTarget | null; onClose: () => void }) {
  const router = useRouter();
  const symbol = target?.market.symbol;
  const quote = useTenDollarQuote(symbol, target?.levels ?? null);
  if (!target) return null;
  return (
    <WhyExplainer
      open
      onClose={onClose}
      symbol={target.market.symbol}
      direction="up"
      upper={target.levels.upper}
      lower={target.levels.lower}
      stake={10}
      quote={quote}
      mark={target.market.mark}
      tick={target.market.tick}
      ctaHref={betHref(target.market.symbol, target.levels)}
      ctaLabel={`Bet on ${target.market.symbol}`}
      onUsePrices={(l) => router.push(betHref(target.market.symbol, l))}
    />
  );
}
