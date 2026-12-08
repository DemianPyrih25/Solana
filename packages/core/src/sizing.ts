/**
 * Sizing: the core formula (PLAN §4.4, D2; Appendix A `bet`, sizing half).
 *
 * Every constraint is checked at the WORST allowed fill P_in = P0·(1±ε), with a funding drain
 * at the stressed rate φ_s over the 90th-percentile hitting time H already deducted, so that
 * liquidation stays beyond the stop by the gap buffer δ even in the bad case.
 */
import { entryLimitTicks } from "./orders";
import { DEFAULT_CONFIG, feePerSide, type BetConfig, type Direction, type MarketParams } from "./types";

/** Lots are floored with this slack, as in Appendix A (`floor(N/(P_in·lot) + 1e-9)`). */
const LOT_FLOOR_EPS = 1e-9;

export interface LiquidationInput {
  readonly direction: Direction;
  /** Entry price of the position (use P_in, the worst allowed fill, for safety checks). */
  readonly entry: number;
  /** Size in base units, q = lots·lot. */
  readonly size: number;
  /** Stake C moved into the isolated account. */
  readonly stake: number;
  /** Fee per side f. */
  readonly fee: number;
  /** Maintenance margin per $ notional m. */
  readonly maintenance: number;
  /** Funding drained from collateral, in USD (φ_s·N_w·H for the stressed check; 0 at entry). */
  readonly fundingDrain?: number;
}

/** Collateral left after the open fee and funding drain: C − f·N_w − drain. */
function equity(i: LiquidationInput): number {
  return i.stake - i.fee * (i.size * i.entry) - (i.fundingDrain ?? 0);
}

/**
 * Liquidation price (§4.4):
 * long  P_liq = (q·P_in − (C − f·N_w − drain)) / (q·(1−m));
 * short P_liq = (q·P_in + C − f·N_w − drain) / (q·(1+m)).
 */
export function liqPrice(i: LiquidationInput): number {
  const q = i.size;
  return i.direction === "up"
    ? (q * i.entry - equity(i)) / (q * (1 - i.maintenance))
    : (q * i.entry + equity(i)) / (q * (1 + i.maintenance));
}

/**
 * Bankruptcy price including the close fee (§4.4):
 * long  P_bk = (q·P_in − (C − f·N_w − drain)) / (q·(1−f));
 * short P_bk = (q·P_in + C − f·N_w − drain) / (q·(1+f)).
 */
export function bankruptcy(i: LiquidationInput): number {
  const q = i.size;
  return i.direction === "up"
    ? (q * i.entry - equity(i)) / (q * (1 - i.fee))
    : (q * i.entry + equity(i)) / (q * (1 + i.fee));
}

export interface SizingInput {
  readonly direction: Direction;
  /** Current mark P0. */
  readonly mark: number;
  readonly upper: number;
  readonly lower: number;
  /** Stake C in USDC. */
  readonly stake: number;
  readonly market: MarketParams;
  /** Funding horizon H in days (90th-percentile hitting time, §4.1). */
  readonly horizonDays: number;
  /** Stressed funding φ_s per day (§4.1). */
  readonly stressedFundingPerDay: number;
  readonly config?: BetConfig;
  /**
   * Multiplier on N for the §4.4 check-3 retries (N ← 0.97·N). Applied after the caps, before
   * flooring to lots; every figure and check below (incl. the entry-limit check) uses the result.
   * Default 1. Prefer {@link sizeWithRetry}.
   */
  readonly notionalScale?: number;
}

export type SizeBinding = "liquidation" | "initialMargin" | "maxSize" | "openInterest";

