/**
 * Property tests (PLAN §8.2, §4.6 notes, §4.7). Seeded PRNG, 600 random markets/levels/stakes
 * per property; no external generator library so the package keeps zero runtime dependencies.
 */
import { describe, expect, it } from "vitest";
import {
  bankruptcy,
  cashOut,
  DEFAULT_CONFIG,
  estimatedExitVwap,
  feePerSide,
  hittingTimes,
  holdValue,
  liqPrice,
  probability,
  quote,
  REFERENCE_MARKETS,
  size,
  stressedFunding,
  survival,
  type Direction,
  type MarketParams,
  type Quote,
  type QuoteInput,
} from "../src/index";
import { mustQuote, rng } from "./helpers";

const RUNS = 600;
const EPS = DEFAULT_CONFIG.entrySlippage;
const DELTA = DEFAULT_CONFIG.gapBuffer;
const MARKS: Record<string, [number, number]> = { SOL: [20, 300], ETH: [800, 5000], BTC: [20_000, 150_000] };
const MARKETS: MarketParams[] = [REFERENCE_MARKETS.SOL, REFERENCE_MARKETS.ETH, REFERENCE_MARKETS.BTC];

/** Random quote inputs inside the product envelope (distances 0.5–50 %, stake $5–100). */
function* cases(seed: number, n = RUNS): Generator<QuoteInput> {
  const r = rng(seed);
  for (let k = 0; k < n; k++) {
    const market = r.pick(MARKETS);
    const [lo, hi] = MARKS[market.symbol]!;
    const mark = r.uniform(lo, hi);
    yield {
      direction: r.pick<Direction>(["up", "down"]),
      upper: mark * (1 + r.uniform(0.005, 0.5)),
      lower: mark * (1 - r.uniform(0.005, 0.5)),
      stake: Math.round(r.uniform(5, 100) * 100) / 100,
      market,
      state: {
        mark,
        sigma: r.uniform(0.015, 0.1),
        fundingPerDay: r.uniform(-0.002, 0.002),
        funding7dMaxPerDay: r.uniform(0, 0.003),
      },
      snapLevels: true,
      suggestWiden: false,
    };
  }
}

/** Quotes with a position (lots > 0); rejected inputs (snap crossed a level) are skipped. */
function* quotes(seed: number): Generator<[QuoteInput, Quote]> {
  for (const i of cases(seed)) {
    const q = quote(i);
    if (q.kind === "quote" && q.sizing.lots > 0) yield [i, q];
  }
}

/** Independent liquidation check at the worst allowed fill P0·(1±ε), after stressed funding. */
function liqAtWorstFill(i: QuoteInput, q: Quote, lots: number): { liq: number; bound: number } {
  const long = i.direction === "up";
  const Pin = long ? i.state.mark * (1 + EPS) : i.state.mark * (1 - EPS);
  const qty = lots * i.market.lot;
  const H = q.timing.p90;
  const drain = stressedFunding(i.state) * qty * Pin * H;
  const liq = liqPrice({
    direction: i.direction, entry: Pin, size: qty, stake: i.stake, fee: feePerSide(i.market),
    maintenance: i.market.maintenance, fundingDrain: drain,
  });
  return { liq, bound: long ? q.lower * (1 - DELTA) : q.upper * (1 + DELTA) };
}

const beyond = (direction: Direction, liq: number, bound: number) => (direction === "up" ? liq <= bound : liq >= bound);

