/**
 * "Fast-forward (demo)" (user item 8): one simulated price path for an OPEN demo bet, from the real
 * live price to the first touch of its upper or lower level. Demo only: the result settles the demo
 * bet on this device (model.settleDemoBySimulation) and is never sent to a server route or /proof.
 *
 * Model: a driftless arithmetic random walk (Brownian motion in price), the same model as the quoted
 * chance (P_up = (P0 − L)/(U − L) is exactly this walk's first-touch probability), with the asset's
 * real volatility: σ_day from the realized 1h log returns of recent Phoenix mark closes, as a price
 * volatility σ_p = σ_day · P0 per √day.
 *
 * Timing: E[τ] = (P0 − L)(U − P0)/σ_p² days for this walk. The step is dt = E[τ]/EXPECTED_STEPS, so
 * each step moves the price by σ_p·√dt (the real volatility at that time step) and an average path
 * reaches a level after EXPECTED_STEPS steps. Played back so an average path lasts ~10 s; a path
 * that runs much longer is played faster (more simulated hours per second), a very short one a bit
 * slower, so it never lasts more than FF_MAX_MS. The price path itself never changes with the speed.
 *
 * Seeded (mulberry32 + Box–Muller): the same seed and inputs give the same path, which is how
 * "Replay", the settled page, its Summary card and the My bets thumbnail re-draw a settled bet's own
 * path without storing every price: the bet stores the seed, start, σ, step count and the number of
 * steps shown, and {@link storedWalk} re-makes the walk and checks it is that one.
 */

/** Steps in a path of average length (E[τ]). */
export const FF_EXPECTED_STEPS = 240;
/** An average-length path plays in this long. */
export const FF_TARGET_MS = 10_000;
export const FF_MIN_MS = 4_000;
export const FF_MAX_MS = 14_000;
/** Safety cap (≈ 800 × E[τ]): practically never reached (P ≈ e^−1900). */
export const FF_MAX_STEPS = 200_000;
/** Fewer 1h returns than this → the realized volatility is not trusted (the quote's σ is used). */
export const MIN_RETURNS = 12;

const DAY_MS = 86_400_000;

/** mulberry32: small, fast, seeded uniform [0, 1). */
export function seededRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal draws (Box–Muller) from a uniform source. */
export function gaussian(random: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const s = spare;
      spare = null;
      return s;
    }
    let u = 0;
    while (u <= Number.EPSILON) u = random();
    const v = random();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
}

/**
 * σ per √day from hourly closes (oldest first): sample stdev of the 1h log returns × √24. The same
 * estimator the server uses for the quote's σ (server/markets.ts sigmaFromHourlyCloses), here on the
 * recent window the markets feed sends. Null when there are too few usable returns or no movement.
 */
export function realizedSigmaDay(closes: readonly number[], minReturns = MIN_RETURNS): number | null {
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const a = closes[i - 1]!;
    const b = closes[i]!;
    if (a > 0 && b > 0 && Number.isFinite(a) && Number.isFinite(b)) r.push(Math.log(b / a));
  }
  if (r.length < Math.max(2, minReturns)) return null;
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const variance = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  const sigma = Math.sqrt(variance) * Math.sqrt(24);
  return Number.isFinite(sigma) && sigma > 0 ? sigma : null;
}

/** E[τ] in days for a driftless walk in price from `start` between the levels: (P0 − L)(U − P0)/σ_p². */
export function expectedTouchDays(start: number, upper: number, lower: number, sigmaDay: number): number {
  const sp = sigmaDay * start;
  return ((start - lower) * (upper - start)) / (sp * sp);
}

export interface WalkInput {
  /** Live mark the path starts from. */
  readonly start: number;
  readonly upper: number;
  readonly lower: number;
  /** σ of log returns per √day (real volatility). */
  readonly sigmaDay: number;
  readonly seed: number;
  /** Steps of an average path (default FF_EXPECTED_STEPS). */
  readonly expectedSteps?: number;
  readonly maxSteps?: number;
}

export interface Walk {
  readonly seed: number;
  readonly start: number;
  readonly upper: number;
  readonly lower: number;
  readonly sigmaDay: number;
  /** Simulated days per step. */
  readonly dtDays: number;
  /** Price per step: prices[0] = start, the last one is exactly the level touched. */
  readonly prices: readonly number[];
  readonly hit: "upper" | "lower";
  /** Simulated time to the touch, days. */
  readonly simDays: number;
  readonly expectedDays: number;
  /** True only if the safety cap ended the walk (then the nearer level is taken). */
  readonly forced: boolean;
}

