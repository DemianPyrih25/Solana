/**
 * "Why X%?" simulation (DESIGN-PORT §9) — a pure port of the design's scripts/why-paths.js.
 *
 * n seeded, driftless Gaussian random walks start at the live price and run until each one first
 * touches the upper or the lower price. The share that touches the target first converges to the
 * quoted chance b / (a + b). Steps are (upper − lower) / stepsPerRange; Siegmund's continuity
 * correction (0.5826 σ) shifts the barriers inward so the discrete overshoot does not bias the share.
 *
 * Seed 36 at $61.83 / $70 / $58 gives exactly 319 / 1000 (the mockup's numbers).
 */

export interface SimInput {
  readonly price: number;
  readonly upper: number;
  readonly lower: number;
  /** Number of walks (default 1000). */
  readonly n?: number;
  readonly seed?: number;
  /** Steps per full range (default 30): σ = range / stepsPerRange. */
  readonly stepsPerRange?: number;
  /** Safety cap on the length of one walk. */
  readonly maxSteps?: number;
  /**
   * Antithetic pairs: walk 2k+1 takes walk 2k's steps with the sign flipped. Still exact driftless
   * walks (each one on its own is unchanged in distribution), but the pair's errors cancel, so a
   * 1,000-path run lands much closer to b / (a + b): p90 error ≈ 1.7 pt instead of ≈ 2.5 pt at
   * 25–32 %, and exactly 50 / 50 on a coin flip. Off by default (the design script's port: seed 36 → 319),
   * and off in the explainer: a Replay should show the natural spread of a new sample, not a near-constant count.
   */
  readonly antithetic?: boolean;
}

export interface Sim {
  readonly n: number;
  readonly seed: number;
  readonly price: number;
  readonly upper: number;
  readonly lower: number;
  /** +1 touched the upper price first, −1 the lower, 0 never (hit the step cap). */
  readonly hit: Int8Array;
  /** Step index of the touch (the walk's last sample). */
  readonly t: Int32Array;
  /** Walk i's samples are ys[start[i] .. start[i] + t[i]] (inclusive); the last one is the touched price. */
  readonly start: Int32Array;
  readonly ys: Float32Array;
  /** Time scale: the 98.5th percentile of the touch times (≥ 4). */
  readonly S: number;
  readonly upperHits: number;
  readonly lowerHits: number;
}

export const DEFAULT_SEED = 36;
export const DEFAULT_N = 1000;
const SIEGMUND = 0.5826;

/** mulberry32, exactly as in the design script. */
export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate(input: SimInput): Sim {
  const T = Math.max(input.upper, input.lower);
  const F = Math.min(input.upper, input.lower);
  const P = Math.min(T - 1e-9, Math.max(F + 1e-9, input.price));
  const n = Math.max(1, Math.min(4000, Math.floor(input.n ?? DEFAULT_N)));
  const seed = input.seed ?? DEFAULT_SEED;
  const maxSteps = input.maxSteps ?? 20000;
  const sig = (T - F) / Math.max(6, input.stepsPerRange ?? 30);
  const corr = SIEGMUND * sig;

  const hit = new Int8Array(n);
  const t = new Int32Array(n);
  const start = new Int32Array(n);
  let ys = new Float32Array(Math.max(1024, n * 256));
  let len = 0;
  const push = (v: number) => {
    if (len === ys.length) {
      const next = new Float32Array(ys.length * 2);
      next.set(ys);
      ys = next;
    }
    ys[len++] = v;
  };

  let upperHits = 0;
  let lowerHits = 0;
  const anti = input.antithetic === true;
  /** The pair's shared Gaussian steps (antithetic runs only). */
  let gs: number[] = [];
  let r = mulberry32(0);
  for (let i = 0; i < n; i++) {
    const mirror = anti && i % 2 === 1;
    if (!mirror) {
      r = mulberry32((seed * 100003 + i * 7919 + 1) | 0);
      gs = [];
    }
    const gauss = (k: number) => {
      if (!anti) return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
      while (gs.length <= k) gs.push(Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()));
      return mirror ? -gs[k]! : gs[k]!;
    };
    start[i] = len;
    let p = P;
    let s = 0;
    let h = 0;
    push(p);
    while (s < maxSteps) {
      const g = gauss(s);
      p += g * sig;
      s++;
      if (p >= T - corr) {
        h = 1;
        push(T);
        break;
      }
      if (p <= F + corr) {
        h = -1;
        push(F);
        break;
      }
      push(p);
    }
    hit[i] = h;
    t[i] = s;
    if (h > 0) upperHits++;
    else if (h < 0) lowerHits++;
  }

  const sorted = Int32Array.from(t).sort();
  const S = Math.max(4, sorted[Math.floor(n * 0.985)] ?? 4);
  return { n, seed, price: P, upper: T, lower: F, hit, t, start, ys: ys.subarray(0, len), S, upperHits, lowerHits };
}