describe("§8.2 liquidation stays beyond the stop at the worst allowed fill", () => {
  it("P_liq,H ≤ L* (long) / ≥ U* (short), recomputed independently at P_in", () => {
    let n = 0;
    for (const [i, q] of quotes(1)) {
      const { liq, bound } = liqAtWorstFill(i, q, q.sizing.lots);
      expect(beyond(i.direction, liq, bound), `${i.market.symbol} ${i.direction} liq ${liq} bound ${bound}`).toBe(true);
      expect(q.sizing.ok).toBe(true);
      expect(Math.abs(q.sizing.liqAfterFunding - liq)).toBeLessThan(1e-9 * liq);
      n++;
    }
    expect(n).toBeGreaterThan(RUNS * 0.8);
  });

  it("FAILS if the liquidation check used P0 instead of P_in", () => {
    // 1) The reported liquidation is the one at P_in, not at P0 (they differ by ~ε).
    for (const [i, q] of quotes(2)) {
      const atP0 = liqPrice({
        direction: i.direction, entry: i.state.mark, size: q.sizing.size, stake: i.stake,
        fee: q.sizing.fee, maintenance: i.market.maintenance,
        fundingDrain: stressedFunding(i.state) * q.sizing.size * i.state.mark * q.timing.p90,
      });
      expect(Math.abs(q.sizing.liqAfterFunding - atP0)).toBeGreaterThan(1e-6 * atP0);
      expect(q.sizing.worstEntry).toBeCloseTo(i.state.mark * (i.direction === "up" ? 1 + EPS : 1 - EPS), 9);
    }
    // 2) Mutation: size with P0 (ε = 0). The independent worst-fill check above must catch it.
    let violations = 0;
    let total = 0;
    for (const [i, q] of quotes(3)) {
      const mutant = size({
        direction: i.direction, mark: i.state.mark, upper: q.upper, lower: q.lower, stake: i.stake,
        market: i.market, horizonDays: q.timing.p90, stressedFundingPerDay: stressedFunding(i.state),
        config: { ...DEFAULT_CONFIG, entrySlippage: 0 },
      });
      const { liq, bound } = liqAtWorstFill(i, q, mutant.lots);
      if (!beyond(i.direction, liq, bound)) violations++;
      total++;
    }
    expect(violations / total).toBeGreaterThan(0.2);
  });

  it("example A sized at P0 would liquidate above L* at the worst fill", () => {
    const i: QuoteInput = {
      direction: "up", upper: 70, lower: 58, stake: 10, market: REFERENCE_MARKETS.SOL,
      state: { mark: 62.03, sigma: 0.046, fundingPerDay: 0.0003, funding7dMaxPerDay: 0.00083 },
    };
    const q = mustQuote(i);
    const mutant = size({
      direction: "up", mark: 62.03, upper: 70, lower: 58, stake: 10, market: REFERENCE_MARKETS.SOL,
      horizonDays: q.timing.p90, stressedFundingPerDay: 0.001, config: { ...DEFAULT_CONFIG, entrySlippage: 0 },
    });
    expect(mutant.lots).toBeGreaterThan(q.sizing.lots);
    expect(liqAtWorstFill(i, q, mutant.lots).liq).toBeGreaterThan(q.sizing.liqBound);
    expect(liqAtWorstFill(i, q, q.sizing.lots).liq).toBeLessThanOrEqual(q.sizing.liqBound);
  });
});

