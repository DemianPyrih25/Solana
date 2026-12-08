/**
 * Pure settlement logic (PLAN §4.9): map Phoenix positions to bet states, match a bet to its
 * position, and compute the watchdog state of a live bet. No I/O here; ./reconcile.ts applies it.
 */
import type { PositionCloseReason, PositionSummary, TraderStateSnapshotResponse } from "@before/phoenix";
import { nearLevel, NEAR_LEVEL_PCT } from "@/lib/near-level";
import { BET_PARAMS } from "../config";
import { priceOf, type BetRecord, type BetStatus } from "./model";

/** Watchdog thresholds (§4.9). */
export const WATCHDOG = {
  /** NEAR_TARGET / NEAR_STOP: mark within 2 % of a level (|mark − level| / level, the shared `@/lib/near-level` rule). */
  nearPct: NEAR_LEVEL_PCT,
  /** TRIGGER_STUCK: mark beyond a level for more than 60 s with the position still open. */
  stuckMs: 60_000,
  /** LIQ_RISK: live liquidation price within 0.5 % of L* / U*. */
  liqRiskPct: 0.005,
  /** PENDING_UNKNOWN: reconcile by signature + memo for 90 s, then OPEN or FAILED_OPEN. */
  unknownWindowMs: 90_000,
  /** Bets built but never reported: give up once the blockhash expired and this long passed. */
  unsignedGiveUpMs: 180_000,
} as const;

export interface Settlement {
  status: BetStatus;
  closeReason: string;
  /** Proceeds back in the Before balance: stake + netPnl, never below 0 (D1). */
  returnedNative: bigint;
  netPnl: number;
  fees: number;
  funding: number;
  /** Raise an ops incident (liquidation guardrail, reversal). */
  alert: "liquidated" | "reversed" | null;
}

/**
 * `subaccounts[].collateral` in trader state is NATIVE USDC (1e-6 $) as an integer string
 * (LIVE 2026-12-07: "77512783" = $77.51; see @before/phoenix types). Returns USD, null if unparseable.
 */
export function collateralUsd(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n / 1e6 : null;
}