/**
 * Screen time axis: x = (t/S)^warp up to 90 % of the width (warp < 1 opens the fan near the origin),
 * then exponentially compressed so the slowest paths still end in frame. fx: steps → 0..1; finv: 0..1 → steps.
 */
export function timeAxis(S: number, warp = 0.75) {
  const u0 = 0.9;
  const gw = Math.max(0.3, Math.min(1.5, warp));
  const fx = (s: number) => {
    const u = s / S;
    return u <= u0 ? u0 * Math.pow(u / u0, gw) : u0 + (1 - u0) * (1 - Math.exp(-(u - u0) / (1 - u0)));
  };
  const finv = (q: number) =>
    q <= u0 ? u0 * Math.pow(Math.max(0, q) / u0, 1 / gw) * S : q >= 0.99999 ? Number.POSITIVE_INFINITY : (u0 - (1 - u0) * Math.log(1 - (q - u0) / (1 - u0))) * S;
  return { fx, finv };
}

/** Touches so far when the run has reached step `tNow`. */
export function tallyAt(sim: Sim, tNow: number): { upper: number; lower: number; open: number } {
  let upper = 0;
  let lower = 0;
  for (let i = 0; i < sim.n; i++) {
    if (sim.t[i]! <= tNow) {
      if (sim.hit[i]! > 0) upper++;
      else if (sim.hit[i]! < 0) lower++;
    }
  }
  return { upper, lower, open: sim.n - upper - lower };
}

/**
 * Example paths kept highlighted when the run settles: `count` per side, touching mid-run, with their
 * touch dots at least `minGap` of the time axis apart (0–1, warped as drawn) so two dots never merge.
 * Never two halves of one antithetic pair (their mirrored starts would read as a pattern).
 */
export function highlightPaths(sim: Sim, count = 2, minGap = 0.12, warp = 0.75): number[] {
  const { fx } = timeAxis(sim.S, warp);
  const out: number[] = [];
  for (const sign of [1, -1]) {
    const xs: number[] = [];
    for (const gap of [minGap, minGap / 2, 0]) {
      for (let i = 0; i < sim.n && xs.length < count; i++) {
        if (sim.hit[i] !== sign || out.includes(i) || !(sim.t[i]! > sim.S * 0.25 && sim.t[i]! < sim.S * 0.7)) continue;
        if (out.some((j) => j >> 1 === i >> 1)) continue;
        const x = fx(sim.t[i]!);
        if (xs.some((x2) => Math.abs(x2 - x) < gap)) continue;
        out.push(i);
        xs.push(x);
      }
      if (xs.length >= count) break;
    }
  }
  return out;
}

// ------------------------------------------------------------------ timeline (17 Why — Animation Spec)

/** Seconds: lines draw 0.10–0.45, origin pops at 0.30, paths run 0.60–5.40 (easeInOutSine). */
export const TIMELINE = { linesFrom: 0.1, linesTo: 0.45, origin: 0.3, runFrom: 0.6, runTo: 5.4 } as const;

export function easeInOutSine(x: number): number {
  return (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x)))) / 2;
}

/** Run progress (0..1 of the time axis) at `sec` seconds after the run starts. */
export function progressAt(sec: number): number {
  return easeInOutSine((sec - TIMELINE.runFrom) / (TIMELINE.runTo - TIMELINE.runFrom));
}

/** A fresh random seed for each open and each Replay (never `prev`, so a replay always shows a new run). */
export function nextSeed(prev: number): number {
  let s = (Math.floor(Math.random() * 1e6) + 1) | 0;
  if (s === prev) s = prev + 1;
  return s;
}
