/**
 * Share page data (PLAN §5.2 F10/F11, D11): GET /api/share/:code, /b/:code and /api/og/:code.
 *
 * Public view of one bet confirmed on chain: the question, chance at entry, stake, truncated wallet,
 * live state and the live chance now. Never the full wallet. Bets that never landed (no opened_at)
 * and seed demo rows are not shareable (404).
 *
 * "Take this bet" (F11): the same absolute levels while the mark is still strictly between them and
 * no level has been touched; otherwise the same shape (distances from the mark at entry) applied to
 * the current mark, snapped to the tick.
 */
import { liveChance, snapPrice } from "@before/core";
import type { BetDirection, MarketSymbol, ShareResponse } from "@/lib/api-types";
import { STATUS_COPY } from "@/lib/bet-status";
import { bothAmounts, levelsOf, question } from "./bets/copy";
import { isLive, isPreOpen, priceOf, usdFromNative, type BetRecord } from "./bets/model";
import { buildFactsOf } from "./bets/reconcile";
import { getBackAtFill, solscanTx, truncateWallet } from "./bets/views";
import type { ServerDeps } from "./deps";
import { GUARDS } from "./config";
import { ApiError } from "./http";

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** Share codes are 8 chars from newBetCode's alphabet; accept a little slack, nothing else. */
export const SHARE_CODE_RE = /^[0-9a-z]{4,16}$/;

/** Statuses where a level was touched: the original levels are gone (F11 "This one's settled"). */
const TOUCHED = new Set(["WON", "LOST_STOP", "LOST_LIQUIDATED", "TRIGGER_STUCK"]);

export function isShareable(b: BetRecord): boolean {
  return b.openedAt !== null && !b.isDemo && !isPreOpen(b.status) && b.status !== "FAILED_OPEN" && Number.isFinite(b.tickUsd);
}

/** Mark at entry: the actual fill when known, else implied by the entry chance (P = (P0−L)/(U−L)). */
export function entryMarkOf(b: Pick<BetRecord, "entryPrice" | "pEntry" | "direction">, upper: number, lower: number): number | null {
  if (b.entryPrice !== null && b.entryPrice > 0) return b.entryPrice;
  if (b.pEntry === null || !(b.pEntry > 0 && b.pEntry < 1)) return null;
  const pUp = b.direction === "up_first" ? b.pEntry : 1 - b.pEntry;
  return lower + pUp * (upper - lower);
}

export interface TakeInput {
  symbol: string;
  direction: BetDirection;
  upper: number;
  lower: number;
  status: string;
  entryMark: number | null;
  mark: number | null;
  tickUsd: number;
  stake: number;
}

/** F11: what "Take this bet" prefills. Null levels when there is no live mark. */
export function takeOffer(t: TakeInput): ShareResponse["take"] {
  const d = t.direction === "up_first" ? "up" : "down";
  const stake = Math.min(GUARDS.maxStakeUsd, Math.max(GUARDS.productMinStakeUsd, Math.round(t.stake)));
  if (t.mark === null) return { mode: "unavailable", upper: null, lower: null, direction: d, stake, upPct: null, downPct: null };
  const between = t.mark > t.lower && t.mark < t.upper;
  if (between && !TOUCHED.has(t.status)) {
    return { mode: "same", upper: t.upper, lower: t.lower, direction: d, stake, upPct: r4((t.upper - t.mark) / t.mark), downPct: r4((t.mark - t.lower) / t.mark) };
  }
  if (t.entryMark === null || !(t.entryMark > t.lower && t.entryMark < t.upper)) {
    return { mode: "unavailable", upper: null, lower: null, direction: d, stake, upPct: null, downPct: null };
  }
  const upPct = (t.upper - t.entryMark) / t.entryMark;
  const downPct = (t.entryMark - t.lower) / t.entryMark;
  const upper = snapPrice(t.mark * (1 + upPct), t.tickUsd);
  const lower = snapPrice(t.mark * (1 - downPct), t.tickUsd);
  if (!(upper > t.mark && lower < t.mark)) return { mode: "unavailable", upper: null, lower: null, direction: d, stake, upPct: null, downPct: null };
  return { mode: "shape", upper, lower, direction: d, stake, upPct: r4(upPct), downPct: r4(downPct) };
}

