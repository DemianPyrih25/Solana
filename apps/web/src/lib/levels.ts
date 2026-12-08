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
 * "Bet again" (user item 5): the same % distances from entry, moved to today's mark and snapped to the
 * market tick. Target +13.5 % and floor −6.5 % from the entry become +13.5 % and −6.5 % from today's
 * price. The levels always straddle the mark (a level that rounds onto it moves one tick out).
 */
export function sameDistanceLevels(
  entry: number,
  upper: number,
  lower: number,
  mark: number,
  tick = 0.01,
): { upper: number; lower: number; above: number; below: number } {
  const above = upper / entry - 1;
  const below = 1 - lower / entry;
  let u = snap(mark * (1 + above), tick);
  let l = snap(mark * (1 - below), tick);
  if (!(u > mark)) u = snap(Math.floor(mark / tick) * tick + tick, tick);
  if (!(l < mark)) l = snap(Math.ceil(mark / tick) * tick - tick, tick);
  return { upper: u, lower: l, above, below };
}

/**
 * The ticket link for "Bet again": the same % distances from entry moved to today's `mark` (see
 * {@link sameDistanceLevels}), in the market screen's own query (`u`, `l`, `d`, `s`). Without a live
 * mark (or an entry price) the link carries only the direction and stake, never the old levels.
 */
export function sameDistanceHref(
  bet: { readonly symbol: string; readonly direction: Direction; readonly upper: number; readonly lower: number; readonly entryPrice: number | null },
  mark: number | null | undefined,
  tick: number,
  stake: number,
): string {
  const base = `/m/${encodeURIComponent(bet.symbol)}`;
  const s = Math.round(stake);
  if (!(mark != null && mark > 0) || !(bet.entryPrice != null && bet.entryPrice > 0)) return `${base}?d=${bet.direction}&s=${s}`;
  const l = sameDistanceLevels(bet.entryPrice, bet.upper, bet.lower, mark, tick);
  return `${base}?u=${l.upper}&l=${l.lower}&d=${bet.direction}&s=${s}`;
}

// ------------------------------------------------------------------------------ URL state (?u=&l=&d=&s=)

/** A URL number: finite or null (`Number("")` is 0 and `Number("Infinity")` is Infinity, both rejected). */
function urlNumber(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * The bet screen's levels from its URL (`?u=&l=`): used only when both are finite, straddle the
 * live mark and pass {@link levelIssues} after snapping to the tick; otherwise null (the screen opens
 * on the headline pair). A shared link can't put "$∞" or "+Infinity%" on the ticket.
 */
export function levelsFromUrl(u: string | null | undefined, l: string | null | undefined, symbol: string, mark: number, tick: number): Levels | null {
  const upper = urlNumber(u);
  const lower = urlNumber(l);
  if (upper === null || lower === null || !Number.isFinite(mark) || !(mark > 0)) return null;
  if (!(upper > mark) || !(lower > 0) || !(lower < mark)) return null;
  const snapped = { upper: snap(upper, tick), lower: snap(lower, tick) };
  return levelIssues(symbol, mark, snapped).length === 0 ? snapped : null;
}

/**
 * The URL's levels before the live mark is known (the loading page): finite, 0 < lower < upper, and
 * no further apart than the allowed band can be (upper ≤ 1.5 × mark, lower ≥ 0.5 × mark → ratio ≤ 3).
 */
export function plausibleUrlLevels(u: string | null | undefined, l: string | null | undefined): Levels | null {
  const upper = urlNumber(u);
  const lower = urlNumber(l);
  if (upper === null || lower === null || !(lower > 0) || !(upper > lower) || upper / lower > 3) return null;
  return { upper, lower };
}

/** The URL's stake (`?s=`) when finite and within [min, max] (rounded to the cent), else `fallback`. */
export function stakeFromUrl(raw: string | null | undefined, min: number, max: number, fallback: number): number {
  const s = urlNumber(raw);
  if (s === null || s < min || s > max) return fallback;
  return Math.round(s * 100) / 100;
}

/** The URL's direction (`?d=`): "down" only when it says so exactly, else "up". */
export function directionFromUrl(raw: string | null | undefined): Direction {
  return raw === "down" ? "down" : "up";
}
