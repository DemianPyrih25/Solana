/**
 * Label collision rules for the bet-screen chart (PriceChart): the HTML overlays (price tag, level
 * pills, "Now" marker, notes) and lightweight-charts' own axis labels must never overlap.
 */

/** A band of the price axis kept clear of tick labels: centre `y` (pane px) ± `r`. */
export interface AxisKeepout {
  readonly y: number;
  readonly r: number;
}

/**
 * Price-axis tick labels that would touch an overlay label are blanked. `yOf` maps a price to its
 * pane y (null when unknown: the label stays). Returns the labels with the hidden ones as "".
 */
export function clearTicks(prices: readonly number[], labels: readonly string[], yOf: (price: number) => number | null, keepouts: readonly AxisKeepout[]): string[] {
  return labels.map((label, i) => {
    const p = prices[i];
    if (p === undefined || keepouts.length === 0) return label;
    const y = yOf(p);
    if (y === null || !Number.isFinite(y)) return label;
    return keepouts.some((k) => Math.abs(y - k.y) < k.r) ? "" : label;
  });
}

/**
 * The first bar time whose time-axis label would run into the "Now" marker: labels are centred on
 * their bar, so a bar closer than `clearPx` to the last bar (at `spacing` px per bar) is too close.
 * `Infinity` when none is (or there are no bars).
 */
export function nowLabelCutoff(bars: readonly { readonly time: number }[], spacing: number, clearPx: number): number {
  const n = bars.length;
  if (n === 0 || !(spacing > 0)) return Infinity;
  // Bar i sits (n − 1 − i) × spacing px left of now; the first one under clearPx away:
  const i = Math.max(0, Math.floor(n - 1 - clearPx / spacing) + 1);
  return bars[i]?.time ?? Infinity;
}

/**
 * Left x of a one-line note that starts `gap` px right of now but must end `margin` px inside the
 * plot's right edge (before the price scale): short of room it slides left (right-aligned to the
 * plot), but never left of `minX`. Null when it can't fit (the note is hidden).
 */
export function noteX(nowX: number, plotRight: number, width: number, opts: { gap?: number; margin?: number; minX?: number } = {}): number | null {
  const { gap = 16, margin = 10, minX = nowX + 6 } = opts;
  if (!(width > 0)) return null;
  const x = Math.min(nowX + gap, plotRight - margin - width);
  return x >= minX ? x : null;
}