/** Pure view of a bet for the share page; `mark` is the live mark (null when unavailable). */
export function toShareView(b: BetRecord, mark: number | null, now: number, getBack: { ifTarget: number | null; ifStop: number | null } = { ifTarget: null, ifStop: null }): ShareResponse {
  const upper = priceOf(b.upperTicks, b.tickUsd);
  const lower = priceOf(b.lowerTicks, b.tickUsd);
  const { target, stop } = levelsOf(b.direction, upper, lower);
  const d = b.direction === "up_first" ? "up" : "down";
  const stake = Number(b.stakeNative) / 1e6;
  const returned = usdFromNative(b.returnedNative);
  const status = b.status as ShareResponse["status"];
  const live = isLive(b.status);
  const copy = STATUS_COPY[status];
  const entryMark = entryMarkOf(b, upper, lower);
  return {
    code: b.code,
    symbol: b.symbol as MarketSymbol,
    direction: d,
    directionCode: b.direction,
    question: question(b.symbol, b.direction, upper, lower),
    upper,
    lower,
    target,
    stop,
    tick: b.tickUsd,
    stake: r2(stake),
    wallet: truncateWallet(b.wallet),
    chanceAtEntry: b.pEntry,
    entryMark,
    status,
    statusLabel: copy?.label ?? status,
    live,
    settled: copy?.settled ?? false,
    mark,
    liveChance: mark !== null && upper > lower ? r4(liveChance(mark, upper, lower, d)) : null,
    progress: mark !== null && upper > lower ? r4(Math.min(1, Math.max(0, (mark - lower) / (upper - lower)))) : null,
    getBackIfTarget: getBack.ifTarget === null ? null : r2(getBack.ifTarget),
    getBackIfStop: getBack.ifStop === null ? null : r2(getBack.ifStop),
    summary: getBack.ifTarget !== null && getBack.ifStop !== null ? bothAmounts(b.direction, upper, lower, getBack.ifTarget, getBack.ifStop) : null,
    returned: returned === null ? null : r2(returned),
    result: returned === null || !(copy?.settled ?? false) ? null : r2(returned - stake),
    openedAt: b.openedAt ? b.openedAt.toISOString() : null,
    settledAt: b.settledAt ? b.settledAt.toISOString() : null,
    openUrl: solscanTx(b.openSig),
    closeUrl: solscanTx(b.closeSig),
    isCanary: b.isCanary,
    take: takeOffer({ symbol: b.symbol, direction: b.direction, upper, lower, status: b.status, entryMark, mark, tickUsd: b.tickUsd, stake }),
    updatedAt: new Date(now).toISOString(),
  };
}

/** Loads the share view; 404 for unknown, unconfirmed or demo bets. The live mark is best effort. */
export async function loadShare(d: Pick<ServerDeps, "store" | "markets" | "now">, rawCode: string): Promise<ShareResponse> {
  const code = rawCode.trim().toLowerCase();
  if (!SHARE_CODE_RE.test(code)) throw new ApiError(404, "NOT_FOUND", "Bet not found.");
  const bet = await d.store.getBetByCode(code);
  if (!bet || !isShareable(bet)) throw new ApiError(404, "NOT_FOUND", "Bet not found.");
  let mark: number | null = null;
  try {
    mark = (await d.markets.snapshot(bet.symbol)).mark.price;
  } catch {
    mark = null;
  }
  let getBack: { ifTarget: number | null; ifStop: number | null } = { ifTarget: null, ifStop: null };
  if (bet.quoteId) {
    const q = await d.store.getQuote(bet.quoteId).catch(() => null);
    if (q) {
      // Same source as My Bets: recomputed at the actual fill (§4.5), else the build-time numbers.
      const facts = buildFactsOf(q);
      const atFill = getBackAtFill(bet, q);
      getBack = { ifTarget: atFill?.ifTarget ?? facts.getBackIfTarget ?? q.rWin, ifStop: atFill?.ifStop ?? facts.getBackIfStop ?? q.rLose };
    }
  }
  return toShareView(bet, mark, d.now(), getBack);
}