describe("§8.2 outcomes and order limits", () => {
  it("Lo ≤ C, get-back amounts ≥ 0, worst case 0", () => {
    for (const [i, q] of quotes(4)) {
      const o = q.outcomes;
      expect(o.loss).toBeLessThanOrEqual(i.stake);
      expect(o.getBackIfStop).toBeGreaterThanOrEqual(0);
      expect(o.worstCase).toBe(0);
      expect(o.getBackIfTargetMin).toBeLessThanOrEqual(o.getBackIfTarget);
    }
  });

  it("every unblocked quote pays more if right than if wrong, with π in (0, 1)", () => {
    for (const [, q] of quotes(4)) {
      if (q.blocked) continue;
      expect(q.outcomes.win).toBeGreaterThan(0);
      expect(q.outcomes.getBackIfTarget).toBeGreaterThan(q.outcomes.getBackIfStop);
      expect(q.outcomes.impliedPrice).toBeGreaterThan(0);
      expect(q.outcomes.impliedPrice).toBeLessThan(1);
    }
  });

  it("a bet whose fees + funding exceed the upside is blocked, even for canary", () => {
    const q = mustQuote({
      direction: "up", upper: 62.03 * 1.006, lower: 62.03 * 0.6, stake: 50, market: REFERENCE_MARKETS.SOL,
      state: { mark: 62.03, sigma: 0.02, fundingPerDay: 0.003, funding7dMaxPerDay: 0.003 }, canary: true,
    });
    expect(q.outcomes.win).toBeLessThanOrEqual(0);
    expect(q.issues.map((x) => x.code)).toContain("NO_PAYOFF");
    expect(q.blocked).toBe(true);
  });

  it("SL execution is never beyond bankruptcy; TP execution within 0.5 % of the level", () => {
    for (const [i, q] of quotes(5)) {
      const t = i.market.tick;
      const sl = q.orders.stopLoss.executionTicks * t;
      const tp = q.orders.takeProfit.executionTicks * t;
      if (i.direction === "up") {
        expect(sl).toBeGreaterThanOrEqual(q.sizing.bankruptcy);
        expect(sl).toBeLessThan(q.lower);
        expect(tp).toBeLessThanOrEqual(q.upper);
        expect(tp).toBeGreaterThanOrEqual(q.upper * 0.995 - t);
        expect(q.orders.greaterTrigger).toBe(q.orders.takeProfit);
        expect(q.orders.entryLimitTicks * t).toBeGreaterThanOrEqual(q.sizing.worstEntry - 1e-9);
      } else {
        expect(sl).toBeLessThanOrEqual(q.sizing.bankruptcy);
        expect(sl).toBeGreaterThan(q.upper);
        expect(tp).toBeGreaterThanOrEqual(q.lower);
        expect(tp).toBeLessThanOrEqual(q.lower * 1.005 + t);
        expect(q.orders.lessTrigger).toBe(q.orders.takeProfit);
        expect(q.orders.entryLimitTicks * t).toBeLessThanOrEqual(q.sizing.worstEntry + 1e-9);
      }
    }
  });

  it("bankruptcy is beyond liquidation (liquidation fires first)", () => {
    for (const [i, q] of quotes(6)) {
      if (q.sizing.liqAtEntry <= 0) continue; // under-levered long: never liquidated at any price
      const base = {
        direction: i.direction, entry: q.sizing.worstEntry, size: q.sizing.size, stake: i.stake,
        fee: q.sizing.fee, maintenance: i.market.maintenance,
      };
      if (i.direction === "up") expect(bankruptcy(base)).toBeLessThan(liqPrice(base));
      else expect(bankruptcy(base)).toBeGreaterThan(liqPrice(base));
    }
  });

  it("leverage never exceeds Lmax", () => {
    for (const [i, q] of quotes(7)) expect(q.leverage).toBeLessThan(i.market.maxLeverage);
  });

  it("every unblocked quote has lots ≥ 20 and stake within [min, $100]", () => {
    let unblocked = 0;
    for (const [i, q] of quotes(8)) {
      if (q.blocked) continue;
      unblocked++;
      expect(q.sizing.lots).toBeGreaterThanOrEqual(20);
      expect(i.stake).toBeGreaterThanOrEqual(q.minStake);
      expect(i.stake).toBeLessThanOrEqual(100);
    }
    expect(unblocked).toBeGreaterThan(100);
  });
});

