/**
 * Pure helpers for screen 04 Markets / M3: popular level pairs, filters, sorting, and the price →
 * pixel mapping shared by the featured chart and its grain field (so the shader's target and
 * floor bands sit exactly under the chart's level lines).
 */
import type { MarketSummary } from "@/lib/api/types";
import { chance, headlineLevels, snap, type Levels } from "@/lib/levels";

/** A "round" step a person would pick for this price (SOL $1, ETH $50, BTC $1,000, JUP $0.01). */
export function roundStep(mark: number): number {
  const mag = 10 ** Math.floor(Math.log10(Math.max(mark, 1e-9)));
  return mark >= 10_000 ? mag / 10 : mark >= 1000 ? mag / 20 : mag / 10;
}

/** Round levels about `up` above and `down` below the mark, never touching the mark. */
export function roundLevels(mark: number, up: number, down: number): Levels {
  const step = roundStep(mark);
  const upper = Math.max(snap(mark * (1 + up), step), snap(Math.ceil((mark * 1.005) / step) * step, step));
  const lower = Math.min(snap(mark * (1 - down), step), snap(Math.floor((mark * 0.995) / step) * step, step));
  return { upper, lower };
}

/** The two "popular levels" chips of a row: a near pair and a wider one (as in the mockup). */
export function popularLevels(mark: number): readonly [Levels, Levels] {
  return [roundLevels(mark, 0.065, 0.075), roundLevels(mark, 0.2, 0.11)];
}

/** How far each coin-flip level sits from the live price (the ticket's "Coin flip" preset, ±5 %). */
export const COIN_FLIP_WIDTH = 0.05;
/** A coin-flip suggestion is kept while its chance stays within 50 % ± this; otherwise it is worked out again. */
export const COIN_FLIP_DRIFT = 0.04;

/**
 * "Closest to a coin flip" levels from the live price: about ±5 % either side, on the roundest
 * grid (roundStep, then ½, ⅕, ⅒ … of it, down to the market tick) whose chance b ÷ (a + b) is
 * within 50 % ± `tolerance`. SOL at $59.59 → $62.50 / $56.50 (51.5 %), not the headline
 * $70 / $58. Falls back to the tick grid (as close to 50 % as the tick allows).
 */
export function coinFlipLevels(mark: number, tick = 0.01, tolerance = 0.02, width = COIN_FLIP_WIDTH): Levels {
  const base = roundStep(mark);
  const steps: number[] = [];
  for (let k = 1; base / k >= tick; k *= 10) for (const d of [1, 2, 5]) if (base / (k * d) >= tick) steps.push(base / (k * d));
  steps.push(tick);
  for (const step of steps) {
    const l = { upper: snap(mark * (1 + width), step), lower: snap(mark * (1 - width), step) };
    const p = chance(mark, l, "up");
    // Each side stays near the intended width (a coarse grid on a small price can't round it away).
    const near = Math.abs((l.upper - mark) / mark / width - 1) <= 0.25 && Math.abs((mark - l.lower) / mark / width - 1) <= 0.25;
    if (near && straddles(l, mark) && Math.abs(p - 0.5) <= tolerance) return l;
  }
  const w = Math.max(tick, snap(mark * width, tick));
  return { upper: snap(mark + w, tick), lower: snap(mark - w, tick) };
}

/** Which of an asset's standard pairs a row asks: the headline, a closer pair or a wider one. */
export type PairKind = "headline" | "closer" | "wider";

/** One table row: a market and the question it asks, with chips for further level pairs. */
export interface QuestionRow {
  readonly market: MarketSummary;
  readonly levels: Levels;
  readonly kind: PairKind;
  /** First row of its asset's group: shows the ticker, price, 48h chart and 24h move. */
  readonly lead: boolean;
  readonly others: readonly Levels[];
}

export const sameLevels = (x: Levels, y: Levels) => x.upper === y.upper && x.lower === y.lower;

/** An asset's standard questions: the headline pair, then a closer and a wider one (deduplicated). */
export function assetPairs(mark: number): { levels: Levels; kind: PairKind }[] {
  const h = headlineLevels(mark);
  const out: { levels: Levels; kind: PairKind }[] = [{ levels: h, kind: "headline" }];
  const span = h.upper - h.lower;
  for (const l of popularLevels(mark)) {
    if (out.some((x) => sameLevels(x.levels, l))) continue;
    out.push({ levels: l, kind: l.upper - l.lower < span ? "closer" : "wider" });
  }
  return out;
}

/** A level pair that can be asked at `mark`: one level each side, at least 0.5 % away (the engine's minimum). */
export function straddles(l: Levels, mark: number): boolean {
  return l.upper >= mark * 1.005 && l.lower <= mark * 0.995;
}

