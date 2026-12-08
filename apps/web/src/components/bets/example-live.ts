import type { BetView, Candle } from "@/lib/api/types";
import { mockExampleOutcomes } from "@/lib/api/mock";
import { isSettled } from "@/lib/bet-status";
import { chanceAt } from "./bet-math";

/**
 * Development preview only (`/bets?mock=1`): the labelled example bets carry a mark captured on
 * 2026-12-06, while the charts, the sparks and the "Why X%?" explainer read live Phoenix data. Left
 * as they are, the page contradicts itself (a 54.6% chip opening a "Why 42.2%?" explainer, an entry
 * dot floating off the price line, a 48 h line crossing a target the bet hasn't touched).
 *
 * This places each open example bet on the live feed: the mark becomes the live mark, the entry is
 * the live 1h line at the minute the bet was opened, and the levels stay as designed unless the
 * real price history would already have touched them (then they shift with the market and widen
 * just past the 48 h range). Chances, get-back amounts and the cash-out value are recomputed from
 * those prices with the example model. Real bets are never passed through here.
 */
export interface LiveFeed {
  /** Live mark per symbol (GET /api/markets). */
  readonly marks: ReadonlyMap<string, number>;
  /** 1h mark candles per symbol, oldest first (the chart's series). */
  readonly candles: ReadonlyMap<string, readonly Candle[]>;
}

/** Room kept between the 48 h range and a level, as a fraction of the mark. */
const MARGIN = 0.004;
const HOURS_CHECKED = 48;

/** Round levels a person would pick: SOL $0.50, ETH $50, BTC $500 (1/20 of the price's magnitude). */
export function levelStep(mark: number): number {
  return 10 ** Math.floor(Math.log10(mark)) / 20;
}

/** The chart's line (close at each bar's open time, the live hour ending on the mark) at time `t` (s). */
export function lineAt(series: readonly { t: number; p: number }[], t: number): number | null {
  if (series.length < 2) return null;
  const first = series[0]!;
  const last = series[series.length - 1]!;
  if (t < first.t || t > last.t) return null;
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1]!;
    const b = series[i]!;
    if (t <= b.t) return b.t > a.t ? a.p + ((t - a.t) / (b.t - a.t)) * (b.p - a.p) : b.p;
  }
  return last.p;
}

export function rebaseExampleBet(bet: BetView, mark: number, candles: readonly Candle[]): BetView {
  if (isSettled(bet.status) || !(mark > 0) || candles.length < 2) return bet;
  const series = candles.map((k) => ({ t: k.time, p: k.close }));
  series[series.length - 1] = { ...series[series.length - 1]!, p: mark };
  const recent = [...series.slice(-HOURS_CHECKED).map((s) => s.p), mark];
  const hi = Math.max(...recent);
  const lo = Math.min(...recent);

  let { upper, lower } = bet;
  const room = mark * MARGIN;
  if (!(hi < upper - room && lo > lower + room)) {
    const step = levelStep(mark);
    // The market left the example's range: shift both levels with it, keeping the example's shape.
    if (!(mark < upper - room && mark > lower + room)) {
      const r = bet.mark != null && bet.mark > 0 ? mark / bet.mark : 1;
      upper = Math.ceil((bet.upper * r) / step) * step;
      lower = Math.floor((bet.lower * r) / step) * step;
    }
    // Move only the level the real 48 h history would already have touched, just past that history.
    if (hi >= upper - room) upper = Math.ceil((hi + room) / step) * step;
    if (lo <= lower + room) lower = Math.floor((lo - room) / step) * step;
    upper = Number(upper.toFixed(8));
    lower = Number(lower.toFixed(8));
  }
  const levels = { direction: bet.direction, upper, lower };
  const opened = Date.parse(bet.openedAt) / 1000;
  const onLine = lineAt(series, opened);
  const entry = onLine ?? Math.min(upper, Math.max(lower, bet.entryPrice ?? mark));
  const live = chanceAt(levels, mark);
  let back = { getBackIfTarget: bet.getBackIfTarget, getBackIfStop: bet.getBackIfStop };
  try {
    back = mockExampleOutcomes({ symbol: bet.symbol, direction: bet.direction, upper, lower, stake: bet.stake, entry });
  } catch {
    /* not an example market: keep the example's amounts */
  }
  const hold = back.getBackIfStop + live * (back.getBackIfTarget - back.getBackIfStop);
  const spread = bet.cashOutValue != null && bet.holdValue != null ? bet.cashOutValue - bet.holdValue : 0;
  return {
    ...bet,
    upper,
    lower,
    mark,
    entryPrice: entry,
    chanceAtEntry: chanceAt(levels, entry),
    liveChance: live,
    getBackIfTarget: back.getBackIfTarget,
    getBackIfStop: back.getBackIfStop,
    holdValue: hold,
    cashOutValue: hold + spread,
    // The tag ("Near target" / "Near floor") is derived from the live distances.
    status: bet.status === "NEAR_TARGET" || bet.status === "NEAR_STOP" ? "OPEN" : bet.status,
  };
}

