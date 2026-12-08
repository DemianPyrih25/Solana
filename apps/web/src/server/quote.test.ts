import { liqPrice } from "@before/core";
import { describe, expect, it } from "vitest";
import type { MarketSnapshot } from "./markets";
import { buildQuote, minSymmetricDistance, quoteRequestSchema, snapToTick, type QuoteRequest } from "./quote";

/** Synthetic SOL snapshot at the PLAN §4.8 inputs (mark $62.03, σ 4.6 %, φ 0.03 %/d, 7d max 0.083 %/d). */
function snapshot(over: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    params: {
      symbol: "SOL",
      status: "active",
      tickSize: 100,
      baseLotsDecimals: 2,
      tickUsd: 0.01,
      lot: 0.01,
      maxLeverage: 25,
      maintenance: 0.02,
      takerFee: 0.00035,
      builderFee: 0.0005,
      feePerSide: 0.00085,
      tier1MaxLots: 32_164_684,
      oiCapLots: 32_164_684,
      openInterestLots: 3_086_498,
      isolatedOnly: false,
      fundingIntervalSeconds: 3600,
      maxFundingRatePerIntervalPct: 0.2139,
      niceStepUsd: 0.1,
    },
    stats: {
      sigmaDay: 0.046,
      sigmaPoints: 720,
      fundingRatePct: 0.00125,
      fundingDay: 0.0003,
      funding7dMaxDay: 0.00083,
      fundingStressDay: 0.001,
      closes24h: [],
      closes48h: [],
      range24h: null,
      statsAt: 0,
    },
    mark: { price: 62.03, slot: 1 },
    exchange: { active: true, gated: true },
    tradable: true,
    ...over,
  };
}

const req = (o: Partial<QuoteRequest> = {}): QuoteRequest =>
  quoteRequestSchema.parse({ symbol: "SOL", direction: "up_first", upper: 70, lower: 58, stake: 10, ...o });
const opts = { canary: false, now: Date.UTC(2026, 11, 7) };
const CENT = 0.01;

describe("buildQuote: PLAN §2 step 3 acceptance (example A within 1¢)", () => {
  it("SOL 70/58 $10 up first matches example A", () => {
    const q = buildQuote(snapshot(), req(), opts);
    expect(q.chance).toBeCloseTo(0.336, 3);
    expect(Math.abs(q.outcomes.getBackIfTarget - 21.79)).toBeLessThan(CENT);
    expect(Math.abs(q.outcomes.getBackIfTargetAtLeast - 21.27)).toBeLessThan(CENT);
    expect(Math.abs(q.outcomes.getBackIfStop - 3.58)).toBeLessThan(CENT);
    expect(Math.abs(q.outcomes.feesAndFunding - 0.3)).toBeLessThan(CENT);
    expect(q.outcomes.worstCase).toBe(0);
    expect(q.underTheHood).toMatchObject({ side: "long", lots: 152, size: 1.52, leverage: 9.43, stopExecutionPrice: 56.31 });
    expect(q.underTheHood.liquidationAtWorstFill).toBeCloseTo(56.83, 2);
    expect(q.underTheHood.liquidationAfterStress).toBeCloseTo(57.35, 2);
    expect(q.underTheHood.liquidationBound).toBeCloseTo(57.42, 2);
    expect(q.underTheHood.centsPerDollar).toBeCloseTo(35.25, 1);
    expect(q.timing.medianDays).toBeCloseTo(2.81, 2);
    expect(q.timing.p90Days).toBeCloseTo(8.26, 2);
    expect(q.guards).toEqual({ status: "ok", issues: [] });
    expect(q.bettable).toBe(true);
    // Item 14: the measured one-time setup rent (3 Phoenix accounts, 36,779,200 lamports), not null.
    expect(q.costs.firstBetSetupSol).toBeCloseTo(0.0367792, 7);
    expect(q.costs.setupRefundable).toBeNull();
    expect(q.stake).toEqual({ usd: 10, native: "10000000" });
    expect(q.levels.upper).toMatchObject({ price: 70, ticks: 7000, role: "target" });
    expect(q.levels.lower).toMatchObject({ price: 58, ticks: 5800, role: "stop" });
  });

  it("example B (down first) and the §4.6 order preview", () => {
    const q = buildQuote(snapshot(), req({ direction: "down" }), opts);
    expect(q.direction).toBe("down_first");
    expect(Math.abs(q.outcomes.getBackIfTarget - 13.62)).toBeLessThan(CENT);
    expect(Math.abs(q.outcomes.getBackIfStop - 2.7)).toBeLessThan(CENT);
    expect(q.levels.upper.role).toBe("stop");
    const o = q.underTheHood.order;
    expect(o).toMatchObject({ side: "sell", numBaseLots: 91, minBaseLotsToFill: 91, sizePercent: 100, transferAmount: "10000000" });
    expect(o.greaterTrigger).toEqual({ side: "buy", orderKind: "ioc", triggerPriceInTicks: 7000, executionPriceInTicks: 7213 });
    expect(o.lessTrigger).toEqual({ side: "buy", orderKind: "ioc", triggerPriceInTicks: 5800, executionPriceInTicks: 5829 });
    expect(o.maxPriceInTicks).toBe(Math.floor((62.03 * 0.997) / 0.01));
  });

  it("long order preview: TP sells at the upper level, SL sells at the lower level", () => {
    const o = buildQuote(snapshot(), req(), opts).underTheHood.order;
    expect(o.side).toBe("buy");
    expect(o.greaterTrigger).toEqual({ side: "sell", orderKind: "ioc", triggerPriceInTicks: 7000, executionPriceInTicks: 6965 });
    expect(o.lessTrigger).toEqual({ side: "sell", orderKind: "ioc", triggerPriceInTicks: 5800, executionPriceInTicks: 5631 });
  });
});

