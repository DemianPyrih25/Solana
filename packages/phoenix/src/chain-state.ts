/**
 * Reading Phoenix state for bets (PLAN §4.9, §4.10, §7.3, §7.6): trader state → funding and
 * isolated positions (what the bet / cash-out builders need), and positions → the facts the
 * settlement reconciler maps to §4.9 states. Pure functions over REST responses, plus thin
 * async wrappers over the read client.
 *
 * Units (LIVE 2026-12-07): `subaccounts[].collateral` is NATIVE USDC (1e-6 $) as an integer
 * string; `margin.*` are `{value, decimals, ui}` with value in 10^-decimals $; trigger and entry
 * prices are ticks; `basePositionLots` is signed lots.
 */
import type { PhoenixClient } from "./client";
import type {
  PositionCloseReason,
  PositionSummary,
  TokenAmount,
  TraderActivityState,
  TraderStatePosition,
  TraderStateSnapshotResponse,
  TraderStateSubaccount,
} from "./types";
import type { ConditionalExecutionDirection } from "./orders";

/** Native units of a TokenAmount, rescaled to 6 decimals (USDC). */
export function tokenAmountNative(t: TokenAmount | undefined | null): bigint | undefined {
  if (!t || !Number.isFinite(t.value)) return undefined;
  const v = BigInt(Math.trunc(t.value));
  if (t.decimals === 6) return v;
  return t.decimals > 6 ? v / 10n ** BigInt(t.decimals - 6) : v * 10n ** BigInt(6 - t.decimals);
}

function nativeOf(s: string | undefined): bigint {
  return s !== undefined && /^-?\d+$/.test(s) ? BigInt(s) : 0n;
}

export interface TriggerRef {
  kind: "takeProfit" | "stopLoss";
  /** `conditionalOrderIndex` for cancel-conditional-order (taken from the trigger id; mapping UNVERIFIED, T6). */
  index: number;
  executionDirection: ConditionalExecutionDirection;
  triggerPriceTicks: number;
  executionPriceTicks: number;
  status: string;
}

export interface IsolatedPosition {
  subaccountIndex: number;
  symbol: string;
  side: "long" | "short";
  /** |basePositionLots|. */
  lots: number;
  entryPriceTicks: number;
  entryPriceUsd: number | undefined;
  /** Subaccount collateral (native USDC). */
  collateralNative: bigint;
  /** Phoenix's live liquidation price, if reported (USD). */
  liquidationPriceUsd: number | undefined;
  unsettledFundingQuoteLots: bigint;
  triggers: TriggerRef[];
}

export interface TraderFunding {
  /** Phoenix's activity state. "uninitialized" ⇒ needs onboarding (F2). "cold" still trades market orders. */
  state: TraderActivityState;
  /** Subaccount 0 exists (onboarded). An unregistered wallet still gets a default snapshot from REST. */
  hasCrossAccount: boolean;
  /** Cross ("Before balance") collateral, native USDC. */
  crossCollateralNative: bigint;
  /** What can leave the cross account now (withdrawable quote collateral), native USDC. */
  crossFreeNative: bigint;
  /** Isolated children with collateral but no position: sweep candidates (§4.10 "idle collateral"). */
  idleChildSubaccounts: number[];
  /** Every isolated (subaccount > 0) position. */
  isolatedPositions: IsolatedPosition[];
  /** Symbols with any open position, cross or isolated (D6: one open bet per asset). */
  openSymbols: string[];
}

function triggerRefs(pos: TraderStatePosition): TriggerRef[] {
  const entry = Number(pos.entryPriceTicks);
  const out: TriggerRef[] = [];
  const push = (kind: TriggerRef["kind"], id: string, t: { triggerPriceTicks: string; executionPriceTicks: string }, status: string) => {
    const index = Number(id);
    const trig = Number(t.triggerPriceTicks);
    if (!Number.isSafeInteger(index)) return;
    const executionDirection: ConditionalExecutionDirection = trig > entry ? "greater_than" : "less_than";
    if (out.some((r) => r.index === index && r.executionDirection === executionDirection)) return;
    out.push({ kind, index, executionDirection, triggerPriceTicks: trig, executionPriceTicks: Number(t.executionPriceTicks), status });
  };
  for (const t of pos.conditionalTakeProfitTriggers ?? []) push("takeProfit", t.conditionalTakeProfitId, t.trigger, t.status);
  for (const t of pos.conditionalStopLossTriggers ?? []) push("stopLoss", t.conditionalStopLossId, t.trigger, t.status);
  return out;
}

