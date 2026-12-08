/**
 * Levels, guards and limits (PLAN §4.3, D13).
 *
 * Canary mode (D13, operator allow-list) bypasses the cost block, the 50 % max distance and the
 * $5 product minimum stake. It never bypasses the 0.5 % minimum distance, the lot rule, the
 * duration limit, the leverage limit, the no-payoff / lopsided checks or the liquidation check.
 */

export type GuardSeverity = "warn" | "block";

export type GuardCode =
  | "LEVEL_CROSSED"
  | "INVALID_INPUT"
  | "TOO_CLOSE"
  | "TOO_FAR"
  | "COST_HIGH"
  | "COST_TOO_HIGH"
  | "NO_PAYOFF"
  | "LOPSIDED"
  | "TOO_SLOW"
  | "LEVERAGE_ABOVE_MAX"
  | "LOTS_BELOW_MIN"
  | "STAKE_BELOW_MIN"
  | "STAKE_ABOVE_MAX"
  | "LIQUIDATION_UNSAFE";

export interface GuardIssue {
  readonly code: GuardCode;
  readonly severity: GuardSeverity;
  /** User-facing copy (§4.3, §5.2 F4/F5). */
  readonly message: string;
}

export interface GuardConfig {
  /** Per-level minimum distance a, b (0.5 %); applies to canary too. */
  readonly minDistance: number;
  /** Per-level maximum distance (50 %); bypassed for canary. */
  readonly maxDistance: number;
  /** Overhead π − P (probability points) above which we warn (3). */
  readonly costWarnPts: number;
  /** Overhead above which we block (5); canary bypasses the block (still warned). */
  readonly costBlockPts: number;
  /** Max 90th-percentile hitting time H in days (30). */
  readonly maxHorizonDays: number;
  /** Minimum base lots (20: rounding error < 5 %). */
  readonly minLots: number;
  /** Product minimum stake in USDC ($5 MVP); the lot rule may raise it. */
  readonly minStake: number;
  /** MVP stake cap ($100). */
  readonly maxStake: number;
}

export const DEFAULT_GUARDS: GuardConfig = Object.freeze({
  minDistance: 0.005,
  maxDistance: 0.5,
  costWarnPts: 3,
  costBlockPts: 5,
  maxHorizonDays: 30,
  minLots: 20,
  minStake: 5,
  maxStake: 100,
});