export interface Sizing {
  readonly direction: Direction;
  /** Worst allowed entry P_in = P0·(1+ε) long, P0·(1−ε) short. */
  readonly worstEntry: number;
  /** Liquidation bound: L* = L·(1−δ) long, U* = U·(1+δ) short. */
  readonly liqBound: number;
  /** D: loss per $ notional at the liquidation bound, incl. fees and stressed funding. */
  readonly denominator: number;
  /** N_liq = C/D. */
  readonly notionalLiq: number;
  /** N_im = C·Lmax/(1 + f·Lmax). */
  readonly notionalIm: number;
  /** Chosen notional N = min(N_liq, N_im, caps). */
  readonly notional: number;
  readonly binding: SizeBinding;
  readonly lots: number;
  /** q = lots·lot (base units). */
  readonly size: number;
  /** N_w = q·P_in (notional at the worst fill). */
  readonly notionalWorst: number;
  /** Liquidation at the worst fill, at entry. NaN when lots = 0. */
  readonly liqAtEntry: number;
  /** Liquidation at the worst fill after the stressed funding drain; must be beyond liqBound. */
  readonly liqAfterFunding: number;
  /** Bankruptcy price incl. close fee, after the stressed funding drain. */
  readonly bankruptcy: number;
  /**
   * Entry limit price actually sent (§4.6 `maxPriceInTicks`·tick): ceil(P_in) long, floor(P_in)
   * short, i.e. up to one tick WORSE than P_in. Phoenix may fill there.
   */
  readonly entryLimit: number;
  /** Liquidation after the stressed funding drain for a fill at {@link entryLimit}. NaN when lots = 0. */
  readonly liqAtEntryLimit: number;
  /**
   * lots > 0 and the liquidation after stressed funding is beyond the bound (≤ L* long, ≥ U* short)
   * both at P_in (§4.4) and at the tick-rounded entry limit (the true worst allowed fill).
   */
  readonly ok: boolean;
  /** Fee per side used. */
  readonly fee: number;
}

/** Worst allowed entry P_in (§4.4). */
export function worstEntry(mark: number, direction: Direction, entrySlippage: number): number {
  return direction === "up" ? mark * (1 + entrySlippage) : mark * (1 - entrySlippage);
}

/** Sizing for either direction (§4.4). Prefer {@link sizeLong} / {@link sizeShort} at call sites. */
export function size(input: SizingInput): Sizing {
  const { direction, mark, upper, lower, stake: C, market, horizonDays: H } = input;
  const config = input.config ?? DEFAULT_CONFIG;
  const f = feePerSide(market, config);
  const m = market.maintenance;
  const phiS = input.stressedFundingPerDay;
  const Pin = worstEntry(mark, direction, config.entrySlippage);

  let bound: number;
  let D: number;
  if (direction === "up") {
    bound = lower * (1 - config.gapBuffer);
    D = 1 - bound / Pin + ((m + f) * bound) / Pin + f + phiS * H;
  } else {
    bound = upper * (1 + config.gapBuffer);
    D = bound / Pin - 1 + ((m + f) * bound) / Pin + f + phiS * H;
  }

  const notionalLiq = C / D;
  const notionalIm = (C * market.maxLeverage) / (1 + f * market.maxLeverage);
  let N = Math.min(notionalLiq, notionalIm);
  let binding: SizeBinding = notionalLiq <= notionalIm ? "liquidation" : "initialMargin";
  let lots = Math.floor(N / (Pin * market.lot) + LOT_FLOOR_EPS);
  if (market.maxSizeLots !== undefined && market.maxSizeLots < lots) {
    lots = market.maxSizeLots;
    N = lots * market.lot * Pin;
    binding = "maxSize";
  }
  if (market.oiRoomLots !== undefined && market.oiRoomLots < lots) {
    lots = Math.max(0, Math.floor(market.oiRoomLots));
    N = lots * market.lot * Pin;
    binding = "openInterest";
  }
  const scale = input.notionalScale ?? 1;
  if (scale < 1) {
    N *= scale;
    lots = Math.min(lots, Math.max(0, Math.floor(N / (Pin * market.lot) + LOT_FLOOR_EPS)));
  }
  const q = lots * market.lot;
  const Nw = q * Pin;
  const base = { direction, entry: Pin, size: q, stake: C, fee: f, maintenance: m } as const;
  const drain = phiS * Nw * H;
  const liqAtEntry = lots > 0 ? liqPrice(base) : Number.NaN;
  const liqAfterFunding = lots > 0 ? liqPrice({ ...base, fundingDrain: drain }) : Number.NaN;
  const bk = lots > 0 ? bankruptcy({ ...base, fundingDrain: drain }) : Number.NaN;
  // §4.6 rounds the entry limit outward, so the worst fill Phoenix accepts can be up to one tick
  // beyond P_in. §4.4 requires the check at the worst allowed fill, so check there too. For SOL,
  // ETH and BTC at today's prices the extra close-fee term in D leaves more than a tick of slack;
  // the check only bites where tick/price is large (e.g. SOL under ~$12).
  const entryLimit = market.tick > 0 ? entryLimitTicks(direction, Pin, market.tick) * market.tick : Pin;
  const liqAtEntryLimit =
    lots > 0 ? liqPrice({ ...base, entry: entryLimit, fundingDrain: phiS * q * entryLimit * H }) : Number.NaN;
  const beyond = (p: number) => (direction === "up" ? p <= bound : p >= bound);
  const ok = lots > 0 && beyond(liqAfterFunding) && beyond(liqAtEntryLimit);

  return {
    direction,
    worstEntry: Pin,
    liqBound: bound,
    denominator: D,
    notionalLiq,
    notionalIm,
    notional: N,
    binding,
    lots,
    size: q,
    notionalWorst: Nw,
    liqAtEntry,
    liqAfterFunding,
    bankruptcy: bk,
    entryLimit,
    liqAtEntryLimit,
    ok,
    fee: f,
  };
}