describe("§8.2 probability and timing", () => {
  it("P ∈ (0,1), P_up + P_down = 1, P_up increases with the mark", () => {
    const r = rng(9);
    for (let k = 0; k < RUNS; k++) {
      const L = r.uniform(10, 1000);
      const U = L * r.uniform(1.01, 3);
      const marks = Array.from({ length: 8 }, () => r.uniform(L, U)).filter((m) => m > L && m < U).sort((x, y) => x - y);
      let prev = 0;
      for (const m of marks) {
        const up = probability(m, U, L, "up");
        const dn = probability(m, U, L, "down");
        expect(up).toBeGreaterThan(0);
        expect(up).toBeLessThan(1);
        expect(up + dn).toBeCloseTo(1, 12);
        expect(up).toBeGreaterThanOrEqual(prev);
        prev = up;
      }
    }
  });

  it("survival falls over time; median < p90; conditional means bracket the mean", () => {
    const r = rng(10);
    for (let k = 0; k < 300; k++) {
      const P0 = r.uniform(10, 1000);
      const U = P0 * (1 + r.uniform(0.005, 0.5));
      const L = P0 * (1 - r.uniform(0.005, 0.5));
      const sigma = r.uniform(0.015, 0.1);
      const t = hittingTimes(P0, U, L, sigma);
      expect(t.median).toBeGreaterThan(0);
      expect(t.median).toBeLessThan(t.p90);
      expect(t.within1d).toBeLessThanOrEqual(t.within7d);
      expect(Math.min(t.meanIfUp, t.meanIfDown)).toBeLessThanOrEqual(t.mean * 1.05);
      const alpha = Math.log(U / P0);
      const beta = Math.log(P0 / L);
      expect(survival(alpha, beta, sigma, t.median)).toBeCloseTo(0.5, 6);
      expect(survival(alpha, beta, sigma, t.p90)).toBeCloseTo(0.1, 6);
    }
  });
});

describe("§4.7 cash-out vs hold at t0", () => {
  it("V − Hold = expected remaining funding + E[exit cost at settlement] − exit cost now (1¢)", () => {
    let n = 0;
    for (const [i, q] of quotes(11)) {
      if (q.outcomes.lossCapped) continue; // identity needs the uncapped loss
      const long = i.direction === "up";
      const P0 = i.state.mark;
      const qty = q.sizing.size;
      const f = q.sizing.fee;
      const vwap = estimatedExitVwap(i.direction, P0);
      const V = cashOut({
        direction: i.direction, collateral: i.stake - f * qty * P0, unsettledFunding: 0, size: qty,
        fillPrice: P0, exitVwap: vwap, fee: f,
      });
      const hold = holdValue({
        direction: i.direction, mark: P0, upper: q.upper, lower: q.lower, stake: i.stake, size: qty,
        fillPrice: P0, fee: f, fundingPerDay: i.state.fundingPerDay, sigma: i.state.sigma,
      });
      const P = hold.chance;
      const o = hold.remaining;
      const funding = P * o.funding.ifTarget + (1 - P) * o.funding.ifStop;
      // exit cost = fee + slippage vs the level (target/stop) or vs the mark (now)
      const level = (x: number, lvl: number) => (long ? qty * (lvl - x) : qty * (x - lvl));
      const settle = P * (o.fees.closeAtTarget + level(o.exitAtTarget, long ? q.upper : q.lower)) +
        (1 - P) * (o.fees.closeAtStop + level(o.exitAtStop, long ? q.lower : q.upper));
      const now = f * qty * vwap + level(vwap, P0);
      // The arithmetic chance makes P·U + (1−P)·L = mark exactly, so the identity holds to float noise.
      expect(Math.abs(V - hold.value - (funding + settle - now))).toBeLessThan(0.01);
      n++;
    }
    expect(n).toBeGreaterThan(500);
  });
});

