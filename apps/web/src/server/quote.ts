/**
 * Quote engine for POST /api/quote (PLAN §4, §7.4). The server recomputes everything from
 * Phoenix data; the client only supplies {symbol, direction, upper, lower, stake[, wallet]}.
 *
 * All bet math — sizing with the §4.4 check-3 retries, outcomes, order ticks, guards and the
 * widen hint — comes from `quote()` in @before/core, the single source of truth. This file only
 * validates the request, snaps levels (§4.3.1), rejects crossed levels (§4.3.2), adds the
 * market-halted guard, and maps core's result onto the API contract (src/lib/api-types.ts).
 *
 * Canary wallets (D13): core decides what canary lifts (cost block, 50 % max distance, $5 product
 * minimum). Never the liquidation check, the 0.5 % per-level minimum, the lot rule, the no-payoff /
 * lopsided checks, the leverage limit, the cap or the duration limit. The API reports a lifted
 * block as `bypassed: true` rather than hiding it.
 */
import {
  DEFAULT_CONFIG,
  fromTicks,
  minStake as coreMinStake,
  minSymmetricDistancePct,
  quote as coreQuote,
  toTicks,
  type BetConfig,
  type Direction,
  type GuardConfig,
  type GuardIssue as CoreIssue,
  type Quote as CoreQuote,
  type QuoteInput,
} from "@before/core";
import { z } from "zod";
import type { BetDirection, GuardIssue, QuoteResponse } from "@/lib/api-types";
import { FIRST_BET_SETUP_SOL } from "@/lib/setup-cost";
import { BET_PARAMS, GUARDS, OFF_STAKE_COSTS, TTL } from "./config";
import { ApiError } from "./http";
import type { MarketSnapshot } from "./markets";

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const BASE58_PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const quoteRequestSchema = z
  .object({
    symbol: z.string().trim().min(1).max(12),
    direction: z.enum(["up_first", "down_first", "up", "down"]),
    upper: z.number().finite().positive(),
    lower: z.number().finite().positive(),
    stake: z.number().finite().positive().max(1_000_000),
    wallet: z.string().regex(BASE58_PUBKEY, "wallet must be a base58 public key").optional(),
  })
  .strict()
  .refine((r) => r.upper > r.lower, { message: "upper must be above lower", path: ["upper"] });

export type QuoteRequest = z.infer<typeof quoteRequestSchema>;

export const toDirection = (d: QuoteRequest["direction"]): Direction => (d === "up" || d === "up_first" ? "up" : "down");
const toBetDirection = (d: Direction): BetDirection => (d === "up" ? "up_first" : "down_first");

// ---------------------------------------------------------------------------
// Rounding helpers (floats are display-only)
// ---------------------------------------------------------------------------

const round = (x: number, dp: number): number => {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
};
const usd = (x: number) => round(x, 4);
const px = (x: number) => round(x, 6);
const frac = (x: number) => round(x, 6);
const days = (x: number) => round(x, 4);
const ceilCents = (x: number) => Math.ceil(x * 100 - 1e-9) / 100;
const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const dollars = (x: number) => (Number.isInteger(x) ? `$${x}` : `$${x.toFixed(2)}`);

/** Snaps a USD price to the market tick (core `toTicks`/`fromTicks`); returns integer ticks and the clean price. */
export function snapToTick(price: number, tickUsd: number): { ticks: number; price: number } {
  const ticks = toTicks(price, tickUsd);
  return { ticks, price: fromTicks(ticks, tickUsd) };
}

// ---------------------------------------------------------------------------
// Computation (all in @before/core)
// ---------------------------------------------------------------------------

/** §4.1 / Appendix A constants with this deployment's builder fee. */
export function betConfig(s: MarketSnapshot): BetConfig {
  return {
    ...DEFAULT_CONFIG,
    builderFee: s.params.builderFee,
    gapBuffer: BET_PARAMS.delta,
    entrySlippage: BET_PARAMS.eps,
    tpSlippage: BET_PARAMS.sTp,
    slSlippage: BET_PARAMS.sSl,
    fundingFloorPerDay: BET_PARAMS.phiFloor,
    slBand: BET_PARAMS.slBand,
    tpBand: BET_PARAMS.tpBand,
  };
}

