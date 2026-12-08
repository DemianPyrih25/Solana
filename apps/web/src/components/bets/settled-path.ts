import type { BetView } from "@/lib/api/types";
import { gaussian, outcomeOfHit, seededRandom, storedWalk, type StoredWalk } from "@/lib/demo/fast-forward";
import { downsamplePoints, recordedPath, type PricePoint } from "@/lib/price-path";
import { floorOf, settledKind, targetOf } from "./bet-math";

/**
 * The path a settled bet's thumbnail draws (My bets rows and phone cards): it must end on the level
 * the price actually touched, so a stopped bet falls to its floor and a win rises to its target.
 *
 *  1. A Fast-forward demo bet: its stored seeded walk, re-made exactly (the same path "Replay" shows).
 *  2. The recorded Phoenix mark between entry and settlement (GET /api/markets/:s/path: 1m candles for
 *     bets up to ~25 h, coarser past that), from the entry price to the touched level, downsampled.
 *  3. While that is unavailable, the markets feed's hourly closes when the bet lived long enough to
 *     have several of them.
 *  4. Otherwise a schematic path: a seeded bridge from the entry price that ends AT the touched level
 *     (the floor for stopped, the target for won, the cash-out price for cashed out).
 */

/** Where a cash-out sits between the two settlement amounts (0 at the floor's amount, 1 at the target's). */
export function cashedChance(b: Pick<BetView, "getBackIfTarget" | "getBackIfStop" | "returned">): number {
  const span = b.getBackIfTarget - b.getBackIfStop;
  if (b.returned == null || !(span > 0)) return 0.5;
  return Math.min(1, Math.max(0, (b.returned - b.getBackIfStop) / span));
}

/**
 * The price a cash-out closed at, read back from the amount returned: the position's value is linear
 * in price between the floor (back if wrong) and the target (back if right), so this is close to the
 * fill but not exact (fees, funding). Shown with "≈".
 */
export function cashedAtPrice(b: Pick<BetView, "direction" | "upper" | "lower" | "getBackIfTarget" | "getBackIfStop" | "returned">): number | null {
  const span = b.getBackIfTarget - b.getBackIfStop;
  if (b.returned == null || !(span > 0)) return null;
  const f = floorOf(b);
  return f + cashedChance(b) * (targetOf(b) - f);
}

/** The price the path ends on: the target (won), the floor (stopped, gapped too), the cash-out price. */
export function settledEnd(b: BetView, exitPrice?: number | null): { price: number; at: "target" | "floor" | "cash" } | null {
  switch (settledKind(b)) {
    case "won":
      return { price: targetOf(b), at: "target" };
    case "lost":
      return { price: floorOf(b), at: "floor" };
    case "cashed": {
      const p = exitPrice != null && Number.isFinite(exitPrice) ? exitPrice : cashedAtPrice(b);
      if (p === null) return null;
      return { price: Math.min(b.upper, Math.max(b.lower, p)), at: "cash" };
    }
    default:
      return null;
  }
}

/** A stable 32-bit seed from a bet id (FNV-1a). */
export function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** At most `max` points, evenly picked, always keeping the first and the last. */
export function downsample(values: readonly number[], max: number): number[] {
  if (values.length <= max) return [...values];
  const out: number[] = [];
  const step = (values.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(values[Math.round(i * step)]!);
  out[out.length - 1] = values[values.length - 1]!;
  return out;
}

/**
 * A schematic path from `start` to `end` between the levels: a seeded Brownian bridge (it wanders,
 * then lands exactly on `end`), kept strictly inside the levels until the last point.
 */
export function schematicPath(start: number, end: number, upper: number, lower: number, seed: number, n = 28): number[] {
  const span = upper - lower;
  if (!(span > 0)) return [start, end];
  const z = gaussian(seededRandom(seed));
  const w: number[] = [0];
  for (let i = 1; i <= n; i++) w.push(w[i - 1]! + z());
  const wn = w[n]!;
  const bridge = w.map((v, i) => v - (i / n) * wn);
  const peak = Math.max(...bridge.map(Math.abs)) || 1;
  const amp = (0.2 * span) / peak;
  const inset = span * 0.05;
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    if (i === 0) out.push(start);
    else if (i === n) out.push(end);
    else out.push(Math.min(upper - inset, Math.max(lower + inset, start + (end - start) * (i / n) + bridge[i]! * amp)));
  }
  return out;
}

