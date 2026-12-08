/**
 * Client-side level helpers for instant UI feedback while dragging (PLAN §4.2, §4.3, §5.2 F4).
 * The server's /api/quote is authoritative for every number shown on the ticket; these helpers
 * only drive the live chance read-out, snapping and inline hints between quotes.
 */

export type Direction = "up" | "down";

export interface Levels {
  /** U: the upper price. */
  readonly upper: number;
  /** L: the lower price. */
  readonly lower: number;
}

/** P_up = (P0 − L)/(U − L); P_down = (U − P0)/(U − L) (§4.2). NaN when the mark is outside. */
export function chance(mark: number, { upper, lower }: Levels, direction: Direction): number {
  if (!(upper > lower) || mark <= lower || mark >= upper) return Number.NaN;
  return direction === "up" ? (mark - lower) / (upper - lower) : (upper - mark) / (upper - lower);
}

/** a = (U − P0)/P0 and b = (P0 − L)/P0 (§4.1). */
export function distances(mark: number, { upper, lower }: Levels): { a: number; b: number } {
  return { a: (upper - mark) / mark, b: (mark - lower) / mark };
}

/** Round to a multiple of `step`, then clean float noise at the step's precision. */
export function snap(value: number, step: number): number {
  if (!(step > 0)) return value;
  const n = Math.round(value / step) * step;
  const decimals = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
  return Number(n.toFixed(Math.min(decimals, 10)));
}

/** Drag steps (§4.3.1): SOL $0.10, ETH $1, BTC $10; otherwise ≈ 0.1–0.2 % of the mark. */
export function niceStepFor(symbol: string, mark: number, tick = 0.01): number {
  const known: Record<string, number> = { SOL: 0.1, ETH: 1, BTC: 10 };
  const fromTable = known[symbol];
  if (fromTable !== undefined) return fromTable;
  const raw = 10 ** Math.floor(Math.log10(Math.max(mark, 1e-9)) - 2.5);
  return Math.max(tick, raw);
}

/** Preset shapes (§5.2 F4): distance to the winning level and to the stop, as fractions. */
export interface Preset {
  readonly id: string;
  readonly label: string;
  readonly toTarget: number;
  readonly toStop: number;
}

export const PRESETS: readonly Preset[] = [
  { id: "coin-flip", label: "Coin flip", toTarget: 0.05, toStop: 0.05 },
  { id: "one-in-3", label: "1 in 3", toTarget: 0.1, toStop: 0.05 },
  { id: "one-in-4", label: "1 in 4", toTarget: 0.15, toStop: 0.05 },
  { id: "safer", label: "Safer", toTarget: 0.05, toStop: 0.1 },
  { id: "quick", label: "Quick", toTarget: 0.04, toStop: 0.04 },
];

/** Levels for a preset: the target is above for "up first", below for "down first". */
export function presetLevels(mark: number, preset: Preset, direction: Direction, step: number): Levels {
  const above = direction === "up" ? preset.toTarget : preset.toStop;
  const below = direction === "up" ? preset.toStop : preset.toTarget;
  return { upper: snap(mark * (1 + above), step), lower: snap(mark * (1 - below), step) };
}

/** Which preset (if any) the levels correspond to, within half a step. */
export function matchPreset(mark: number, levels: Levels, direction: Direction, step: number): Preset | undefined {
  return PRESETS.find((p) => {
    const l = presetLevels(mark, p, direction, step);
    return Math.abs(l.upper - levels.upper) <= step / 2 && Math.abs(l.lower - levels.lower) <= step / 2;
  });
}

/**
 * A "round" pair of levels for headlines ("$70 before $58?"), about +13% / −6% from the mark,
 * rounded to a step a person would pick (SOL $1, ETH $50, BTC $1,000).
 */
export function headlineLevels(mark: number): Levels {
  const mag = 10 ** Math.floor(Math.log10(Math.max(mark, 1e-9)));
  const step = mark >= 10_000 ? mag / 10 : mark >= 1000 ? mag / 20 : mag / 10;
  const upper = Math.max(snap(mark * 1.13, step), snap(mark + step, step));
  const lower = Math.min(snap(mark * 0.94, step), snap(mark - step, step));
  return { upper, lower };
}

export type LevelIssue =
  | { kind: "crossed"; message: string }
  | { kind: "too-close"; which: "upper" | "lower"; message: string }
  | { kind: "too-far"; which: "upper" | "lower"; message: string };

/** Inline hints (§4.3.2–3). Distances are fractions; minimum 0.5 %, maximum 50 %. */
export function levelIssues(symbol: string, mark: number, levels: Levels): LevelIssue[] {
  if (!(levels.upper > mark) || !(levels.lower < mark)) {
    return [{ kind: "crossed", message: `Keep one price above and one below ${symbol} now.` }];
  }
  const { a, b } = distances(mark, levels);
  const out: LevelIssue[] = [];
  for (const [which, d] of [["upper", a], ["lower", b]] as const) {
    if (d < 0.005) out.push({ kind: "too-close", which, message: `Too close for ${symbol}: move it to at least 0.5% away.` });
    if (d > 0.5) out.push({ kind: "too-far", which, message: `Too far for ${symbol}: keep it within 50%.` });
  }
  return out;
}

/**
 * Keeps a dragged level on its side of the mark and inside the allowed band (0.5 %–50 %),
 * snapped to `step` (rounded inward so the band still holds after snapping).
 */
export function constrainLevel(which: "upper" | "lower", price: number, mark: number, step: number): number {
  if (which === "upper") {
    const min = Math.ceil((mark * 1.005) / step) * step;
    const max = Math.floor((mark * 1.5) / step) * step;
    return snap(Math.min(max, Math.max(min, snap(price, step))), step);
  }
  const max = Math.floor((mark * 0.995) / step) * step;
  const min = Math.ceil((mark * 0.5) / step) * step;
  return snap(Math.min(max, Math.max(min, snap(price, step))), step);
}

/**
 * "Bet again on the same levels": the same distances from entry, moved to today's mark and put on
 * a round grid (~1 % of the price, a power of ten): BTC $47,000 → $500 steps, SOL $60 → $1. So a
 * $53,058 / $44,058 shift reads as $53,000 / $44,000, and the levels always straddle the mark.
 */
export function sameShapeLevels(entry: number, upper: number, lower: number, mark: number, tick = 0.01): { upper: number; lower: number } {
  const nice = Math.max(tick, 10 ** Math.round(Math.log10(mark / 100)));
  const dist = (d: number) => Math.max(nice, Math.round(Math.abs(d) / nice) * nice);
  const onGrid = (p: number) => snap(Math.round(p / nice) * nice, tick);
  let u = onGrid(mark + dist(upper - entry));
  let l = onGrid(mark - dist(entry - lower));
  if (!(u > mark)) u = snap(u + nice, tick);
  if (!(l < mark)) l = snap(l - nice, tick);
  return { upper: u, lower: l };
}