/**
 * What a rebased example bet keeps for the whole visit: its levels, entry, open time and settlement amounts. Only
 * the live mark (and what follows from it: live chance, worth now) moves afterwards, so one page load
 * never shows "$66 before $57" turning into "$66 before $53.50" when a slower feed (candles after the
 * markets' hourly closes) arrives.
 */
export type ExamplePin = Pick<BetView, "upper" | "lower" | "entryPrice" | "chanceAtEntry" | "getBackIfTarget" | "getBackIfStop"> & { readonly openedAt?: string };

const pinOf = (b: BetView): ExamplePin => ({
  upper: b.upper,
  lower: b.lower,
  entryPrice: b.entryPrice,
  chanceAtEntry: b.chanceAtEntry,
  getBackIfTarget: b.getBackIfTarget,
  getBackIfStop: b.getBackIfStop,
  // The example's open time is relative to "now" in the mock: pinned too, so the entry dot doesn't slide.
  openedAt: b.openedAt,
});

/** The pinned example bet at a new live mark (null when the mark has reached a pinned level: rebase again). */
export function applyExamplePin(bet: BetView, pin: ExamplePin, mark: number): BetView | null {
  const room = mark * MARGIN;
  if (!(mark < pin.upper - room && mark > pin.lower + room)) return null;
  const live = chanceAt({ direction: bet.direction, upper: pin.upper, lower: pin.lower }, mark);
  const hold = pin.getBackIfStop + live * (pin.getBackIfTarget - pin.getBackIfStop);
  const spread = bet.cashOutValue != null && bet.holdValue != null ? bet.cashOutValue - bet.holdValue : 0;
  return {
    ...bet,
    ...pin,
    openedAt: pin.openedAt ?? bet.openedAt,
    mark,
    liveChance: live,
    holdValue: hold,
    cashOutValue: hold + spread,
    status: bet.status === "NEAR_TARGET" || bet.status === "NEAR_STOP" ? "OPEN" : bet.status,
  };
}

/**
 * Places the open example bets on the live feed. `pins` (kept by the caller for the whole visit)
 * holds each bet's first placement; later calls only move the mark, unless the price has reached a
 * pinned level.
 */
export function rebaseExampleBets(bets: readonly BetView[], feed: LiveFeed, pins?: Map<string, ExamplePin>): readonly BetView[] {
  return bets.map((b) => {
    if (isSettled(b.status)) return b;
    const mark = feed.marks.get(b.symbol);
    const pin = pins?.get(b.id);
    // Pinned earlier in this visit: keep it, on the feed's mark (or the bet's own while the feed is out).
    const at = mark ?? b.mark;
    if (pin && at != null) {
      const pinned = applyExamplePin(b, pin, at);
      if (pinned) return pinned;
    }
    if (mark == null) return b;
    const candles = feed.candles.get(b.symbol);
    if (!candles) return b;
    const out = rebaseExampleBet(b, mark, candles);
    if (out !== b) pins?.set(b.id, pinOf(out));
    return out;
  });
}
