/**
 * Pure copy for the "Why X%?" explainer (no DOM): the step-2 ratio sentence, the settled run's note
 * and the footer's If right / If wrong amounts. Unit-tested in why-copy.test.ts.
 */
import { pct } from "@/lib/format";
import { outcomeCopy, type OutcomeAmounts } from "@/lib/outcomes";

/**
 * A ratio as people read it: one decimal below 10× ("2.4×", "1.5×", "2.0×"), whole from 10× up ("12×").
 * Never rounded to halves, so a real 2.42 never reads as a tidy-looking "2.5×".
 */
export function ratioText(r: number): string {
  if (!Number.isFinite(r)) return "∞×";
  return r < 9.95 ? `${r.toFixed(1)}×` : `${Math.round(r).toLocaleString("en-US")}×`;
}

/**
 * The Monte Carlo error of a share from `n` independent paths: one standard error, √(p(1 − p) / n).
 * At n = 1,000 and p ≈ 30 % that is about 1.45 pt.
 */
export function standardError(chance: number, n: number): number {
  const p = Math.min(1, Math.max(0, chance));
  return Math.sqrt((p * (1 - p)) / Math.max(1, n));
}

/**
 * A settled run "matches the formula" when it lands within two standard errors of b / (a + b) (about
 * 19 runs in 20 do; ≈ ±2.9 pt at 30 % with 1,000 paths). Never tighter than 1 pt.
 */
export function matchTolerance(chance: number, n: number): number {
  return Math.max(0.01, 2 * standardError(chance, n));
}

export function runMatches(simShare: number, chance: number, n: number): boolean {
  return Number.isFinite(simShare) && Math.abs(simShare - chance) <= matchTolerance(chance, n) + 1e-9;
}

/** "Simulated 29.4% · matches the formula" / "Simulated 33.9% · formula 28.6%" (desktop and phone alike). */
export function matchText(simShare: number, chance: number, n: number): string {
  return runMatches(simShare, chance, n) ? `Simulated ${pct(simShare)} · matches the formula` : `Simulated ${pct(simShare)} · formula ${pct(chance)}`;
}

/** The footer's amounts: the bet ticket's own format (profit / loss, then "get back $X"), same helper, same numbers. */
export type FooterAmounts = Pick<ReturnType<typeof outcomeCopy>, "right" | "wrong" | "backRight" | "backWrong">;

export function footerAmounts(stake: number, amounts: OutcomeAmounts | undefined): FooterAmounts | undefined {
  if (!amounts) return undefined;
  const { right, wrong, backRight, backWrong } = outcomeCopy(stake, amounts);
  return { right, wrong, backRight, backWrong };
}

export interface CloserInput {
  readonly symbol: string;
  /** Formatted prices ("$67"). */
  readonly target: string;
  readonly other: string;
  /** Distances to the target and to the other price. */
  readonly a: number;
  readonly b: number;
  /** Paths that touched the target / the other price first. */
  readonly targetCount: number;
  readonly otherCount: number;
  /** The run has landed: the split (and the frequency ratio from it) is evidence only then. */
  readonly done: boolean;
}

export interface CloserCopy {
  readonly line: string;
  readonly sentence: string;
  readonly short: string;
  /** far / near, from the real distances. */
  readonly distanceRatio: number;
  /** closer count / farther count once the run has landed, else null. */
  readonly frequencyRatio: number | null;
}

/**
 * Step 2: the closer price is touched first more often. The distance ratio comes from the real distances
 * (far / near); the frequency ratio from this run's counts (closer / farther), only once it has landed
 * (before that the sentence says "more often" without a number). `fit` picks the first phone wording that
 * fits on one line, or null to let the long form wrap.
 */
export function closerCopy(i: CloserInput, fit: (...variants: string[]) => string | null): CloserCopy {
  const { symbol, target, other, a, b, done } = i;
  const near = Math.min(a, b);
  const far = Math.max(a, b);
  const closerIsTarget = a < b;
  const closerP = closerIsTarget ? target : other;
  const fartherP = closerIsTarget ? other : target;
  const closerCount = closerIsTarget ? i.targetCount : i.otherCount;
  const fartherCount = closerIsTarget ? i.otherCount : i.targetCount;
  const r = near > 0 ? far / near : Number.POSITIVE_INFINITY;
  const f = done && fartherCount > 0 ? closerCount / fartherCount : null;
  // The split is evidence only once the run has landed: "0 vs 0" mid-run would read as a claim.
  const vs = done ? `: ${closerCount.toLocaleString("en-US")} vs ${fartherCount.toLocaleString("en-US")}.` : ".";
  const base = { distanceRatio: r, frequencyRatio: f };

  if (r < 1.1) {
    const short = fit(`Similar distances, so each wins about equally often.`, `Similar distances: each wins about as often.`) ?? `Similar distances: each wins about as often.`;
    return {
      ...base,
      line: `${closerP} and ${fartherP} are about the same distance away`,
      sentence: `${target} and ${other} are about the same distance from ${symbol}, so each is touched first about equally often${vs}`,
      short,
    };
  }

  const x = ratioText(r);
  // A frequency ratio below 1 (the farther price won this run) would read as nonsense after "closer": say the counts only.
  const often = f !== null && f >= 1 ? `about ${ratioText(f)} as often` : "more often";
  const shortLong = `${closerP} is ${x} closer, so it wins ${often}.`;
  const short = fit(shortLong, `${closerP} is ${x} closer: it wins ${often}.`, ...(f !== null ? [`${closerP} is ${x} closer: wins ${often}.`] : [])) ?? shortLong;
  return {
    ...base,
    line: `${closerP} is ${x} closer`,
    sentence: `${closerP} is ${x} closer than ${fartherP}, so ${symbol} touches it first ${often}${vs}`,
    short,
  };
}