const num = (s: string | null | undefined): number => {
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

/** Maps a CLOSED Phoenix position to the final state (§4.9 table). */
export function settleFromPosition(bet: Pick<BetRecord, "stakeNative">, pos: PositionSummary, ourCloseConfirmed: boolean): Settlement {
  const reason: PositionCloseReason | "unknown" = pos.closeReason ?? "unknown";
  let status: BetStatus;
  let alert: Settlement["alert"] = null;
  switch (reason) {
    case "takeProfit":
      status = "WON";
      break;
    case "stopLoss":
      status = "LOST_STOP";
      break;
    case "liquidated":
      status = "LOST_LIQUIDATED";
      alert = "liquidated";
      break;
    case "adl":
    case "marketSettled":
      status = "CLOSED_BY_EXCHANGE";
      break;
    case "reversed":
      status = "ERROR_REVERSED";
      alert = "reversed";
      break;
    case "closed":
    case "unknown":
    default:
      status = ourCloseConfirmed ? "CASHED_OUT" : "CLOSED_EXTERNALLY";
  }
  const netPnl = num(pos.netPnl);
  const returned = Number(bet.stakeNative) + Math.round(netPnl * 1e6);
  return {
    status,
    closeReason: reason,
    returnedNative: BigInt(Math.max(0, returned)),
    netPnl,
    fees: num(pos.fees),
    funding: num(pos.fundingPayment),
    alert,
  };
}

/** Surrogate dedupe signature for a settlement Phoenix executed itself (no tx signature in the positions API). */
export function settlementSig(bet: Pick<BetRecord, "closeSig">, pos: PositionSummary): string {
  if (bet.closeSig) return bet.closeSig;
  const k = pos.closeKey;
  return `pos:${pos.positionId}:${k ? `${k.slot}.${k.slotIndex}.${k.eventIndex}` : "closed"}`;
}

/**
 * Finds the Phoenix position of a bet: by stored position id; else same market, isolated
 * subaccount (> 0, and equal when known), matching side, opened no earlier than 2 min before the
 * bet was built, and not already claimed by another bet. The earliest such position wins (one
 * open bet per asset, D6).
 *
 * Once a bet knows its position id it never falls back to the fuzzy match: if the positions
 * list does not show that id (paging, API lag) the answer is "not visible yet", never a
 * different position (which would settle this bet with someone else's result).
 */
export function matchPosition(
  bet: BetRecord,
  positions: readonly PositionSummary[],
  claimed: ReadonlySet<string> = new Set(),
): PositionSummary | null {
  if (bet.phoenixPositionId) return positions.find((p) => p.positionId === bet.phoenixPositionId) ?? null;
  const side = bet.direction === "up_first" ? "long" : "short";
  const after = bet.createdAt.getTime() - 120_000;
  const candidates = positions
    .filter((p) => !claimed.has(p.positionId))
    .filter((p) => p.marketSymbol.toUpperCase() === bet.symbol.toUpperCase())
    .filter((p) => p.subaccountIndex > 0 && (bet.subaccountIndex === null || p.subaccountIndex === bet.subaccountIndex))
    .filter((p) => p.side === side)
    .filter((p) => Date.parse(p.openedAt) >= after)
    .sort((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt));
  return candidates[0] ?? null;
}

/** Entry facts from an (open or closed) position: fill price, size in lots, subaccount, id. */
export function fillFromPosition(pos: PositionSummary, lot: number) {
  const size = num(pos.peakSize) || num(pos.entrySize);
  return {
    entryPrice: num(pos.avgEntryPrice) || null,
    lots: lot > 0 ? Math.round(size / lot) : null,
    subaccountIndex: pos.subaccountIndex,
    phoenixPositionId: pos.positionId,
    openedAt: new Date(pos.openedAt),
  };
}

export interface LivePositionFacts {
  /** Isolated collateral (USD). */
  collateral: number | null;
  /** Unsettled funding owed BY the position (USD, positive = owed). */
  unsettledFundingOwed: number | null;
  /** Live liquidation price (USD), from trader state margin. */
  liquidationPrice: number | null;
  /** Remaining triggers on the position (conditional TP/SL). */
  triggers: { index: number; direction: "greater_than" | "less_than"; triggerTicks: number }[];
  /**
   * Bracket legs still resting on the position, from every trigger list (conditional and plain
   * TP/SL), by side of the entry: `above` = greater-than trigger, `below` = less-than trigger.
   */
  legs: { above: boolean; below: boolean };
  /** Signed base lots (> 0 long). */
  baseLots: number;
  entryPriceTicks: number | null;
}

const tokenAmount = (t: { value: number; decimals: number; ui?: string } | null | undefined): number | null => {
  if (!t) return null;
  const ui = Number(t.ui);
  if (t.ui !== undefined && Number.isFinite(ui)) return ui;
  return Number.isFinite(t.value) ? t.value / 10 ** t.decimals : null;
};

/** Reads one isolated subaccount's position facts from a trader-state snapshot. */
export function livePositionFacts(state: TraderStateSnapshotResponse | null, subaccountIndex: number | null, symbol: string): LivePositionFacts | null {
  if (!state || subaccountIndex === null) return null;
  const sub = state.snapshot.subaccounts.find((s) => s.subaccountIndex === subaccountIndex);
  const pos = sub?.positions?.find((p) => p.symbol.toUpperCase() === symbol.toUpperCase());
  if (!sub || !pos) return null;
  const margin = sub.margin?.positions?.[pos.symbol];
  const entryTicks = Number(pos.entryPriceTicks);
  const triggers: LivePositionFacts["triggers"] = [];
  const seen = new Set<string>();
  const add = (id: string, trig: string) => {
    const index = Number(id);
    const t = Number(trig);
    if (!Number.isSafeInteger(index) || !Number.isFinite(t)) return;
    const direction = t > entryTicks ? "greater_than" : "less_than";
    const key = `${index}:${direction}`;
    if (seen.has(key)) return;
    seen.add(key);
    triggers.push({ index, direction, triggerTicks: t });
  };
  for (const t of pos.conditionalTakeProfitTriggers ?? []) add(t.conditionalTakeProfitId, t.trigger.triggerPriceTicks);
  for (const t of pos.conditionalStopLossTriggers ?? []) add(t.conditionalStopLossId, t.trigger.triggerPriceTicks);
  const legs = { above: false, below: false };
  for (const t of [...(pos.takeProfitTriggers ?? []), ...(pos.stopLossTriggers ?? []), ...(pos.conditionalTakeProfitTriggers ?? []), ...(pos.conditionalStopLossTriggers ?? [])]) {
    const tt = Number(t.trigger?.triggerPriceTicks);
    if (!Number.isFinite(tt) || !Number.isFinite(entryTicks)) continue;
    if (tt > entryTicks) legs.above = true;
    else legs.below = true;
  }
  const owedToTrader = tokenAmount(sub.margin?.unsettledFundingOwed);
  return {
    collateral: collateralUsd(sub.collateral),
    // Phoenix: positive = funding the trader RECEIVES; core wants positive = owed.
    unsettledFundingOwed: owedToTrader === null ? null : -owedToTrader,
    liquidationPrice: tokenAmount(margin?.liquidationPrice),
    triggers,
    legs,
    baseLots: Number(pos.basePositionLots),
    entryPriceTicks: Number.isFinite(entryTicks) ? entryTicks : null,
  };
}

export interface WatchdogInput {
  bet: Pick<BetRecord, "direction" | "upperTicks" | "lowerTicks" | "tickUsd" | "openedAt">;
  mark: number;
  now: number;
  marketActive: boolean;
  /** When the mark was first seen beyond a level (null = inside the range). */
  beyondSince: number | null;
  liquidationPrice: number | null;
  /** 90th-percentile hitting time at entry (days). */
  p90Days: number | null;
  /**
   * The live position has lost its protection (§4.9 OPEN needs both triggers; §4.10 partial
   * liquidation): both bracket legs gone, or the size shrank below the bet's lots. Null/false
   * when trader state is unavailable.
   */
  unprotected?: boolean;
}

/** Watchdog state of a live bet (§4.9, §7.6 step 3). Highest priority first. */
export function watchdogStatus(i: WatchdogInput): BetStatus {
  const U = priceOf(i.bet.upperTicks, i.bet.tickUsd);
  const L = priceOf(i.bet.lowerTicks, i.bet.tickUsd);
  const long = i.bet.direction === "up_first";
  if (!i.marketActive) return "MARKET_HALTED";
  if (i.liquidationPrice !== null && i.liquidationPrice > 0) {
    const bound = long ? L * (1 - BET_PARAMS.delta) : U * (1 + BET_PARAMS.delta);
    const risky = long ? i.liquidationPrice >= bound * (1 - WATCHDOG.liqRiskPct) : i.liquidationPrice <= bound * (1 + WATCHDOG.liqRiskPct);
    if (risky) return "LIQ_RISK";
  }
  if (i.beyondSince !== null && i.now - i.beyondSince > WATCHDOG.stuckMs) {
    // "Target reached, tap to collect" only past the TARGET. Past the stop with the position still
    // open, the stop did not fire: that is a cash-out-now situation, never a "collect your win".
    const pastTarget = long ? i.mark >= U : i.mark <= L;
    const pastStop = long ? i.mark <= L : i.mark >= U;
    if (pastTarget) return "TRIGGER_STUCK";
    if (pastStop) return "LIQ_RISK";
  }
  // No stop left (or a partial liquidation): the user should cash out. Not while the mark is past
  // a level: the trigger is firing, and TRIGGER_STUCK takes over after 60 s.
  if (i.unprotected && i.beyondSince === null) return "LIQ_RISK";
  const target = long ? U : L;
  const stop = long ? L : U;
  const near = nearLevel(i.mark, target, stop, WATCHDOG.nearPct);
  if (near) return near === "floor" ? "NEAR_STOP" : "NEAR_TARGET";
  if (i.p90Days !== null && i.bet.openedAt && i.now - i.bet.openedAt.getTime() > i.p90Days * 86_400_000) return "LONG_OPEN";
  return "OPEN";
}

/** True when the mark is at or past either level. */
export function isBeyondLevel(bet: Pick<BetRecord, "upperTicks" | "lowerTicks" | "tickUsd">, mark: number): boolean {
  return mark >= priceOf(bet.upperTicks, bet.tickUsd) || mark <= priceOf(bet.lowerTicks, bet.tickUsd);
}

/**
 * Why a live position counts as unprotected (see {@link WatchdogInput.unprotected}), or null.
 * `legs_missing`: no bracket leg rests on the position; `stop_missing`: the stop leg is gone
 * (long: below the entry, short: above). `size_reduced`: fewer base lots than the bet holds
 * (partial liquidation or ADL; §4.10 treats any liquidation as an ops alert).
 */
export function unprotectedReason(
  live: LivePositionFacts | null,
  bet: Pick<BetRecord, "direction" | "lots">,
): "legs_missing" | "stop_missing" | "size_reduced" | null {
  if (!live || !Number.isFinite(live.baseLots) || live.baseLots === 0) return null;
  if (!live.legs.above && !live.legs.below) return "legs_missing";
  if (!(bet.direction === "up_first" ? live.legs.below : live.legs.above)) return "stop_missing";
  if (bet.lots > 0 && Math.abs(live.baseLots) < bet.lots) return "size_reduced";
  return null;
}