/** §4.3 limits from ./config in core's shape. */
export const GUARD_CONFIG: GuardConfig = Object.freeze({
  minDistance: GUARDS.minDistance,
  maxDistance: GUARDS.maxDistance,
  costWarnPts: GUARDS.warnOverheadPts,
  costBlockPts: GUARDS.blockOverheadPts,
  maxHorizonDays: GUARDS.maxP90Days,
  minLots: GUARDS.minLots,
  minStake: GUARDS.productMinStakeUsd,
  maxStake: GUARDS.maxStakeUsd,
});

/** Core quote input for already-snapped levels. */
function quoteInput(s: MarketSnapshot, direction: Direction, upper: number, lower: number, stake: number): QuoteInput {
  const p = s.params;
  return {
    direction,
    upper,
    lower,
    stake,
    market: {
      symbol: p.symbol,
      lot: p.lot,
      tick: p.tickUsd,
      maintenance: p.maintenance,
      maxLeverage: p.maxLeverage,
      takerFee: p.takerFee,
      maxSizeLots: p.tier1MaxLots,
      ...(p.openInterestLots === null ? {} : { oiRoomLots: p.oiCapLots - p.openInterestLots }),
    },
    state: {
      mark: s.mark.price,
      sigma: s.stats.sigmaDay,
      fundingPerDay: s.stats.fundingDay,
      funding7dMaxPerDay: s.stats.funding7dMaxDay,
    },
    config: betConfig(s),
    guards: GUARD_CONFIG,
    liquidationRetry: { attempts: GUARDS.liqRetries, shrink: GUARDS.liqShrink },
    // Levels arrive snapped (snapToTick uses core's toTicks/fromTicks, so core's re-snap is a
    // no-op); leaving snapping on makes the widen search price inward-snapped levels.
    snapLevels: true,
  };
}

function mustQuote(input: QuoteInput): CoreQuote {
  const r = coreQuote(input);
  if (r.kind === "quote") return r;
  const crossed = r.issues.some((i) => i.code === "LEVEL_CROSSED");
  if (crossed) throw new ApiError(422, "LEVELS_CROSSED", r.issues[0]?.message ?? "Levels are crossed.", { mark: input.state.mark });
  // Request fields are validated above, so an invalid input here is bad market data.
  throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "Market data is incomplete right now. Try again shortly.", {
    issues: r.issues.map((i) => i.message),
  });
}

/**
 * Smallest symmetric distance ±x (fraction, 0.1 % steps) at which the overhead is at or below the
 * block threshold, for the "Too close for SOL: widen to ≥ X%" hint (core `minSymmetricDistancePct`,
 * priced at levels snapped inward to the tick).
 */
export function minSymmetricDistance(s: MarketSnapshot, d: Direction, stake: number): number | null {
  const P0 = s.mark.price;
  const pct = minSymmetricDistancePct(quoteInput(s, d, P0, P0, stake), GUARDS.blockOverheadPts);
  return pct === undefined ? null : round(pct / 100, 6);
}

export interface BuildQuoteOptions {
  canary: boolean;
  now: number;
}

export type QuoteBody = Omit<QuoteResponse, "quoteId" | "expiresAt">;

