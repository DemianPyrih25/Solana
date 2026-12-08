/**
 * Hitting-time distribution of the first touch of U or L (PLAN §4.2; Appendix A `hit_dist`).
 *
 * Model: driftless Brownian motion in log price with daily volatility σ, started β above the
 * lower barrier in a corridor of width w = α + β (α = ln U/P0, β = ln P0/L). Times in days.
 *
 * Note (§4.2): these τ formulas assume a driftless *log* price while P (probability.ts) assumes
 * a driftless *price*. The inconsistency is under 1 % for the ranges we allow; we keep both
 * because they match the reference algorithm and the displayed copy.
 */

/** Number of odd terms in the survival series (n = 1, 3, …, 399), as in Appendix A. */
const SERIES_TERMS_MAX_N = 400;
/** Bisection iterations for quantiles, as in Appendix A. */
const BISECTION_STEPS = 100;

export interface HittingTimes {
  /** E[τ] = α·β/σ² (days). */
  readonly mean: number;
  /** E[τ | up first] = (w² − β²)/(3σ²). */
  readonly meanIfUp: number;
  /** E[τ | down first] = β(2w − β)/(3σ²). */
  readonly meanIfDown: number;
  /** Median: solves 1 − S(t) = 0.5. */
  readonly median: number;
  /** 90th percentile H: solves 1 − S(t) = 0.9; used as the funding horizon (§4.1). */
  readonly p90: number;
  /** Probability of settling within 1 day, 1 − S(1). */
  readonly within1d: number;
  /** Probability of settling within 7 days, 1 − S(7). */
  readonly within7d: number;
}

/**
 * Survival S(t) = Σ_{n odd} 4/(nπ) · sin(nπβ/w) · exp(−n²π²σ²t/(2w²)) (§4.2):
 * probability that neither level has been touched by day t.
 */
export function survival(alpha: number, beta: number, sigma: number, t: number): number {
  return survivalSeries(alpha, beta, sigma)(t);
}

/**
 * S(·) with the t-independent factors precomputed (the quantile bisection evaluates it ~200
 * times). Same operations in the same order as Appendix A, so results are bit-for-bit equal.
 */
export function survivalSeries(alpha: number, beta: number, sigma: number): (t: number) => number {
  const w = alpha + beta;
  const twoW2 = 2 * w * w;
  const coef: number[] = [];
  const rate: number[] = [];
  for (let n = 1; n < SERIES_TERMS_MAX_N; n += 2) {
    coef.push((4 / (n * Math.PI)) * Math.sin((n * Math.PI * beta) / w));
    rate.push(-((n * Math.PI) ** 2) * sigma ** 2);
  }
  return (t: number) => {
    let s = 0;
    for (let k = 0; k < coef.length; k++) s += coef[k]! * Math.exp((rate[k]! * t) / twoW2);
    return s;
  };
}

/** Quantile: smallest t with 1 − S(t) ≥ p, by bisection on [0, 50·α·β/σ²] (Appendix A `q`). */
export function hittingQuantile(alpha: number, beta: number, sigma: number, p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError("hittingQuantile: p must be in (0, 1)");
  const S = survivalSeries(alpha, beta, sigma);
  let lo = 0;
  let hi = ((alpha * beta) / sigma ** 2) * 50;
  for (let i = 0; i < BISECTION_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (1 - S(mid) < p) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Full hitting-time summary for mark P0, levels U > P0 > L and daily σ (§4.2). */
export function hittingTimes(mark: number, upper: number, lower: number, sigma: number): HittingTimes {
  if (!(upper > mark && mark > lower && lower > 0)) {
    throw new RangeError("hittingTimes: need upper > mark > lower > 0");
  }
  if (!(sigma > 0)) throw new RangeError("hittingTimes: sigma must be > 0");
  const alpha = Math.log(upper / mark);
  const beta = Math.log(mark / lower);
  const w = alpha + beta;
  const s2 = sigma ** 2;
  return {
    mean: (alpha * beta) / s2,
    meanIfUp: (w * w - beta * beta) / (3 * s2),
    meanIfDown: (beta * (2 * w - beta)) / (3 * s2),
    median: hittingQuantile(alpha, beta, sigma, 0.5),
    p90: hittingQuantile(alpha, beta, sigma, 0.9),
    within1d: 1 - survivalSeries(alpha, beta, sigma)(1),
    within7d: 1 - survivalSeries(alpha, beta, sigma)(7),
  };
}