/**
 * Chips for levels no row already asks about, worked out from `anchor` and still askable at the
 * live `mark`: a near ±3 % pair, a far pair, then ±10 % and a tighter-target pair (so that with few
 * markets every grouped row can offer one).
 */
export function extraLevels(anchor: number, mark: number = anchor): Levels[] {
  const pairs = assetPairs(anchor).map((p) => p.levels);
  const out: Levels[] = [];
  const shapes: readonly (readonly [number, number])[] = [
    [0.03, 0.03],
    [0.3, 0.2],
    [0.1, 0.1],
    [0.05, 0.15],
  ];
  for (const [up, down] of shapes) {
    const l = roundLevels(anchor, up, down);
    if (straddles(l, mark) && !pairs.some((p) => sameLevels(p, l)) && !out.some((p) => sameLevels(p, l))) out.push(l);
  }
  return out;
}

const byMark = (m: MarketSummary) => m.mark;

/**
 * Rows for the Markets table, grouped by asset. With many markets (the mockup's 8) it is one row
 * per asset, the headline question, with the asset's other popular pairs as chips. With few (Phoenix
 * lists 3 today) each asset also gets compact rows for its closer and wider pairs under the lead
 * row (no repeated ticker, chart or 24h), and the lead row's chips offer pairs no row asks about.
 */
export function questionRows(markets: readonly MarketSummary[], expand = markets.length <= 4, anchorOf: (m: MarketSummary) => number = byMark): QuestionRow[] {
  return markets.flatMap((m): QuestionRow[] => {
    const anchor = anchorOf(m);
    const pairs = assetPairs(anchor).filter((p) => straddles(p.levels, m.mark));
    const [first] = pairs;
    if (!first) return [];
    if (!expand) return [{ market: m, levels: first.levels, kind: first.kind, lead: true, others: pairs.slice(1).map((p) => p.levels) }];
    // One further pair per grouped row (the table shows one "Other levels" chip each).
    const chips = extraLevels(anchor, m.mark);
    return pairs.map((p, i) => {
      const chip = chips[i];
      return { market: m, levels: p.levels, kind: p.kind, lead: i === 0, others: chip ? [chip] : [] };
    });
  });
}


/** Every level pair the Markets screen quotes for a market: its rows, plus the aside's rungs if featured. */
export function screenPairs(m: MarketSummary, featured: boolean, anchor: number = m.mark): Levels[] {
  const out: Levels[] = [];
  const add = (l: Levels) => {
    if (straddles(l, m.mark) && !out.some((x) => sameLevels(x, l))) out.push(l);
  };
  for (const p of assetPairs(anchor)) add(p.levels);
  if (featured) for (const l of rungLevels(m.mark, anchor)) add(l);
  // The "Start with one of these" coin-flip suggestion (worked out from the live price).
  add(coinFlipLevels(m.mark, m.tick));
  return out;
}

/** Cache key of a quote request (shared by the client cache and the server-rendered seed). */
export function quoteKey(r: { symbol: string; direction: "up" | "down"; upper: number; lower: number; stake: number; wallet?: string }): string {
  return [r.symbol, r.direction, r.upper, r.lower, r.stake, r.wallet ?? ""].join("|");
}

/** Colour for a 24h move: sage up, clay down, neutral ink-3 when flat or unknown. */
export function changeTone(change: number): string {
  return !Number.isFinite(change) || Math.abs(change) < 0.00005 ? "text-ink-3" : change > 0 ? "text-up-text" : "text-down-text";
}

/**
 * The three rungs of "Try other levels" around the headline pair: lower target, headline, higher
 * floor. Worked out from `anchor` (today's question, see anchors.ts); a rung the live `mark` has
 * crossed is left out.
 */
export function rungLevels(mark: number, anchor: number = mark): readonly Levels[] {
  const h = headlineLevels(anchor);
  const step = roundStep(anchor);
  const nearTarget = snap(anchor + (h.upper - anchor) / 2, step);
  const nearFloor = snap(anchor - (anchor - h.lower) / 2, step);
  const rungs: Levels[] = [];
  if (nearTarget > anchor && nearTarget < h.upper) rungs.push({ upper: nearTarget, lower: h.lower });
  rungs.push(h);
  if (nearFloor < anchor && nearFloor > h.lower) rungs.push({ upper: h.upper, lower: nearFloor });
  return rungs.filter((l) => straddles(l, mark));
}

/** Relative distance from the mark to the nearer headline level (0.02 = 2 %). */
export function nearestLevelDistance(m: MarketSummary, anchor: number = m.mark): number {
  const l = headlineLevels(anchor);
  return Math.min((l.upper - m.mark) / m.mark, (m.mark - l.lower) / m.mark);
}