function toIsolated(sub: TraderStateSubaccount, pos: TraderStatePosition): IsolatedPosition {
  const lots = Number(pos.basePositionLots);
  const liq = sub.margin?.positions?.[pos.symbol]?.liquidationPrice;
  const liqUsd = liq && liq.value > 0 ? Number(liq.ui) : undefined;
  return {
    subaccountIndex: sub.subaccountIndex,
    symbol: pos.symbol,
    side: lots >= 0 ? "long" : "short",
    lots: Math.abs(lots),
    entryPriceTicks: Number(pos.entryPriceTicks),
    entryPriceUsd: pos.entryPriceUsd === undefined ? undefined : Number(pos.entryPriceUsd),
    collateralNative: nativeOf(sub.collateral),
    liquidationPriceUsd: liqUsd !== undefined && Number.isFinite(liqUsd) ? liqUsd : undefined,
    unsettledFundingQuoteLots: nativeOf(pos.unsettledFundingQuoteLots),
    triggers: triggerRefs(pos),
  };
}

/** Pure: trader state → funding + isolated positions. */
export function traderFunding(res: TraderStateSnapshotResponse): TraderFunding {
  const subs = res.snapshot.subaccounts ?? [];
  const cross = subs.find((s) => s.subaccountIndex === 0);
  const crossCollateralNative = nativeOf(cross?.collateral);
  const withdrawable = tokenAmountNative(cross?.margin?.withdrawableQuoteCollateral);
  const crossFreeNative = withdrawable === undefined ? crossCollateralNative : withdrawable < crossCollateralNative ? withdrawable : crossCollateralNative;
  const isolatedPositions: IsolatedPosition[] = [];
  const idle: number[] = [];
  const open = new Set<string>();
  for (const s of subs) {
    const positions = (s.positions ?? []).filter((p) => Number(p.basePositionLots) !== 0);
    for (const p of positions) open.add(p.symbol);
    if (s.subaccountIndex === 0) continue;
    for (const p of positions) isolatedPositions.push(toIsolated(s, p));
    if (positions.length === 0 && nativeOf(s.collateral) > 0n) idle.push(s.subaccountIndex);
  }
  return {
    state: res.snapshot.capabilities?.state ?? "uninitialized",
    hasCrossAccount: cross !== undefined,
    crossCollateralNative,
    crossFreeNative: crossFreeNative < 0n ? 0n : crossFreeNative,
    idleChildSubaccounts: idle,
    isolatedPositions,
    openSymbols: [...open].sort(),
  };
}

export async function readTraderFunding(phx: Pick<PhoenixClient, "getTraderState">, authority: string): Promise<TraderFunding> {
  return traderFunding(await phx.getTraderState(authority, { traderPdaIndex: 0 }));
}

/**
 * The isolated position a bet refers to: by subaccount if known, else the single isolated
 * position in that symbol (D6 guarantees at most one per asset in MVP). Undefined if none.
 */
export function findBetPosition(f: TraderFunding, symbol: string, subaccountIndex?: number): IsolatedPosition | undefined {
  const matches = f.isolatedPositions.filter((p) => p.symbol === symbol && (subaccountIndex === undefined || p.subaccountIndex === subaccountIndex));
  return matches.length === 1 ? matches[0] : subaccountIndex === undefined ? undefined : matches[0];
}

// ───────────────────────── settlement input (§4.9) ─────────────────────────

/** Terminal §4.9 status a close reason points to. "closed" needs the caller's close-signature check. */
export type TerminalHint = "WON" | "LOST_STOP" | "LOST_LIQUIDATED" | "CASHED_OUT" | "CLOSED_EXTERNALLY" | "CLOSED_BY_EXCHANGE" | "ERROR_REVERSED";