describe("levels (§4.3.1–2)", () => {
  it("snaps to the tick and recomputes from snapped values", () => {
    expect(snapToTick(70.004, 0.01)).toEqual({ ticks: 7000, price: 70 });
    expect(snapToTick(46_400.6, 1)).toEqual({ ticks: 46_401, price: 46_401 });
    const q = buildQuote(snapshot(), req({ upper: 70.004, lower: 57.996 }), opts);
    expect(q.levels.upper.price).toBe(70);
    expect(q.levels.lower.price).toBe(58);
  });

  it("rejects levels that do not straddle the mark (422)", () => {
    expect(() => buildQuote(snapshot(), req({ upper: 61, lower: 58 }), opts)).toThrow(expect.objectContaining({ status: 422, code: "LEVELS_CROSSED" }));
    expect(() => buildQuote(snapshot(), req({ upper: 70, lower: 62.03 }), opts)).toThrow(expect.objectContaining({ status: 422 }));
  });

  it("rejects levels that collapse onto one tick", () => {
    expect(() => buildQuote(snapshot(), req({ upper: 62.031, lower: 62.029 }), opts)).toThrow(expect.objectContaining({ status: 400 }));
  });
});

describe("guards (§4.3) and canary mode (D13)", () => {
  const issue = (q: ReturnType<typeof buildQuote>, code: string) => q.guards.issues.find((i) => i.code === code);

  it("±1 % is blocked by the cost guard with a widen hint between ±2 % and ±3 %", () => {
    const q = buildQuote(snapshot(), req({ upper: 62.65, lower: 61.41 }), opts);
    expect(q.bettable).toBe(false);
    expect(q.guards.status).toBe("blocked");
    const i = issue(q, "COST_BLOCK")!;
    expect(i).toMatchObject({ severity: "block", bypassed: false });
    expect(i.hint?.["minSymmetricDistance"]).toBeGreaterThan(0.02);
    expect(i.hint?.["minSymmetricDistance"]).toBeLessThan(0.03);
    expect(i.message).toMatch(/^Too close for SOL: widen to ≥ 2\.\d%\.$/);
  });

  it("±3 % warns (3.6 pts), ±5 % is clean", () => {
    const w = buildQuote(snapshot(), req({ upper: 62.03 * 1.03, lower: 62.03 * 0.97 }), opts);
    expect(w.guards.status).toBe("warn");
    expect(issue(w, "COST_WARN")?.message).toBe("Close levels cost more.");
    expect(w.bettable).toBe(true);
    const ok = buildQuote(snapshot(), req({ upper: 62.03 * 1.05, lower: 62.03 * 0.95 }), opts);
    expect(ok.guards.status).toBe("ok");
  });

  it("canary bypasses the cost block and the $5 product minimum", () => {
    const q = buildQuote(snapshot(), req({ upper: 62.65, lower: 61.41, stake: 3 }), { ...opts, canary: true });
    expect(q.canary).toBe(true);
    expect(q.bettable).toBe(true);
    expect(issue(q, "COST_BLOCK")).toMatchObject({ bypassed: true });
    expect(issue(q, "STAKE_BELOW_MIN")).toMatchObject({ bypassed: true });
    const normal = buildQuote(snapshot(), req({ stake: 3 }), opts);
    expect(issue(normal, "STAKE_BELOW_MIN")).toMatchObject({ bypassed: false });
    expect(normal.bettable).toBe(false);
  });

  it("canary never bypasses the 0.5 % minimum distance", () => {
    const q = buildQuote(snapshot(), req({ upper: 62.2, lower: 61.4 }), { ...opts, canary: true });
    expect(issue(q, "DISTANCE_TOO_CLOSE")).toMatchObject({ severity: "block", bypassed: false });
    expect(q.bettable).toBe(false);
  });

  it("canary bypasses the 50 % max distance (PLAN §4.3.3) but not the 30-day limit", () => {
    const far = req({ upper: 100, lower: 58 });
    expect(issue(buildQuote(snapshot(), far, opts), "DISTANCE_TOO_FAR")).toMatchObject({ bypassed: false });
    const c = buildQuote(snapshot(), far, { ...opts, canary: true });
    expect(issue(c, "DISTANCE_TOO_FAR")).toMatchObject({ bypassed: true });
    expect(issue(c, "TOO_LONG")).toMatchObject({ bypassed: false });
    expect(c.bettable).toBe(false);
  });

  it("stake cap $100, lot rule, max distance, 30-day duration", () => {
    expect(issue(buildQuote(snapshot(), req({ stake: 150 }), opts), "STAKE_ABOVE_MAX")).toBeDefined();
    const wide = buildQuote(snapshot(), req({ upper: 62.03 * 1.45, lower: 62.03 * 0.55 }), opts);
    expect(issue(wide, "TOO_LONG")?.hint?.["p90Days"]).toBeGreaterThan(30);
    expect(issue(buildQuote(snapshot(), req({ upper: 100, lower: 58 }), opts), "DISTANCE_TOO_FAR")).toBeDefined();
    const tiny = buildQuote(snapshot(), req({ stake: 0.3 }), { ...opts, canary: true });
    const lot = issue(tiny, "STAKE_BELOW_LOT_RULE")!;
    expect(lot.bypassed).toBe(false);
    expect(lot.hint?.["minStake"]).toBeGreaterThan(0.3);
    expect(() => buildQuote(snapshot(), req({ stake: 0.01 }), opts)).toThrow(expect.objectContaining({ status: 422 }));
  });

  it("paused market blocks", () => {
    const q = buildQuote(snapshot({ tradable: false }), req(), opts);
    expect(issue(q, "MARKET_HALTED")).toMatchObject({ severity: "block", bypassed: false });
  });

  it("minSymmetricDistance returns the block threshold boundary", () => {
    const x = minSymmetricDistance(snapshot(), "up", 10)!;
    const at = buildQuote(snapshot(), req({ upper: 62.03 * (1 + x), lower: 62.03 * (1 - x) }), opts);
    expect(at.guards.issues.find((i) => i.code === "COST_BLOCK")).toBeUndefined();
  });
});