export const FILTERS = [
  { id: "all", label: "All" },
  { id: "trending", label: "Trending" },
  { id: "near", label: "Near a level" },
  { id: "majors", label: "Majors" },
] as const;
export type FilterId = (typeof FILTERS)[number]["id"];

export const SORTS = [
  { id: "closest", label: "Closest to a level" },
  { id: "chance", label: "Highest chance" },
  { id: "move", label: "Biggest move today" },
  { id: "name", label: "Name, A to Z" },
] as const;
export type SortId = (typeof SORTS)[number]["id"];

const MAJORS = new Set(["BTC", "ETH", "SOL"]);

/** Filter tab + search query, then sort. Never mutates `markets`. */
export function visibleMarkets(
  markets: readonly MarketSummary[],
  filter: FilterId,
  query: string,
  sort: SortId,
  anchorOf: (m: MarketSummary) => number = byMark,
): MarketSummary[] {
  const q = query.trim().toLowerCase();
  let rows = markets.filter((m) => !q || `${m.symbol} ${m.name}`.toLowerCase().includes(q));
  if (filter === "majors") rows = rows.filter((m) => MAJORS.has(m.symbol));
  if (filter === "trending") rows = [...rows].sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h)).slice(0, Math.max(1, Math.ceil(rows.length / 2)));
  if (filter === "near") rows = rows.filter((m) => nearestLevelDistance(m, anchorOf(m)) < 0.065);
  const key: Record<SortId, (m: MarketSummary) => number | string> = {
    closest: (m) => nearestLevelDistance(m, anchorOf(m)),
    chance: (m) => -chanceOf(m, anchorOf(m)),
    move: (m) => -Math.abs(m.change24h),
    name: (m) => m.symbol,
  };
  // Trending always lists the biggest move first, whatever the sort says.
  const k = filter === "trending" ? key.move : key[sort];
  return [...rows].sort((a, b) => {
    const x = k(a);
    const y = k(b);
    return typeof x === "string" && typeof y === "string" ? x.localeCompare(y) : (x as number) - (y as number);
  });
}

/**
 * The filter tabs worth showing: "All", plus every tab that changes what the table lists. A tab
 * that would list exactly what "All" lists (Majors when every market is a major) or nothing at all
 * is hidden, so no tab ever looks broken.
 */
export function usefulFilters(markets: readonly MarketSummary[]): FilterId[] {
  const all = visibleMarkets(markets, "all", "", "closest").map((m) => m.symbol).join();
  return FILTERS.map((f) => f.id).filter((id) => {
    if (id === "all") return true;
    const list = visibleMarkets(markets, id, "", "closest");
    return list.length > 0 && list.map((m) => m.symbol).join() !== all;
  });
}

/** Chance the headline target (asked from `anchor`) comes first, at the live mark. */
export function chanceOf(m: MarketSummary, anchor: number = m.mark): number {
  return chance(m.mark, headlineLevels(anchor), "up");
}

/** Live closes: the last hourly close replaced by the live mark, so charts move with the price. */
export function liveCloses(closes: readonly number[], mark: number): number[] {
  return closes.length ? [...closes.slice(0, -1), mark] : [];
}

/**
 * Vertical price range for a level chart, framed like the mockup (target ⅓ of the gap above the
 * top, floor ⅔ of the gap below the bottom: $70/$58 → $50…$76), widened to fit the data.
 */
export function levelRange(values: readonly number[], levels: Levels, above = 0.5, below = 2 / 3): { lo: number; hi: number } {
  const span = levels.upper - levels.lower;
  let hi = levels.upper + span * above;
  let lo = levels.lower - span * below;
  const dMax = Math.max(...values);
  const dMin = Math.min(...values);
  const pad = span * 0.06;
  if (dMax + pad > hi) hi = dMax + pad;
  if (dMin - pad < lo) lo = dMin - pad;
  return { lo, hi };
}

/** Shader uniform (0 bottom → 1 top of the field) for a price drawn in a chart box inside it. */
export function fieldLevel(p: number, range: { lo: number; hi: number }, box: { top: number; height: number }, fieldHeight: number): number {
  const y = box.top + ((range.hi - p) / (range.hi - range.lo)) * box.height;
  return Math.min(1, Math.max(0, 1 - y / fieldHeight));
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** 3 → "three" (up to nine), then digits. */
export function countWord(n: number): string {
  return WORDS[n] ?? String(n);
}

/** "Good morning" / "Good afternoon" / "Good evening" for a local hour. */
export function greeting(hour: number | null): string {
  if (hour === null) return "Welcome back";
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** "If wrong": the stake lost net of what comes back, always to the cent ("−$10.00", "−$9.84"). */
export function ifWrongText(stake: number, backIfStop: number): string {
  const loss = Math.max(0, Math.round((stake - backIfStop) * 100) / 100);
  return `−$${loss.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
