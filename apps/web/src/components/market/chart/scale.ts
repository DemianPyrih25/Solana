/**
 * Pure price-range maths for the bet-screen chart (PriceChart): the auto-fit that keeps the live
 * price, the target and the floor in view, the edge expansion while a level is dragged against the
 * top or bottom of the plot, and the linear pixel ↔ price mapping of a visible range.
 *
 * Ranges are in price units, `min < max`. Pixel `y` is measured from the top of the plot pane.
 */

export interface PriceRange {
  readonly min: number;
  readonly max: number;
}

export interface AutoscaleInput {
  /** The visible bars' own range (lightweight-charts' default autoscale), if any are visible. */
  readonly data: PriceRange | null;
  /** The live price as drawn. */
  readonly mark: number;
  readonly upper: number;
  readonly lower: number;
  /** Plot pane height in px. */
  readonly paneH: number;
  /** Air above the highest and below the lowest of them, in px (room for the level pills). */
  readonly padPx: number;
  /** …but never less than this share of the final range on each side. */
  readonly minPadFrac?: number;
}

/** The share of the range kept as padding on each side is capped, so a tiny pane still shows data. */
const MAX_PAD_FRAC = 0.3;

/**
 * Auto-fit: the union of the visible bars, the live price and both levels, padded so each extreme
 * sits `padPx` inside the pane (or `minPadFrac` of the range, whichever is larger).
 * Non-finite or non-positive inputs are ignored; with nothing usable it returns `{0, 1}`.
 */
export function autoscaleRange(input: AutoscaleInput): PriceRange {
  const { data, mark, upper, lower, paneH, padPx, minPadFrac = 0.04 } = input;
  let lo = Infinity;
  let hi = -Infinity;
  const take = (v: number) => {
    if (!Number.isFinite(v) || v <= 0) return;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  };
  if (data) {
    take(data.min);
    take(data.max);
  }
  take(mark);
  take(upper);
  take(lower);
  if (!(hi >= lo)) return { min: 0, max: 1 };
  let span = hi - lo;
  if (span <= 0) {
    // A single price: give it a sliver of range around itself.
    span = Math.max(Math.abs(hi) * 0.01, 1e-9);
    lo -= span / 2;
    hi += span / 2;
  }
  const frac = Math.min(MAX_PAD_FRAC, Math.max(minPadFrac, paneH > 0 ? padPx / paneH : minPadFrac));
  const total = span / (1 - 2 * frac);
  const pad = (total - span) / 2;
  return { min: lo - pad, max: hi + pad };
}

export interface EdgeOptions {
  /** Distance from the top/bottom (px) where the range starts to grow. */
  readonly zone?: number;
  /** Growth at full pressure (pointer at the edge), in ranges per second. */
  readonly speed?: number;
  /** The range never grows past these prices (the levels' own limits plus a little air). */
  readonly limit?: PriceRange;
  /**
   * Which edges may grow (default both). The chart arms an edge only once the pointer has moved
   * towards it, so grabbing a level that already sits in the zone doesn't start a zoom-out.
   */
  readonly top?: boolean;
  readonly bottom?: boolean;
}

/** Pressure on entering the zone: the growth is visible at once, not a crawl. */
const EDGE_MIN_PRESSURE = 0.3;
/** Pressure cap, reached `zone` px past the edge (twice the speed at the edge itself). */
const EDGE_MAX_PRESSURE = 2;

/**
 * Pressure of a pointer `depth` px into an edge zone of `zone` px (depth `zone` = at the edge):
 * 0 outside, from 0.3 just inside up to 1 at the edge, then up to 2 at `zone` px past it.
 */
export function edgePressure(depth: number, zone: number): number {
  if (!(depth > 0) || !(zone > 0)) return 0;
  const k = depth / zone;
  return k <= 1 ? EDGE_MIN_PRESSURE + (1 - EDGE_MIN_PRESSURE) * k : Math.min(EDGE_MAX_PRESSURE, k);
}

/**
 * While a level is dragged within `zone` px of the top (or bottom) of the pane, or past it, the
 * range grows on that side by `speed × pressure` ranges per second (see edgePressure). Called once
 * per animation frame, so it keeps growing while the pointer is held still at the edge. Returns
 * the same object when nothing changes.
 */
export function expandForEdge(range: PriceRange, pointerY: number, paneH: number, dtMs: number, opts: EdgeOptions = {}): PriceRange {
  const { zone = 28, speed = 0.6, limit, top = true, bottom = true } = opts;
  if (!(paneH > 0) || !(dtMs > 0) || !(range.max > range.min) || !Number.isFinite(pointerY)) return range;
  const span = range.max - range.min;
  const up = top ? edgePressure(zone - pointerY, zone) : 0;
  const down = bottom ? edgePressure(pointerY - (paneH - zone), zone) : 0;
  if (up === 0 && down === 0) return range;
  const grow = (p: number) => span * speed * p * (dtMs / 1000);
  let { min, max } = range;
  if (up > 0) {
    const cap = limit ? Math.max(range.max, limit.max) : Infinity;
    max = Math.min(cap, range.max + grow(up));
  }
  if (down > 0) {
    const floor = limit ? Math.min(range.min, limit.min) : -Infinity;
    min = Math.max(floor, range.min - grow(down));
  }
  return min === range.min && max === range.max ? range : { min, max };
}

/** The price at pixel `y` of a pane showing `range` (linear scale, no margins). */
export function priceAtY(range: PriceRange, y: number, paneH: number): number {
  if (!(paneH > 0)) return range.max;
  return range.max - (y / paneH) * (range.max - range.min);
}

/** The pixel of `price` in a pane showing `range`. */
export function yAtPrice(range: PriceRange, price: number, paneH: number): number {
  const span = range.max - range.min;
  return span > 0 ? ((range.max - price) / span) * paneH : paneH / 2;
}

/** Linear blend between two ranges (t 0 → a, 1 → b). */
export function lerpRange(a: PriceRange, b: PriceRange, t: number): PriceRange {
  const k = Math.min(1, Math.max(0, t));
  return { min: a.min + (b.min - a.min) * k, max: a.max + (b.max - a.max) * k };
}

/**
 * Grows `range` just enough that `price` sits at least `padPx` inside the pane (used after a
 * keyboard step on a level when the user has set the scale by hand). Same object when it fits.
 */
export function includePrice(range: PriceRange, price: number, paneH: number, padPx: number): PriceRange {
  if (!Number.isFinite(price) || !(paneH > 2 * padPx)) return range;
  const y = yAtPrice(range, price, paneH);
  if (y >= padPx && y <= paneH - padPx) return range;
  const frac = padPx / paneH;
  if (y < padPx) {
    // price = max' − frac·(max' − min) → max' = (price − frac·min) / (1 − frac)
    return { min: range.min, max: (price - frac * range.min) / (1 - frac) };
  }
  // price = min' + frac·(max − min') → min' = (price − frac·max) / (1 − frac)
  return { min: (price - frac * range.max) / (1 - frac), max: range.max };
}

/** How far the drag may widen the range: the levels live within 50 %–150 % of the mark (lib/levels). */
export function dragLimit(mark: number): PriceRange {
  return { min: mark * 0.47, max: mark * 1.53 };
}