/** §4.4 check 3: shrink N by `shrink` per attempt, at most `attempts` times, before refusing. */
export interface LiquidationRetry {
  readonly attempts: number;
  readonly shrink: number;
}

/** PLAN §4.4 check 3: N ← 0.97·N, up to 3 times. */
export const PLAN_LIQUIDATION_RETRY: LiquidationRetry = Object.freeze({ attempts: 3, shrink: 0.97 });

/**
 * {@link size} with the §4.4 check-3 retries: while the liquidation check fails, resize with
 * N ← shrink^k·N (k = 1…attempts). Each retry is a full {@link size} call, so the P_in and the
 * entry-limit checks, bankruptcy and every other figure are recomputed for the smaller size. A
 * retry that would floor to 0 lots stops the loop and the last (failing) sizing is returned, so
 * callers see the liquidation block rather than a bogus "stake too small".
 */
export function sizeWithRetry(input: SizingInput, retry?: LiquidationRetry): Sizing {
  let s = size(input);
  if (retry === undefined) return s;
  const base = input.notionalScale ?? 1;
  for (let k = 1; !s.ok && s.lots > 0 && k <= retry.attempts; k++) {
    const next = size({ ...input, notionalScale: base * retry.shrink ** k });
    if (next.lots === 0) break;
    s = next;
  }
  return s;
}

/** Long, "up first": TP at U, SL at L (§4.4). */
export function sizeLong(input: Omit<SizingInput, "direction">): Sizing {
  return size({ ...input, direction: "up" });
}

/** Short, "down first": TP at L, SL at U (§4.4). */
export function sizeShort(input: Omit<SizingInput, "direction">): Sizing {
  return size({ ...input, direction: "down" });
}

/**
 * Minimum stake from the lot rule (§4.3.7): below it fewer than 20 lots fit and rounding error
 * exceeds 5 %. §4.3.7 writes 20·lot·P_in·D, which holds while the liquidation constraint binds.
 * When the initial-margin cap binds (N_im < N_liq: very close levels), N/C = Lmax/(1 + f·Lmax)
 * instead, so the per-$ cost is (1 + f·Lmax)/Lmax = D·N_liq/N_im > D. Using D alone there would
 * advertise a minimum stake that still yields fewer than 20 lots.
 */
export function lotRuleMinStake(
  sizing: Pick<Sizing, "worstEntry" | "denominator" | "notionalLiq" | "notionalIm">,
  lot: number,
  minLots = 20,
): number {
  const costPerNotional = sizing.denominator * Math.max(1, sizing.notionalLiq / sizing.notionalIm);
  return minLots * lot * sizing.worstEntry * costPerNotional;
}