export type PathSimulation = StoredWalk;

/** A recorded mark: unix seconds and the price. */
export interface TimedMark {
  readonly time: number;
  readonly close: number;
}

export interface SettledPath {
  readonly values: readonly number[];
  /** The last value: the touched level or the cash-out price. */
  readonly end: number;
  readonly at: "target" | "floor" | "cash";
  readonly source: "simulation" | "recorded" | "marks" | "schematic";
}

const MAX_POINTS = 64;

/** The thumbnail path of a settled bet (see the header). null for a bet that never settled at a price. */
export function settledPath(
  b: BetView,
  extra: { simulation?: PathSimulation | null; exitPrice?: number | null; recorded?: readonly PricePoint[] | null; marks?: readonly TimedMark[] } = {},
): SettledPath | null {
  const end = settledEnd(b, extra.exitPrice);
  if (!end) return null;
  const upper = b.upper;
  const lower = b.lower;
  const mid = (upper + lower) / 2;
  const entry = b.entryPrice != null && b.entryPrice > lower && b.entryPrice < upper ? b.entryPrice : mid;

  // 1. The stored Fast-forward walk (its last price is exactly the level it touched).
  const sim = extra.simulation;
  if (sim && end.at !== "cash") {
    const walk = storedWalk({ upper, lower }, sim);
    // Only when the walk touched the same level the bet settled at (a live touch can settle it first).
    if (walk && outcomeOfHit({ target: targetOf(b), upper }, walk.hit) === (end.at === "target" ? "target" : "stop")) {
      const pts = downsamplePoints(
        walk.prices.map((price, time) => ({ time, price })),
        MAX_POINTS,
      );
      const values = pts.map((p) => p.price);
      values[values.length - 1] = end.price;
      return { values, end: end.price, at: end.at, source: "simulation" };
    }
  }

  const opened = Date.parse(b.openedAt) / 1000;
  const settled = b.settledAt ? Date.parse(b.settledAt) / 1000 : NaN;

  // 2. The recorded 1m (or coarser) path from GET /api/markets/:s/path.
  if (extra.recorded?.length && b.entryPrice != null && Number.isFinite(opened) && Number.isFinite(settled)) {
    const path = recordedPath({ time: opened, price: b.entryPrice }, { time: settled, price: end.price }, extra.recorded);
    if (path) {
      const values = downsamplePoints(path, MAX_POINTS).map((p) => p.price);
      return { values, end: end.price, at: end.at, source: "recorded" };
    }
  }

  // 3. Recorded hourly marks strictly between entry and settlement, clamped to the levels (an hourly close can
  // sit a hair past a level the mark touched intrabar), from the entry price to where it ended.
  if (extra.marks?.length && Number.isFinite(opened) && Number.isFinite(settled) && settled > opened) {
    const inside = extra.marks
      .filter((m) => m.time > opened && m.time < settled && Number.isFinite(m.close))
      .map((m) => Math.min(upper, Math.max(lower, m.close)));
    if (inside.length >= 2) {
      const values = downsample([entry, ...inside, end.price], MAX_POINTS);
      return { values, end: end.price, at: end.at, source: "marks" };
    }
  }

  // 4. Schematic: from the entry price, ending AT the touched level.
  return { values: schematicPath(entry, end.price, upper, lower, seedOf(b.id)), end: end.price, at: end.at, source: "schematic" };
}