export function terminalHint(reason: PositionCloseReason | null | undefined, closedByBefore?: boolean): TerminalHint | undefined {
  switch (reason) {
    case "takeProfit":
      return "WON";
    case "stopLoss":
      return "LOST_STOP";
    case "liquidated":
      return "LOST_LIQUIDATED";
    case "adl":
    case "marketSettled":
      return "CLOSED_BY_EXCHANGE";
    case "reversed":
      return "ERROR_REVERSED";
    case "closed":
      return closedByBefore === undefined ? undefined : closedByBefore ? "CASHED_OUT" : "CLOSED_EXTERNALLY";
    default:
      return undefined;
  }
}

export interface BetMatch {
  symbol: string;
  /** Isolated subaccount recorded at confirm time, if known. */
  subaccountIndex?: number;
  /** Ignore positions opened before this (ms). Use the open tx's block time minus a margin. */
  openedAfterMs?: number;
  /** Stake C in USD, to compute the amount returned. */
  stakeUsd?: number;
  /** Did our cash-out tx close it? (from the bet's close signature + Memo). */
  closedByBefore?: boolean;
}

export interface SettlementInput {
  found: boolean;
  positionId?: string;
  subaccountIndex?: number;
  status?: "open" | "closed";
  closeReason?: PositionCloseReason | null;
  hint?: TerminalHint;
  openedAt?: string;
  closedAt?: string | null;
  entryPrice?: number;
  exitPrice?: number | null;
  /** Base units. */
  size?: number;
  realizedPnl?: number;
  fees?: number;
  funding?: number;
  /** Phoenix `netPnl` = realized + funding − fees (USD). */
  netPnl?: number;
  /** C + netPnl, floored at 0, when the stake is known (what went back to the Before balance). */
  returnedUsd?: number;
  /** false when Phoenix's history does not cover the whole position. */
  complete?: boolean;
}

const num = (s: string | null | undefined) => (s === null || s === undefined ? undefined : Number(s));

/** Pure: pick the position for a bet and extract the facts the reconciler needs. */
export function settlementInput(positions: readonly PositionSummary[], bet: BetMatch): SettlementInput {
  const candidates = positions
    .filter((p) => p.marketSymbol === bet.symbol && p.subaccountIndex > 0)
    .filter((p) => bet.subaccountIndex === undefined || p.subaccountIndex === bet.subaccountIndex)
    .filter((p) => bet.openedAfterMs === undefined || Date.parse(p.openedAt) >= bet.openedAfterMs)
    .sort((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt));
  const p = candidates[0];
  if (!p) return { found: false };
  const netPnl = num(p.netPnl);
  const hint = p.status === "closed" ? terminalHint(p.closeReason, bet.closedByBefore) : undefined;
  return {
    found: true,
    positionId: p.positionId,
    subaccountIndex: p.subaccountIndex,
    status: p.status,
    closeReason: p.closeReason ?? null,
    ...(hint === undefined ? {} : { hint }),
    openedAt: p.openedAt,
    closedAt: p.closedAt ?? null,
    entryPrice: num(p.avgEntryPrice),
    exitPrice: num(p.avgExitPrice) ?? null,
    size: num(p.entrySize),
    realizedPnl: num(p.realizedPnl),
    fees: num(p.fees),
    funding: num(p.fundingPayment),
    netPnl,
    ...(bet.stakeUsd !== undefined && netPnl !== undefined ? { returnedUsd: Math.max(0, Math.round((bet.stakeUsd + netPnl) * 1e6) / 1e6) } : {}),
    complete: p.complete,
  };
}

export async function readSettlementInput(
  phx: Pick<PhoenixClient, "getAllPositions">,
  authority: string,
  bet: BetMatch,
): Promise<SettlementInput> {
  const positions = await phx.getAllPositions(authority, { marketSymbol: bet.symbol, traderPdaIndex: 0 });
  return settlementInput(positions, bet);
}