export interface GuardInput {
  readonly symbol: string;
  readonly mark: number;
  readonly upper: number;
  readonly lower: number;
  readonly stake: number;
  /** Overhead π − P in probability points (§4.3.4). */
  readonly overheadPts: number;
  /** Net gain W if the target hits first (§4.5). π is meaningless when W ≤ 0. */
  readonly win: number;
  /**
   * Net loss Lo if the stop hits first (§4.5). When Lo ≤ 0 the expected funding credit exceeds the
   * stop loss, so "get back if wrong" ≥ stake and π = Lo/(W+Lo) leaves (0, 1).
   */
  readonly loss?: number;
  /** 90th-percentile hitting time H (days). */
  readonly horizonDays: number;
  readonly lots: number;
  /** Leverage at mark N/C. */
  readonly leverage: number;
  readonly maxLeverage: number;
  /** Sizing liquidation check (§4.4): liq after stressed funding at the worst fill beyond L* (long) or U* (short). */
  readonly liquidationOk: boolean;
  /** Lot-rule minimum stake 20·lot·P_in·D (§4.3.7). */
  readonly lotRuleMinStake: number;
  /** Suggested symmetric distance (percent) that brings the cost under the block, if known. */
  readonly widenToPct?: number;
  readonly canary?: boolean;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (x: number) => `$${(Math.ceil(x * 100) / 100).toFixed(2)}`;

/** §4.3.2: reject if P0 ≥ U or P0 ≤ L (at quote time and again at build time). */
export function levelsCrossed(mark: number, upper: number, lower: number): boolean {
  return !(mark < upper && mark > lower);
}

/** Minimum stake = max(product minimum, lot rule) (§4.3.7); canary skips the product minimum. */
export function minStake(lotRuleMinStake: number, canary = false, cfg: GuardConfig = DEFAULT_GUARDS): number {
  return canary ? lotRuleMinStake : Math.max(cfg.minStake, lotRuleMinStake);
}

/** Evaluate §4.3 guards 2–7 plus the §4.4 liquidation check. */
export function evaluateGuards(i: GuardInput, cfg: GuardConfig = DEFAULT_GUARDS): GuardIssue[] {
  const issues: GuardIssue[] = [];
  const canary = i.canary ?? false;
  const add = (code: GuardCode, severity: GuardSeverity, message: string) => issues.push({ code, severity, message });

  if (levelsCrossed(i.mark, i.upper, i.lower)) {
    add("LEVEL_CROSSED", "block", "Price is already past one of your levels. Pick new levels.");
    return issues;
  }

  const a = (i.upper - i.mark) / i.mark;
  const b = (i.mark - i.lower) / i.mark;
  if (a < cfg.minDistance || b < cfg.minDistance) {
    add("TOO_CLOSE", "block", `Each level must be at least ${pct(cfg.minDistance)} from the price.`);
  }
  if (!canary && (a > cfg.maxDistance || b > cfg.maxDistance)) {
    add("TOO_FAR", "block", `Each level must be within ${pct(cfg.maxDistance)} of the price.`);
  }

  if (!(i.win > 0)) {
    // Fees and expected funding eat the whole upside (e.g. a very close target with heavy
    // funding): π = Lo/(W+Lo) leaves (0, 1) and the cost guard can't see it. Never bypassed.
    add("NO_PAYOFF", "block", "These levels can't pay more than they cost. Move your target further away.");
  } else if (i.loss !== undefined && !(i.loss > 0)) {
    // Lo ≤ 0: the spot funding credit over E[τ | stop first] outweighs the stop loss (a far stop on
    // the funding-receiving side with low σ: E[τ | stop] can be hundreds of days). The ticket would
    // promise more back if wrong than the stake, and the cost guard can't see it. Never bypassed.
    add("LOPSIDED", "block", "These levels are too lopsided to quote. Move your stop closer.");
  } else if (i.overheadPts > cfg.costBlockPts && !canary) {
    const widen = i.widenToPct !== undefined ? `: widen to ≥ ${i.widenToPct.toFixed(1)}%` : "";
    add("COST_TOO_HIGH", "block", `Too close for ${i.symbol}${widen}`);
  } else if (i.overheadPts > cfg.costWarnPts) {
    add("COST_HIGH", "warn", "Close levels cost more");
  }

  if (i.horizonDays > cfg.maxHorizonDays) {
    add("TOO_SLOW", "block", `Levels this far apart could take over ${cfg.maxHorizonDays} days. Move them closer.`);
  }
  if (i.leverage > i.maxLeverage) {
    add("LEVERAGE_ABOVE_MAX", "block", "Can't place this bet safely right now.");
  }

  const min = minStake(i.lotRuleMinStake, canary, cfg);
  if (i.stake < min || i.lots < cfg.minLots) {
    add(i.lots < cfg.minLots ? "LOTS_BELOW_MIN" : "STAKE_BELOW_MIN", "block", `Minimum stake for these levels is ${usd(min)}.`);
  }
  if (i.stake > cfg.maxStake) {
    add("STAKE_ABOVE_MAX", "block", `Maximum stake is ${usd(cfg.maxStake)}.`);
  }

  if (!i.liquidationOk) {
    add("LIQUIDATION_UNSAFE", "block", "Can't place this bet safely right now.");
  }
  return issues;
}

/** True when any issue blocks the bet. */
export function isBlocked(issues: readonly GuardIssue[]): boolean {
  return issues.some((x) => x.severity === "block");
}
