/**
 * Today's questions on the Markets screen (04 / M3) hold still.
 *
 * Each market's questions ("$70 before $58?", the closer and wider pairs, the aside's rungs) are
 * worked out from an *anchor* price, not from the live mark. The anchor is the mark when the person
 * first saw that market today, kept for the rest of the (UTC) day in a small cookie, so a row asks
 * the same question on every 5 s refresh and on every visit that day; only its chance and payouts
 * move with the price. The server reads the same cookie, so its first paint (and its seeded $10
 * quotes) asks the same questions as the client. A market is re-anchored to the live mark only when
 * one of its questions no longer straddles the price (it was answered, or it is now closer than the
 * 0.5 % minimum), and every day starts fresh.
 *
 * Pure helpers only (shared by app/markets/page.tsx on the server and the client screen).
 */
import type { MarketSummary } from "@/lib/api/types";
import { assetPairs, straddles } from "./market-utils";

export const ANCHOR_COOKIE = "before-anchors";
/** One anchor per symbol; the screen lists a handful of markets, so this stays tiny. */
const MAX_SYMBOLS = 40;

export type Anchors = Readonly<Record<string, number>>;

/** "2026-12-07": the UTC day anchors belong to (the same on the server and in the browser). */
export function utcDay(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Whether every table question worked out from `anchor` can still be asked at `mark`. */
export function questionsHold(anchor: number, mark: number): boolean {
  if (!(anchor > 0) || !(mark > 0)) return false;
  return assetPairs(anchor).every((p) => straddles(p.levels, mark));
}

/** The anchor to ask this market's questions from: the kept one while they hold, else the mark. */
export function anchorFor(m: Pick<MarketSummary, "symbol" | "mark">, anchors: Anchors): number {
  const a = anchors[m.symbol];
  return a !== undefined && (a === m.mark || questionsHold(a, m.mark)) ? a : m.mark;
}

/**
 * `anchors` updated for the markets on screen: a market seen for the first time, or whose
 * questions were answered, is anchored at its live mark. Markets not in `markets` keep theirs.
 * Returns the same object when nothing changed (callers compare by identity).
 */
export function resolveAnchors(markets: readonly Pick<MarketSummary, "symbol" | "mark">[], anchors: Anchors): Anchors {
  let next: Record<string, number> | null = null;
  for (const m of markets) {
    if (!(m.mark > 0)) continue;
    const a = anchorFor(m, anchors);
    if (anchors[m.symbol] !== a) {
      next ??= { ...anchors };
      next[m.symbol] = a;
    }
  }
  return next ?? anchors;
}

/** Cookie value: URI-encoded JSON `{ d: day, a: { SOL: 61.42, … } }`. */
export function serializeAnchors(anchors: Anchors, day: string): string {
  const a: Record<string, number> = {};
  for (const [k, v] of Object.entries(anchors).slice(0, MAX_SYMBOLS)) if (Number.isFinite(v) && v > 0) a[k] = v;
  return encodeURIComponent(JSON.stringify({ d: day, a }));
}

/** Reads a cookie value; anything malformed, or from another day, is no anchors. */
export function parseAnchors(raw: string | undefined | null, day: string): Anchors {
  if (!raw) return {};
  let text = raw;
  try {
    text = decodeURIComponent(raw);
  } catch {
    // Already decoded.
  }
  try {
    const v = JSON.parse(text) as { d?: unknown; a?: unknown };
    if (v.d !== day || !v.a || typeof v.a !== "object") return {};
    const out: Record<string, number> = {};
    for (const [k, n] of Object.entries(v.a as Record<string, unknown>).slice(0, MAX_SYMBOLS)) {
      if (/^[A-Z0-9]{1,12}$/.test(k) && typeof n === "number" && Number.isFinite(n) && n > 0) out[k] = n;
    }
    return out;
  } catch {
    return {};
  }
}