export function buildQuote(s: MarketSnapshot, req: QuoteRequest, opts: BuildQuoteOptions): QuoteBody {
  const direction = toDirection(req.direction);
  const { symbol, tickUsd } = s.params;
  const P0 = s.mark.price;
  const C = Math.round(req.stake * 100) / 100;

  const up = snapToTick(req.upper, tickUsd);
  const lo = snapToTick(req.lower, tickUsd);
  if (!(C > 0) || lo.ticks < 1 || !Number.isSafeInteger(up.ticks)) {
    throw new ApiError(400, "INVALID_INPUT", "Stake must be at least $0.01 and both levels at least one tick and within range.");
  }
  if (up.ticks <= lo.ticks) {
    throw new ApiError(400, "INVALID_INPUT", "After snapping to the tick, upper must still be above lower.");
  }
  const U = up.price;
  const L = lo.price;
  if (P0 >= U || P0 <= L) {
    throw new ApiError(422, "LEVELS_CROSSED", `${symbol} is at $${P0}: the upper level must be above it and the lower level below it.`, {
      mark: P0,
    });
  }

  // Strict quote (no canary): every guard that would fire for a normal wallet, with the widen hint.
  const input = quoteInput(s, direction, U, L, C);
  const q = mustQuote({ ...input, canary: false, suggestWiden: !opts.canary });
  const minStake = ceilCents(coreMinStake(q.lotRuleMinStake, opts.canary, GUARD_CONFIG));
  if (q.sizing.lots === 0) {
    throw new ApiError(422, "INVALID_INPUT", `Stake at least $${minStake.toFixed(2)} for this range.`, { minStake });
  }
  // Canary (D13): a strict block that core's canary evaluation drops is reported as bypassed.
  const canaryBlocks = opts.canary
    ? new Set(mustQuote({ ...input, canary: true, suggestWiden: false }).issues.filter((i) => i.severity === "block").map((i) => i.code))
    : null;
  const issues: GuardIssue[] = [];
  if (!s.tradable) {
    issues.push({ code: "MARKET_HALTED", severity: "block", bypassed: false, message: `${symbol} is paused by the exchange. Bets wait until it reopens.` });
  }
  for (const i of q.issues) {
    const bypassed = canaryBlocks !== null && i.severity === "block" && !canaryBlocks.has(i.code);
    issues.push(toApiIssue(i, q, symbol, minStake, bypassed));
  }
  const bettable = !issues.some((i) => i.severity === "block" && !i.bypassed);
  const status = !bettable ? "blocked" : issues.length > 0 ? "warn" : "ok";

  const isUp = direction === "up";
  const o = q.orders;
  const tp = { side: o.takeProfit.side, orderKind: "ioc", triggerPriceInTicks: o.takeProfit.triggerTicks, executionPriceInTicks: o.takeProfit.executionTicks } as const;
  const sl = { side: o.stopLoss.side, orderKind: "ioc", triggerPriceInTicks: o.stopLoss.triggerTicks, executionPriceInTicks: o.stopLoss.executionTicks } as const;
  const stakeNative = BigInt(Math.round(C * 1e6)).toString();
  const out = q.outcomes;

  return {
    ttlMs: TTL.quoteMs,
    bettable,
    canary: opts.canary,
    symbol,
    direction: toBetDirection(direction),
    mark: P0,
    markSlot: s.mark.slot,
    computedAt: new Date(opts.now).toISOString(),
    levels: {
      upper: { price: U, ticks: up.ticks, distance: frac(q.distances.a), role: isUp ? "target" : "stop" },
      lower: { price: L, ticks: lo.ticks, distance: frac(q.distances.b), role: isUp ? "stop" : "target" },
    },
    stake: { usd: C, native: stakeNative },
    chance: frac(q.chance),
    timing: {
      meanDays: days(q.timing.mean),
      meanIfUpDays: days(q.timing.meanIfUp),
      meanIfDownDays: days(q.timing.meanIfDown),
      medianDays: days(q.timing.median),
      p90Days: days(q.timing.p90),
      within1Day: frac(q.timing.within1d),
      over7Days: frac(1 - q.timing.within7d),
    },
    outcomes: {
      getBackIfTarget: usd(out.getBackIfTarget),
      getBackIfTargetAtLeast: usd(out.getBackIfTargetMin),
      getBackIfStop: usd(out.getBackIfStop),
      worstCase: 0,
      feesAndFunding: usd(out.cost),
    },
    guards: { status, issues },
    // One-time Solana rent a wallet NEW to Phoenix pays on its first real bet (item 14), measured from
    // real mainnet accounts in lib/setup-cost.ts. Not part of the stake; registered wallets skip it.
    costs: { ...OFF_STAKE_COSTS, firstBetSetupSol: FIRST_BET_SETUP_SOL },
    underTheHood: {
      side: isUp ? "long" : "short",
      lots: q.sizing.lots,
      size: Number(q.sizing.size.toPrecision(12)),
      notional: usd(q.notional),
      leverage: round(q.leverage, 2),
      worstEntry: px(q.sizing.worstEntry),
      liquidationAtWorstFill: px(q.sizing.liqAtEntry),
      liquidationAfterStress: px(q.sizing.liqAfterFunding),
      liquidationBound: px(q.sizing.liqBound),
      bankruptcy: px(q.sizing.bankruptcy),
      stopExecutionPrice: px(q.slExecutionPrice),
      targetExecutionPrice: px(o.takeProfit.executionTicks * tickUsd),
      atRisk: usd(out.loss),
      toWin: usd(out.win),
      centsPerDollar: round(out.impliedPrice * 100, 2),
      overheadPts: round(q.overheadPts, 2),
      fees: {
        open: usd(out.fees.open),
        closeAtTarget: usd(out.fees.closeAtTarget),
        closeAtStop: usd(out.fees.closeAtStop),
      },
      estFunding: { ifTarget: usd(out.funding.ifTarget), ifStop: usd(out.funding.ifStop) },
      fundingStressPerDay: frac(q.funding.stressedPerDay),
      builderRevenue: usd(out.builderRevenue),
      sigmaDay: frac(s.stats.sigmaDay),
      fundingPerDay: round(s.stats.fundingDay, 8),
      order: {
        side: o.side,
        numBaseLots: o.numBaseLots,
        minBaseLotsToFill: o.numBaseLots,
        maxPriceInTicks: o.entryLimitTicks,
        transferAmount: stakeNative,
        greaterTrigger: isUp ? tp : sl,
        lessTrigger: isUp ? sl : tp,
        sizePercent: 100,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Guards (§4.3): core decides; this maps core issues onto the API's codes, copy and hints.
// ---------------------------------------------------------------------------

/** Maps one core guard issue to the API contract. `minStake` is the caller's minimum (canary-aware). */
export function toApiIssue(i: CoreIssue, q: CoreQuote, symbol: string, minStake: number, bypassed: boolean): GuardIssue {
  const base = { severity: i.severity, bypassed: bypassed && i.severity === "block" } as const;
  switch (i.code) {
    case "TOO_CLOSE":
      return { ...base, code: "DISTANCE_TOO_CLOSE", message: `Each level must be at least ${pct1(GUARDS.minDistance)} from the current price.`, hint: { minDistance: GUARDS.minDistance } };
    case "TOO_FAR":
      return { ...base, code: "DISTANCE_TOO_FAR", message: `Each level must be within ${pct1(GUARDS.maxDistance)} of the current price.`, hint: { maxDistance: GUARDS.maxDistance } };
    case "COST_TOO_HIGH": {
      const x = q.widenToPct === undefined ? null : round(q.widenToPct / 100, 6);
      return {
        ...base,
        code: "COST_BLOCK",
        message: x === null ? `Too close for ${symbol}: widen the levels.` : `Too close for ${symbol}: widen to ≥ ${pct1(x)}.`,
        ...(x === null ? {} : { hint: { minSymmetricDistance: x } }),
      };
    }
    case "COST_HIGH":
      return { ...base, code: "COST_WARN", message: "Close levels cost more." };
    case "NO_PAYOFF":
    case "LOPSIDED":
    case "LEVERAGE_ABOVE_MAX":
      return { ...base, code: i.code, message: i.message };
    case "TOO_SLOW":
      return {
        ...base,
        code: "TOO_LONG",
        message: "This range could take over a month to settle. Bring the levels closer.",
        hint: { p90Days: days(q.timing.p90), maxDays: GUARDS.maxP90Days },
      };
    case "LOTS_BELOW_MIN":
      return { ...base, code: "STAKE_BELOW_LOT_RULE", message: `Stake at least $${minStake.toFixed(2)} for this range.`, hint: { minStake } };
    case "STAKE_BELOW_MIN": {
      const min = ceilCents(q.minStake);
      return { ...base, code: "STAKE_BELOW_MIN", message: `The minimum stake is ${dollars(min)}.`, hint: { minStake: min } };
    }
    case "STAKE_ABOVE_MAX":
      return { ...base, code: "STAKE_ABOVE_MAX", message: `The most you can stake is $${GUARDS.maxStakeUsd}.`, hint: { maxStake: GUARDS.maxStakeUsd } };
    case "LIQUIDATION_UNSAFE":
      return { ...base, code: "LIQUIDATION_CHECK", bypassed: false, message: "Can't place this bet safely right now." };
    case "LEVEL_CROSSED":
    case "INVALID_INPUT":
      // core only emits these in a rejected result, which mustQuote turns into an ApiError.
      throw new ApiError(500, "INTERNAL", `Unexpected guard ${i.code} on a computed quote.`);
  }
}