describe("§4.3 guards", () => {
  const sol = (upper: number, lower: number, extra: Partial<QuoteInput> = {}): QuoteInput => ({
    direction: "up", upper, lower, stake: 10, market: REFERENCE_MARKETS.SOL,
    state: { mark: 62.03, sigma: 0.046, fundingPerDay: 0.0003, funding7dMaxPerDay: 0.00083 }, ...extra,
  });
  const codes = (i: QuoteInput) => {
    const r = quote(i);
    return r.issues.map((x) => x.code);
  };

  it("rejects crossed levels", () => {
    const r = quote(sol(62.03, 58));
    expect(r.kind).toBe("rejected");
    expect(r.issues[0]?.code).toBe("LEVEL_CROSSED");
    expect(quote(sol(70, 62.03)).kind).toBe("rejected");
    expect(quote(sol(70, 58, { stake: -1 })).issues[0]?.code).toBe("INVALID_INPUT");
  });

  it("±1 % is blocked with a widen hint, but allowed (warned) for canary", () => {
    const blocked = mustQuote(sol(62.03 * 1.01, 62.03 * 0.99));
    expect(blocked.blocked).toBe(true);
    const cost = blocked.issues.find((x) => x.code === "COST_TOO_HIGH");
    expect(cost?.message).toMatch(/^Too close for SOL: widen to ≥ \d+\.\d%$/);
    const pct = Number(/≥ ([\d.]+)%/.exec(cost!.message)![1]);
    expect(pct).toBeGreaterThan(2);
    expect(pct).toBeLessThan(3);
    const canary = mustQuote(sol(62.03 * 1.01, 62.03 * 0.99, { canary: true }));
    expect(canary.blocked).toBe(false);
    expect(canary.issues.map((x) => x.code)).toEqual(["COST_HIGH"]);
  });

  it("0.5 % minimum distance applies to canary too", () => {
    expect(codes(sol(62.2, 58, { canary: true }))).toContain("TOO_CLOSE");
  });

  it("stake limits: $5 product minimum (canary exempt), $100 cap", () => {
    expect(codes(sol(70, 58, { stake: 4 }))).toContain("STAKE_BELOW_MIN");
    expect(codes(sol(70, 58, { stake: 4, canary: true }))).not.toContain("STAKE_BELOW_MIN");
    expect(codes(sol(70, 58, { stake: 101 }))).toContain("STAKE_ABOVE_MAX");
    expect(mustQuote(sol(70, 58)).minStake).toBe(5);
  });

  it("lot-rule minimum stake at ±5 % matches §4.3.7 (SOL $1.06, ETH $2.45, BTC $7.27)", () => {
    const at = (m: MarketParams, mark: number) =>
      mustQuote({
        direction: "up", upper: mark * 1.05, lower: mark * 0.95, stake: 10, market: m, snapLevels: false,
        state: { mark, sigma: 0.046, fundingPerDay: 0.0003, funding7dMaxPerDay: 0.00083 },
      }).lotRuleMinStake;
    expect(at(REFERENCE_MARKETS.SOL, 62.03)).toBeCloseTo(1.06, 2);
    expect(at(REFERENCE_MARKETS.ETH, 1436.9)).toBeCloseTo(2.45, 2);
    expect(at(REFERENCE_MARKETS.BTC, 46400)).toBeCloseTo(7.27, 2);
  });

  it("too few lots is blocked even for canary", () => {
    expect(codes(sol(70, 58, { stake: 0.5, canary: true }))).toContain("LOTS_BELOW_MIN");
  });

  it("blocks when the 90th-percentile settle time exceeds 30 days", () => {
    const slow = sol(62.03 * 1.45, 62.03 * 0.55, { state: { mark: 62.03, sigma: 0.02, fundingPerDay: 0, funding7dMaxPerDay: 0 } });
    expect(codes(slow)).toContain("TOO_SLOW");
  });

  it("caps size at maxSizeLots and OI room", () => {
    const capped = mustQuote(sol(70, 58, { market: { ...REFERENCE_MARKETS.SOL, maxSizeLots: 100 } }));
    expect(capped.sizing.lots).toBe(100);
    expect(capped.sizing.binding).toBe("maxSize");
    const oi = mustQuote(sol(70, 58, { market: { ...REFERENCE_MARKETS.SOL, oiRoomLots: 30 } }));
    expect(oi.sizing.lots).toBe(30);
    expect(oi.sizing.binding).toBe("openInterest");
  });
});
