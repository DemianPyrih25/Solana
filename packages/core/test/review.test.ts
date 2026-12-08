/**
 * Regression tests from the adversarial math review of PLAN §4 / Appendix A (2026-12-06).
 * Each case is a concrete counterexample found by a 3000-case differential run against
 * reference/bet.py plus independent invariants; each failed on the code before its fix.
 */
import { describe, expect, it } from "vitest";
import { hittingTimes, liqPrice, PLAN_LIQUIDATION_RETRY, quote, REFERENCE_MARKETS, size, sizeWithRetry, stressedFunding, type QuoteInput } from "../src/index";
import { mustQuote, rng } from "./helpers";

const SOL_STATE = { mark: 62.03, sigma: 0.046, fundingPerDay: 0.0003, funding7dMaxPerDay: 0.00083 };
const codes = (i: QuoteInput) => {
  const r = quote(i);
  return r.issues.map((x) => x.code);
};

describe("review: liquidation is checked at the tick-rounded entry limit (§4.4 vs §4.6)", () => {
  // SOL at $6.72, short: P_in = 6.69984 but maxPriceInTicks = floor(P_in/tick) = 669 → a fill at
  // $6.69 is allowed. The extra close-fee slack in D (f·U* ≈ $0.0072) is less than one tick here.
  const lowPriceShort: QuoteInput = {
    direction: "down", upper: 8.39, lower: 6.07, stake: 37.98, market: REFERENCE_MARKETS.SOL, snapLevels: false,
    state: { mark: 6.72, sigma: 0.0909, fundingPerDay: -0.002047, funding7dMaxPerDay: 0.002522 },
  };

  it("P_in passes but the entry-limit fill breaches U*, so the bet is blocked", () => {
    const q = mustQuote(lowPriceShort);
    const s = q.sizing;
    expect(s.liqAfterFunding).toBeGreaterThanOrEqual(s.liqBound); // the P_in-only check passes
    expect(s.entryLimit).toBeCloseTo(6.69, 10);
    expect(s.entryLimit).toBeCloseTo(q.orders.entryLimitTicks * 0.01, 10);
    expect(s.liqAtEntryLimit).toBeLessThan(s.liqBound); // …but a legal fill at the limit does not
    expect(s.ok).toBe(false);
    expect(q.issues.map((x) => x.code)).toContain("LIQUIDATION_UNSAFE");
  });

  it("every unblocked quote keeps liquidation beyond the bound for a fill at maxPriceInTicks", () => {
    const r = rng(4242);
    let checked = 0;
    for (let k = 0; k < 600; k++) {
      const sym = r.pick(["SOL", "ETH", "BTC"] as const);
      const market = REFERENCE_MARKETS[sym];
      const [lo, hi] = ({ SOL: [5, 400], ETH: [300, 8000], BTC: [10000, 200000] } as const)[sym];
      const mark = Math.round(r.uniform(lo, hi) / market.tick) * market.tick;
      const state = { mark, sigma: r.uniform(0.01, 0.15), fundingPerDay: r.uniform(-0.003, 0.003), funding7dMaxPerDay: r.uniform(0, 0.004) };
      const i: QuoteInput = {
        direction: r.pick(["up", "down"] as const), upper: mark * (1 + r.uniform(0.005, 0.5)), lower: mark * (1 - r.uniform(0.005, 0.5)),
        stake: r.uniform(5, 100), market, state, suggestWiden: false,
      };
      const q = quote(i);
      if (q.kind !== "quote" || q.blocked) continue;
      checked++;
      const fill = q.orders.entryLimitTicks * market.tick;
      const liq = liqPrice({
        direction: i.direction, entry: fill, size: q.sizing.size, stake: i.stake, fee: q.sizing.fee,
        maintenance: market.maintenance, fundingDrain: stressedFunding(state) * q.sizing.size * fill * q.timing.p90,
      });
      if (i.direction === "up") expect(liq).toBeLessThanOrEqual(q.sizing.liqBound);
      else expect(liq).toBeGreaterThanOrEqual(q.sizing.liqBound);
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe("review: the 'at least' amount uses the TP execution limit actually sent (§4.5, §4.6)", () => {
  it("U·0.995 off the tick grid: W_min is priced at floor(U·0.995/tick)·tick, not the raw band", () => {
    // 70.03·0.995 = 69.67985 → TP execution limit 6967 ticks = $69.67 (about 1¢ lower).
    const q = mustQuote({ direction: "up", upper: 70.03, lower: 58, stake: 10, market: REFERENCE_MARKETS.SOL, state: SOL_STATE });
    const o = q.outcomes;
    expect(q.orders.takeProfit.executionTicks).toBe(6967);
    const tp = 69.67;
    const f = q.sizing.fee;
    const qty = q.sizing.size;
    const N0 = qty * SOL_STATE.mark;
    const expected = 10 + qty * (tp - SOL_STATE.mark) - f * N0 - f * qty * tp - SOL_STATE.fundingPerDay * N0 * q.timing.meanIfUp;
    expect(o.getBackIfTargetMin).toBeCloseTo(expected, 9);
    const raw = 70.03 * 0.995;
    const overstated = 10 + qty * (raw - SOL_STATE.mark) - f * N0 - f * qty * raw - SOL_STATE.fundingPerDay * N0 * q.timing.meanIfUp;
    expect(o.getBackIfTargetMin).toBeLessThan(overstated);
  });

  it("short mirror: L·1.005 off-grid rounds the buy limit up (worse), and A/B on-grid amounts are unchanged", () => {
    const b = mustQuote({ direction: "down", upper: 70, lower: 58.03, stake: 10, market: REFERENCE_MARKETS.SOL, state: SOL_STATE });
    expect(b.orders.takeProfit.executionTicks).toBe(Math.ceil((58.03 * 1.005) / 0.01 - 1e-9));
    const a = mustQuote({ direction: "up", upper: 70, lower: 58, stake: 10, market: REFERENCE_MARKETS.SOL, state: SOL_STATE });
    expect(Math.abs(a.outcomes.getBackIfTargetMin - 21.27)).toBeLessThan(0.01); // PLAN §4.5 copy
  });
});

describe("review: a quote can't promise more back when wrong than the stake (§4.5, §4.3.4)", () => {
  // Longs receive funding (φ < 0), stop 50 % away, low σ: E[τ | stop first] ≈ 797 days, so the
  // spot funding credit (~$120) exceeds the stop loss and Lo < 0: "get back $123.69 if wrong"
  // on a $35.76 stake, more than "if right" ($38.43), with π = 1.03 slipping past the cost guard.
  const lopsided: QuoteInput = {
    direction: "up", upper: 774.3, lower: 384.8, stake: 35.76, market: REFERENCE_MARKETS.ETH, snapLevels: false,
    state: { mark: 769, sigma: 0.0143, fundingPerDay: -0.002337, funding7dMaxPerDay: 0.001413 },
  };

  it("Lo ≤ 0 is blocked as LOPSIDED, also for canary", () => {
    const q = mustQuote(lopsided);
    expect(q.outcomes.loss).toBeLessThan(0);
    expect(q.outcomes.getBackIfStop).toBeGreaterThan(q.outcomes.getBackIfTarget);
    expect(q.blocked).toBe(true);
    expect(q.issues.map((x) => x.code)).toContain("LOPSIDED");
    expect(codes({ ...lopsided, canary: true })).toContain("LOPSIDED");
  });

  it("ordinary quotes are not affected", () => {
    expect(codes({ direction: "up", upper: 70, lower: 58, stake: 10, market: REFERENCE_MARKETS.SOL, state: SOL_STATE })).not.toContain("LOPSIDED");
  });
});

describe("review: lot-rule minimum stake when the initial-margin cap binds (§4.3.7)", () => {
  // Very close stop (canary): D < (1 + f·Lmax)/Lmax, so N = N_im and 20·lot·P_in·D under-states the
  // stake needed for 20 lots. Before the fix: "Minimum stake for these levels is $0.50" and a $0.50
  // stake was still blocked with the same message.
  const close: QuoteInput = {
    direction: "up", upper: 62.7, lower: 61.7, stake: 10, market: REFERENCE_MARKETS.SOL, state: SOL_STATE, canary: true, suggestWiden: false,
  };

  it("the advertised minimum actually yields ≥ 20 lots", () => {
    const q = mustQuote(close);
    expect(q.sizing.binding).toBe("initialMargin");
    const naive = 20 * 0.01 * q.sizing.worstEntry * q.sizing.denominator;
    expect(q.lotRuleMinStake).toBeGreaterThan(naive);
    const min = Math.ceil(q.minStake * 100) / 100;
    const atMin = mustQuote({ ...close, stake: min });
    expect(atMin.sizing.lots).toBeGreaterThanOrEqual(20);
    expect(atMin.issues.map((x) => x.code)).not.toContain("LOTS_BELOW_MIN");
    const naiveQuote = mustQuote({ ...close, stake: Math.ceil(naive * 100) / 100 });
    expect(naiveQuote.sizing.lots).toBeLessThan(20); // the old figure was not enough
  });

  it("unchanged while the liquidation constraint binds (±5 %: 20·lot·P_in·D)", () => {
    const q = mustQuote({ ...close, upper: 62.03 * 1.05, lower: 62.03 * 0.95, snapLevels: false, canary: false });
    expect(q.sizing.binding).toBe("liquidation");
    expect(q.lotRuleMinStake).toBeCloseTo(20 * 0.01 * q.sizing.worstEntry * q.sizing.denominator, 12);
  });
});

describe("review: §4.4 check-3 retries recompute every check, incl. the entry limit", () => {
  // The web API used to shrink a core sizing itself and re-check only P_in, so the first retry
  // always "passed" even when a fill at the rounded entry limit still breached L*.
  const nearBoundary: QuoteInput = {
    direction: "up", upper: 0.79, lower: 0.67, stake: 7.98, market: REFERENCE_MARKETS.SOL, snapLevels: false, suggestWiden: false,
    state: { mark: 0.72, sigma: 0.08941017504781484, fundingPerDay: 0.0013239571917802095, funding7dMaxPerDay: 0.0014230521221179516 },
  };
  const sizingInput = (i: QuoteInput) => ({
    direction: i.direction, mark: i.state.mark, upper: i.upper, lower: i.lower, stake: i.stake, market: i.market,
    horizonDays: hittingTimes(i.state.mark, i.upper, i.lower, i.state.sigma).p90, stressedFundingPerDay: stressedFunding(i.state),
  });

  it("notionalScale floors fewer lots and recomputes liquidation, bankruptcy and the entry-limit check", () => {
    const base = size(sizingInput(nearBoundary));
    const s = size({ ...sizingInput(nearBoundary), notionalScale: 0.97 });
    expect(s.lots).toBe(Math.floor((base.notional * 0.97) / (base.worstEntry * 0.01) + 1e-9));
    expect(s.notional).toBeCloseTo(base.notional * 0.97, 9);
    expect(s.liqAfterFunding).toBeLessThan(base.liqAfterFunding);
    expect(s.liqAfterFunding).toBeLessThanOrEqual(s.liqBound); // the P_in-only check passes …
    expect(s.liqAtEntryLimit).toBeGreaterThan(s.liqBound); // … but a fill at ceil(P_in) still breaches L*
    expect(s.ok).toBe(false);
  });

  it("three retries are not enough here: the quote stays blocked (also for canary)", () => {
    const q = mustQuote({ ...nearBoundary, liquidationRetry: PLAN_LIQUIDATION_RETRY });
    const base = size(sizingInput(nearBoundary));
    expect(q.sizing.lots).toBe(size({ ...sizingInput(nearBoundary), notionalScale: 0.97 ** 3 }).lots);
    expect(q.sizing.lots).toBeLessThan(base.lots);
    expect(q.sizing.ok).toBe(false);
    expect(q.issues.map((x) => x.code)).toEqual(["LIQUIDATION_UNSAFE"]);
    expect(codes({ ...nearBoundary, liquidationRetry: PLAN_LIQUIDATION_RETRY, canary: true })).toContain("LIQUIDATION_UNSAFE");
  });

  it("a retry fixes the SOL $6.72 short and the result is safe at the entry limit", () => {
    const i: QuoteInput = {
      direction: "down", upper: 8.39, lower: 6.07, stake: 37.98, market: REFERENCE_MARKETS.SOL, snapLevels: false,
      state: { mark: 6.72, sigma: 0.0909, fundingPerDay: -0.002047, funding7dMaxPerDay: 0.002522 },
    };
    const q = mustQuote({ ...i, liquidationRetry: PLAN_LIQUIDATION_RETRY });
    expect(q.sizing.ok).toBe(true);
    expect(q.sizing.lots).toBeLessThan(mustQuote(i).sizing.lots);
    expect(q.sizing.liqAtEntryLimit).toBeGreaterThanOrEqual(q.sizing.liqBound);
    expect(q.blocked).toBe(false);
  });

  it("without a retry policy sizeWithRetry is size()", () => {
    const input = sizingInput(nearBoundary);
    expect(sizeWithRetry(input)).toEqual(size(input));
  });
});
