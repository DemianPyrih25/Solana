"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MarketSummary } from "@/lib/api/types";
import { useCandles, useMarkets } from "@/lib/hooks/use-markets";
import { useQuote } from "@/lib/hooks/use-quote";
import { Closing } from "./Closing";
import { FairOdds } from "./FairOdds";
import { Hero } from "./Hero";
import { HowItWorks } from "./HowItWorks";
import { LiveProof } from "./LiveProof";
import { LiveTicker } from "./LiveTicker";
import type { ChartStatus } from "./LevelChart";
import type { Feed } from "./feed";
import { MarketsSection } from "./MarketsSection";
import { useAnchoredLevels } from "./motion";
import { PhoenixLiquidity } from "./PhoenixLiquidity";
import { ShareSection } from "./ShareSection";
import { Splash } from "./Splash";
import { WhyBefore } from "./WhyBefore";

const EMPTY: readonly number[] = [];
/** No fresh markets answer for this long (and the last poll failed) → labels say "Last price · retrying". */
const STALE_MS = 15_000;

/** The mockup's market order (01 Home cards and ticker: SOL, BTC, ETH, SUI, HYPE, JUP); unknown symbols follow. */
const ORDER = ["SOL", "BTC", "ETH", "SUI", "HYPE", "JUP"];
const rank = (m: MarketSummary) => {
  const i = ORDER.indexOf(m.symbol);
  return i < 0 ? ORDER.length : i;
};

/**
 * 01 Home. One markets poll (2 s: the hero line, ticker and cards move live), the SOL 1h mark
 * candles (7 days) for every SOL chart, and two $10 SOL quotes on the round headline levels
 * ("$70 before $58?" and its other side) shared by the explainer sections, the hero card (until
 * its prices are dragged) and the SOL market card, so one home load asks for 4 quotes, not 6.
 */
export function Landing() {
  const markets = useMarkets(2_000);
  const raw = markets.data?.markets;
  const list = useMemo(() => (raw ? [...raw].sort((a, b) => rank(a) - rank(b)) : undefined), [raw]);
  const sol = list?.find((m) => m.symbol === "SOL");
  const candles = useCandles("SOL", "1h");
  const closes = useMemo(() => candles.data?.candles.map((c) => c.close) ?? EMPTY, [candles.data]);
  const hasCandles = closes.length > 1;
  const candlesDown = !hasCandles && !candles.loading && !!candles.error;
  const marketsDown = !sol && !markets.loading && !!markets.error;
  const chart: ChartStatus = hasCandles && sol ? "ready" : candlesDown || marketsDown ? "failed" : "loading";

  // Live-data state for every "● Live" label: an outage with nothing on screen yet is "offline"
  // (sentences that carry numbers switch to plain copy). Once numbers are on screen the label only
  // turns "stale" (values stay, labels say "retrying") when no fresh answer has arrived for
  // STALE_MS and the last poll failed: a few dropped 2 s polls (Phoenix hiccups) never flap it.
  const [fails, setFails] = useState<{ err: Error | undefined; n: number }>({ err: undefined, n: 0 });
  if (markets.error !== fails.err) setFails({ err: markets.error, n: markets.error ? fails.n + 1 : 0 });
  const fresh = markets.data;
  const [overdue, setOverdue] = useState<{ for: unknown; late: boolean }>({ for: undefined, late: false });
  if (overdue.for !== fresh) setOverdue({ for: fresh, late: false });
  useEffect(() => {
    if (!fresh) return;
    const t = window.setTimeout(() => setOverdue({ for: fresh, late: true }), STALE_MS);
    return () => window.clearTimeout(t);
  }, [fresh]);
  const late = overdue.for === fresh && overdue.late;
  const feed: Feed = marketsDown && fails.n >= 2 ? "offline" : !sol ? "loading" : markets.error && late ? "stale" : "live";

  // A failed candle fetch retries fast (1 s, 2 s, 4 s, then every 8 s) instead of waiting for
  // the 60 s refresh, so the hero line comes back as soon as Phoenix answers again.
  const attempt = useRef(0);
  const { reload } = candles;
  useEffect(() => {
    if (hasCandles) {
      attempt.current = 0;
      return;
    }
    if (!candlesDown) return;
    const wait = Math.min(8_000, 1_000 * 2 ** attempt.current);
    attempt.current += 1;
    const t = window.setTimeout(reload, wait);
    return () => window.clearTimeout(t);
  }, [candlesDown, hasCandles, reload, candles.error]);
  const levels = useAnchoredLevels(sol?.mark);
  const upQ = useQuote(
    levels
      ? {
          symbol: "SOL",
          direction: "up",
          upper: levels.upper,
          lower: levels.lower,
          stake: 10,
        }
      : null,
  );
  const downQ = useQuote(
    levels
      ? {
          symbol: "SOL",
          direction: "down",
          upper: levels.upper,
          lower: levels.lower,
          stake: 10,
        }
      : null,
  );
  const quote = upQ.data;
  const other = downQ.data;

  return (
    <>
      <Splash ready={!markets.loading} />
      {/* Hero + ticker fill exactly the first screen on desktop: the ticker sits on the hero's bottom edge, no band of the next section below it. */}
      <div className="md:flex md:min-h-svh md:flex-col">
        <Hero sol={sol} closes={closes} levels={levels} chart={chart} quote={quote} feed={feed} onRetry={markets.reload} />
        <LiveTicker markets={list} feed={feed} />
      </div>
      <HowItWorks sol={sol} closes={closes} levels={levels} quote={quote} chart={chart} />
      <FairOdds sol={sol} closes={closes} levels={levels} quote={quote} feed={feed} />
      <MarketsSection markets={list} shared={quote} feed={feed} onRetry={markets.reload} />
      <WhyBefore />
      <PhoenixLiquidity sol={sol} levels={levels} quote={quote} />
      <LiveProof sol={sol} feed={feed} />
      <ShareSection sol={sol} levels={levels} quote={quote} other={other} feed={feed} />
      <Closing />
    </>
  );
}