/** One seeded path from `start` to the first touch of `upper` or `lower`. */
export function simulateWalk(i: WalkInput): Walk {
  const { start, upper, lower, sigmaDay, seed } = i;
  if (!(upper > start && start > lower && lower > 0)) throw new RangeError("simulateWalk: need upper > start > lower > 0");
  if (!(sigmaDay > 0) || !Number.isFinite(sigmaDay)) throw new RangeError("simulateWalk: sigmaDay must be > 0");
  const n = Math.max(10, Math.floor(i.expectedSteps ?? FF_EXPECTED_STEPS));
  const cap = Math.max(n, Math.floor(i.maxSteps ?? FF_MAX_STEPS));
  const expectedDays = expectedTouchDays(start, upper, lower, sigmaDay);
  const dtDays = expectedDays / n;
  // σ_p·√dt: the real price volatility over one simulated step.
  const stepSd = sigmaDay * start * Math.sqrt(dtDays);
  const z = gaussian(seededRandom(seed));
  const prices: number[] = [start];
  let x = start;
  let hit: "upper" | "lower" | null = null;
  for (let k = 0; k < cap; k++) {
    x += stepSd * z();
    if (x >= upper) {
      hit = "upper";
      prices.push(upper);
      break;
    }
    if (x <= lower) {
      hit = "lower";
      prices.push(lower);
      break;
    }
    prices.push(x);
  }
  let forced = false;
  if (hit === null) {
    forced = true;
    hit = upper - x <= x - lower ? "upper" : "lower";
    prices.push(hit === "upper" ? upper : lower);
  }
  return { seed, start, upper, lower, sigmaDay, dtDays, prices, hit, simDays: (prices.length - 1) * dtDays, expectedDays, forced };
}

/** Playback length: an average path takes FF_TARGET_MS; clamped to [FF_MIN_MS, FF_MAX_MS]. */
export function playbackMs(walk: Pick<Walk, "simDays" | "expectedDays">): number {
  const nominal = walk.expectedDays > 0 ? (FF_TARGET_MS * walk.simDays) / walk.expectedDays : FF_TARGET_MS;
  return Math.round(Math.min(FF_MAX_MS, Math.max(FF_MIN_MS, nominal)));
}

/** Simulated hours shown per second of playback. */
export function simHoursPerSecond(walk: Pick<Walk, "simDays">, ms: number): number {
  return ms > 0 ? (walk.simDays * 24) / (ms / 1000) : 0;
}

/** Index of the last sample shown `elapsedMs` into a playback of `totalMs`. */
export function frameIndex(walk: Pick<Walk, "prices">, elapsedMs: number, totalMs: number): number {
  const last = walk.prices.length - 1;
  if (!(totalMs > 0) || elapsedMs >= totalMs) return last;
  return Math.max(0, Math.min(last, Math.floor((Math.max(0, elapsedMs) / totalMs) * last)));
}

/** Simulated ms to the touch (adds to the bet's open time for funding). */
export const simulatedMs = (walk: Pick<Walk, "simDays">): number => walk.simDays * DAY_MS;

/** Which side of the bet a touch of `hit` is. */
export function outcomeOfHit(bet: { readonly target: number; readonly upper: number }, hit: "upper" | "lower"): "target" | "stop" {
  return (bet.target === bet.upper) === (hit === "upper") ? "target" : "stop";
}

/** A fresh 32-bit seed. */
export function newSeed(random: () => number = Math.random): number {
  return Math.floor(random() * 4294967296) >>> 0;
}

/** What a demo bet stores about its Fast-forward walk (model.DemoSimulation). */
export interface StoredWalk {
  readonly seed: number;
  readonly start: number;
  readonly sigmaDay: number;
  readonly hit: "upper" | "lower";
  readonly expectedSteps?: number;
  readonly steps?: number;
}

/**
 * The exact walk a Fast-forward showed, re-made from what the bet stored, or null when it can't be
 * (levels or σ out of range, or the re-made walk is not the one recorded: different length or end).
 */
export function storedWalk(levels: { readonly upper: number; readonly lower: number }, s: StoredWalk): Walk | null {
  try {
    const walk = simulateWalk({ start: s.start, upper: levels.upper, lower: levels.lower, sigmaDay: s.sigmaDay, seed: s.seed, ...(s.expectedSteps ? { expectedSteps: s.expectedSteps } : {}) });
    if (walk.hit !== s.hit) return null;
    if (s.steps !== undefined && walk.prices.length - 1 !== s.steps) return null;
    return walk;
  } catch {
    return null;
  }
}