describe("quoteRequestSchema", () => {
  it("accepts aliases and rejects junk", () => {
    expect(req({ direction: "up" }).direction).toBe("up");
    expect(quoteRequestSchema.safeParse({ symbol: "SOL", direction: "sideways", upper: 70, lower: 58, stake: 10 }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ symbol: "SOL", direction: "up", upper: 58, lower: 70, stake: 10 }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ symbol: "SOL", direction: "up", upper: 70, lower: 58, stake: -1 }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ symbol: "SOL", direction: "up", upper: 70, lower: 58, stake: 10, extra: 1 }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ symbol: "SOL", direction: "up", upper: 70, lower: 58, stake: 10, wallet: "not a key" }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Regression: the API used its own copy of the bet math (src/server/math/bet-math.ts, removed).
// Cases from packages/core/test/review.test.ts, run through the full POST /api/quote engine.
// ---------------------------------------------------------------------------

const ETH_PARAMS = { symbol: "ETH", tickSize: 100, baseLotsDecimals: 3, tickUsd: 0.1, lot: 0.001, niceStepUsd: 1 } as const;

/** Snapshot with a given mark, σ and funding (fractions per day). */
function stateSnapshot(mark: number, sigmaDay: number, fundingDay: number, funding7dMaxDay: number, params: Partial<MarketSnapshot["params"]> = {}): MarketSnapshot {
  const base = snapshot();
  return {
    ...base,
    params: { ...base.params, ...params },
    stats: { ...base.stats, sigmaDay, fundingDay, funding7dMaxDay },
    mark: { price: mark, slot: 1 },
  };
}

const blocks = (q: ReturnType<typeof buildQuote>) => q.guards.issues.filter((i) => i.severity === "block" && !i.bypassed).map((i) => i.code);

describe("regression: 'at least' uses the TP execution limit actually sent (W_min)", () => {
  it("SOL $70.03 / $58 up: TP limit floor(70.03·0.995/tick) = $69.67, not the raw $69.67985", () => {
    const q = buildQuote(snapshot(), req({ upper: 70.03 }), opts);
    const h = q.underTheHood;
    expect(h.order.greaterTrigger.executionPriceInTicks).toBe(6967);
    expect(h.targetExecutionPrice).toBe(69.67);
    const qty = h.size;
    const f = 0.00085;
    const N0 = qty * 62.03;
    const atLeast = (tp: number) => 10 + qty * (tp - 62.03) - f * N0 - f * qty * tp - h.estFunding.ifTarget;
    expect(q.outcomes.getBackIfTargetAtLeast).toBeCloseTo(atLeast(69.67), 3);
    // The old web math priced W_min at the raw band (no tick) and overstated it by ~1.5¢.
    expect(atLeast(70.03 * 0.995) - q.outcomes.getBackIfTargetAtLeast).toBeGreaterThan(0.01);
  });

  it("on-grid levels are unchanged (example A: at least $21.27)", () => {
    expect(Math.abs(buildQuote(snapshot(), req(), opts).outcomes.getBackIfTargetAtLeast - 21.27)).toBeLessThan(CENT);
  });
});

describe("regression: a quote can't promise more back if wrong than the stake (LOPSIDED)", () => {
  // ETH long, funding paid to longs, stop 50 % away, low σ: E[τ | stop] ≈ 800 days, so the funding
  // credit outweighs the stop loss. The old web guards let this through as bettable with
  // "get back $123.69 if wrong" on a $35.76 stake.
  const snap = stateSnapshot(769, 0.0143, -0.002337, 0.001413, ETH_PARAMS);
  const lopsided = req({ symbol: "ETH", upper: 774.3, lower: 384.8, stake: 35.76 });

  it("is blocked, and LOPSIDED is the only block", () => {
    const q = buildQuote(snap, lopsided, opts);
    expect(q.outcomes.getBackIfStop).toBeGreaterThan(q.stake.usd);
    expect(q.bettable).toBe(false);
    expect(q.guards.status).toBe("blocked");
    expect(blocks(q)).toEqual(["LOPSIDED"]);
  });

  it("canary does not bypass it", () => {
    const q = buildQuote(snap, lopsided, { ...opts, canary: true });
    expect(q.guards.issues.find((i) => i.code === "LOPSIDED")).toMatchObject({ severity: "block", bypassed: false });
    expect(q.bettable).toBe(false);
  });
});

describe("regression: liquidation is checked at the tick-rounded entry limit, also after retries", () => {
  /** Liquidation after stressed funding for a fill at the order's maxPriceInTicks. */
  const liqAtLimit = (q: ReturnType<typeof buildQuote>, s: MarketSnapshot) => {
    const h = q.underTheHood;
    const fill = h.order.maxPriceInTicks * s.params.tickUsd;
    return liqPrice({
      direction: h.side === "long" ? "up" : "down", entry: fill, size: h.size, stake: q.stake.usd, fee: s.params.feePerSide,
      maintenance: s.params.maintenance, fundingDrain: h.fundingStressPerDay * h.size * fill * q.timing.p90Days,
    });
  };

  // SOL at $0.72, long: liquidation after stressed funding passes at P_in for every N ← 0.97ᵏ·N
  // retry, but a fill at ceil(P_in) = $0.73 still breaches L* = $0.6633. The old web shrink()
  // re-checked only P_in, so the first retry returned ok and the quote was bettable.
  const snap = stateSnapshot(0.72, 0.08941017504781484, 0.0013239571917802095, 0.0014230521221179516);
  const near = req({ upper: 0.79, lower: 0.67, stake: 7.98 });

  it("near the boundary: blocked by LIQUIDATION_CHECK only", () => {
    const q = buildQuote(snap, near, opts);
    expect(q.underTheHood.liquidationAfterStress).toBeLessThanOrEqual(q.underTheHood.liquidationBound); // P_in check passes
    expect(liqAtLimit(q, snap)).toBeGreaterThan(q.underTheHood.liquidationBound); // the legal limit fill does not
    expect(blocks(q)).toEqual(["LIQUIDATION_CHECK"]);
    expect(q.bettable).toBe(false);
  });

  it("canary never bypasses it", () => {
    const q = buildQuote(snap, near, { ...opts, canary: true });
    expect(q.guards.issues.find((i) => i.code === "LIQUIDATION_CHECK")).toMatchObject({ severity: "block", bypassed: false });
    expect(q.bettable).toBe(false);
  });

  it("SOL $6.72 short: one retry fixes it and the quoted size is safe at the entry limit", () => {
    const s = stateSnapshot(6.72, 0.0909, -0.002047, 0.002522);
    const q = buildQuote(s, req({ direction: "down", upper: 8.39, lower: 6.07, stake: 37.98 }), opts);
    expect(q.underTheHood.order.maxPriceInTicks).toBe(669);
    expect(q.underTheHood.lots).toBe(1789); // 1844 lots at full size fail the entry-limit check
    expect(liqAtLimit(q, s)).toBeGreaterThanOrEqual(q.underTheHood.liquidationBound);
    expect(q.bettable).toBe(true);
  });
});
