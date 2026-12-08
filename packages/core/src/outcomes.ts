/**
 * Get-back amounts, fees and funding, displayed net (PLAN §4.5; Appendix A `bet`, display half).
 *
 * Display uses the expected fill P_f (= P0 at quote time) and SPOT funding φ; sizing used the
 * worst fill and stressed funding. The success card recomputes with the actual fill.
 */
import { tpExecutionTicks } from "./orders";
import { DEFAULT_CONFIG, type BetConfig, type Direction } from "./types";

export interface OutcomesInput {
  readonly direction: Direction;
  readonly upper: number;
  readonly lower: number;
  /** Stake C. */
  readonly stake: number;
  /** Position size q (base units). */
  readonly size: number;
  /** Expected (or actual) fill price P_f. */
  readonly fillPrice: number;
  /** Fee per side f (taker + builder). */
  readonly fee: number;
  /** Spot funding φ per day paid by longs (negative: shorts pay). */
  readonly fundingPerDay: number;
  /** E[τ | up first] and E[τ | down first] in days (§4.2). */
  readonly meanIfUp: number;
  readonly meanIfDown: number;
  /** Chance P of the target first for this direction (§4.2). */
  readonly chance: number;
  /** Notional that funding accrues on; defaults to N = q·P_f. */
  readonly fundingNotional?: number;
  /**
   * Tick size. When given, the "at least" amount uses the TP execution limit actually sent
   * (§4.6: floor(U·0.995/tick) long, ceil(L·1.005/tick) short), which can be up to one tick worse
   * than the raw U·(1−0.005). Without it, the raw band price is used (Appendix-A style).
   */
  readonly tick?: number;
  /** Extra cost already incurred (e.g. funding paid so far), deducted from both outcomes. */
  readonly sunkCost?: number;
  readonly config?: BetConfig;
}

export interface Outcomes {
  /** Net gain if the target hits first, W. */
  readonly win: number;
  /** W with the TP filled at its execution limit (0.5 % band): the "at least" amount. */
  readonly winMin: number;
  /** Net loss if the stop hits first, Lo = min(C, …). */
  readonly loss: number;
  /** True when Lo was capped at the stake. */
  readonly lossCapped: boolean;
  /** R_win = C + W: "If target first: get back ~$R_win". */
  readonly getBackIfTarget: number;
  /** C + W_min: "(at least $…)". */
  readonly getBackIfTargetMin: number;
  /** R_lose = C − Lo: "If stop first: get back $R_lose". */
  readonly getBackIfStop: number;
  /** Worst case when price gaps past the stop: 0. */
  readonly worstCase: 0;
  /** π = Lo/(W + Lo): drawer only, "¢ per $1 of payout". */
  readonly impliedPrice: number;
  /** EV = P·W − (1−P)·Lo. */
  readonly expectedValue: number;
  /** cost = −EV: "Fees + est. funding". */
  readonly cost: number;
  /** Expected builder revenue = builderFee·(N + P·q·exit_target + (1−P)·q·exit_stop). */
  readonly builderRevenue: number;
  /** Expected exit prices (level ± display slippage). */
  readonly exitAtTarget: number;
  readonly exitAtStop: number;
  readonly fees: { readonly open: number; readonly closeAtTarget: number; readonly closeAtStop: number };
  /** Expected funding cost (positive = this bet pays) if the target / stop hits first. */
  readonly funding: { readonly ifTarget: number; readonly ifStop: number };
}

/** §4.5 outcomes for one bet. Long and short mirror each other; shorts receive when φ > 0. */
export function outcomes(i: OutcomesInput): Outcomes {
  const config = i.config ?? DEFAULT_CONFIG;
  const { stake: C, size: q, fillPrice: Pf, fee: f, fundingPerDay: phi, chance: P } = i;
  const N0 = q * Pf;
  const Nf = i.fundingNotional ?? N0;
  const sunk = i.sunkCost ?? 0;
  const long = i.direction === "up";

  // Exit prices: target and stop, with the expected display slippage.
  const xTarget = long ? i.upper * (1 - config.tpSlippage) : i.lower * (1 + config.tpSlippage);
  const xStop = long ? i.lower * (1 - config.slSlippage) : i.upper * (1 + config.slSlippage);
  const targetLevel = long ? i.upper : i.lower;
  const xTargetMin =
    i.tick !== undefined && i.tick > 0
      ? tpExecutionTicks(i.direction, targetLevel, i.tick, config.tpBand) * i.tick
      : long ? targetLevel * (1 - config.tpBand) : targetLevel * (1 + config.tpBand);

  // Funding cost (positive = pays). Long pays φ; short receives φ (sign flipped).
  const fundTarget = long ? phi * Nf * i.meanIfUp : -(phi * Nf * i.meanIfDown);
  const fundStop = long ? phi * Nf * i.meanIfDown : -(phi * Nf * i.meanIfUp);

  const gross = (x: number) => (long ? q * (x - Pf) : q * (Pf - x));
  const winAt = (x: number) => gross(x) - f * N0 - f * q * x - fundTarget - sunk;
  const W = winAt(xTarget);
  const Wmin = winAt(xTargetMin);
  const lossRaw = -gross(xStop) + f * N0 + f * q * xStop + fundStop + sunk;
  const Lo = Math.min(C, lossRaw);
  const ev = P * W - (1 - P) * Lo;

  return {
    win: W,
    winMin: Wmin,
    loss: Lo,
    lossCapped: lossRaw > C,
    getBackIfTarget: C + W,
    getBackIfTargetMin: C + Wmin,
    getBackIfStop: C - Lo,
    worstCase: 0,
    impliedPrice: Lo / (W + Lo),
    expectedValue: ev,
    cost: -ev,
    builderRevenue: config.builderFee * (N0 + P * q * xTarget + (1 - P) * q * xStop),
    exitAtTarget: xTarget,
    exitAtStop: xStop,
    fees: { open: f * N0, closeAtTarget: f * q * xTarget, closeAtStop: f * q * xStop },
    funding: { ifTarget: fundTarget, ifStop: fundStop },
  };
}
