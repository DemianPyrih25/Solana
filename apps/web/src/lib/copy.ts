/**
 * Ticket and card copy generated from computed numbers (PLAN §1.5, §4.5). Unit-tested so the
 * words always match the math. Vocabulary per §5.3: no leverage / long / short / margin /
 * liquidation / perp / PnL outside the "Under the hood" drawer.
 */
import type { Quote } from "./api/types";
import { duration, level, pct, price, usd } from "./format";

/** "Half of bets like this settle within ~3 days; about 1 in 7 take over a week." */
export function timingLine(t: Quote["timing"]): string {
  const half = `Half of bets like this settle within ${duration(t.median)}`;
  const slow = 1 - t.within7d;
  if (slow < 0.02) return `${half}; almost all settle within a week.`;
  if (slow > 0.5) return `${half}; most take over a week.`;
  return `${half}; about 1 in ${Math.max(2, Math.round(1 / slow))} take over a week.`;
}

/** The two prices in bet order: the one that wins first, then the stop. */
export function targetAndStop(q: Pick<Quote, "direction" | "upper" | "lower">): { target: number; stop: number } {
  return q.direction === "up" ? { target: q.upper, stop: q.lower } : { target: q.lower, stop: q.upper };
}

/** The "Under the hood" drawer text (§4.5), the only place perp terms appear. */
export function hoodLines(q: Quote, symbol: string): string[] {
  const { target, stop } = targetAndStop(q);
  const side = q.direction === "up" ? "long" : "short";
  const s = q.sizing;
  const o = q.outcomes;
  const fundingPct = (s.stressedFundingPerDay * 100).toFixed(1);
  return [
    `${s.size.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${symbol} isolated ${side} (${o.leverage.toFixed(1)}x), ${usd(o.notional)} notional.`,
    `Target sells at ${level(target)}; stop ${q.direction === "up" ? "sells" : "buys"} at ${level(stop)}, limit ${price(s.stopExecution, q.tick)}.`,
    `Liquidation ≈ ${price(s.liqAtEntry, q.tick)}, and stays ${q.direction === "up" ? "below" : "above"} ${price(s.liqBound, q.tick)} even if funding runs at ${fundingPct}%/day for ${Math.round(q.timing.p90)} days.`,
    `${usd(o.loss)} at risk to win ${usd(o.win)} = ${(o.pi * 100).toFixed(1)}¢ per $1 of payout (chance ${pct(q.chance)}).`,
  ];
}
