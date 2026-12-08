/**
 * Cash-out / collect transaction (PLAN §7.3 "Cash-out transaction", §4.7, §5.2 F8): one atomic,
 * unsigned v0 tx for the user's wallet:
 *
 *   [CU limit, CU price, cancel-conditional-order × remaining triggers,
 *    reduce-only all-or-none isolated market close (server appends the child→parent sweep),
 *    Memo("before:v1:<betId>:close")]
 *
 * If the close cannot fill at the limit, the whole tx reverts, cancels included. The limit comes
 * from an l2Book walk for the full size ± 0.5% (§7.3 step 3). Which isolated subaccount the REST
 * reduce-only route targets is UNVERIFIED (T6); `closePath: "rise"` uses the Rise flow with an
 * explicit `subaccountIndex` instead.
 */
import { ceilTicks, floorTicks } from "@before/core";
import type { Instruction } from "@solana/kit";
import {
  BetBuildError,
  finalizeParts,
  resolveTxEnv,
  type BetTxDeps,
  type BuiltTransaction,
} from "./bet-tx";
import type { IsolatedPosition } from "./chain-state";
import { betMemo, toKitInstruction } from "./compose";
import { describeCashOutIntent } from "./describe";
import { buildCancelConditionalOrderRequest, buildReduceOnlyCloseRequest } from "./orders";
import type { LatestBlockhash } from "./rpc";
import { requireBuilderAuthority } from "./tx-config";
import type { OrderbookView } from "./types";

/** §7.3 step 3: ±0.5% beyond the book-walk VWAP worst level. */
export const CLOSE_LIMIT_BAND = 0.005;

export interface BookWalk {
  /** Volume-weighted average fill price for the full size (USD). */
  vwap: number;
  /** Worst price level touched. */
  worst: number;
  /** False when the visible book is thinner than the size. */
  filled: boolean;
}

/** Walk bids (closing a long sells) or asks (closing a short buys) for `size` base units. */
export function walkBook(book: Pick<OrderbookView, "bids" | "asks">, positionSide: "long" | "short", size: number): BookWalk {
  const levels = positionSide === "long" ? book.bids : book.asks;
  let left = size;
  let cost = 0;
  let worst = levels[0]?.[0] ?? NaN;
  for (const [price, qty] of levels) {
    if (left <= 1e-12) break;
    const take = Math.min(left, qty);
    cost += take * price;
    left -= take;
    worst = price;
  }
  const filledSize = size - Math.max(0, left);
  return { vwap: filledSize > 0 ? cost / filledSize : NaN, worst, filled: left <= 1e-12 };
}

/** `maxPriceInTicks` for the close: worst walked level ∓ band; floor for sells, ceil for buys. */
export function closeLimitTicks(positionSide: "long" | "short", worstPrice: number, tick: number, band = CLOSE_LIMIT_BAND): number {
  return positionSide === "long" ? floorTicks(worstPrice * (1 - band), tick) : ceilTicks(worstPrice * (1 + band), tick);
}

export interface CashOutTxInput {
  betId: string;
  authority: string;
  /** From {@link findBetPosition}. */
  position: IsolatedPosition;
  tick: number;
  /** Base units per lot (SOL 0.01). */
  lot: number;
  /** Book for the limit (§7.3). Alternatively pass `limitTicks`. */
  book?: Pick<OrderbookView, "bids" | "asks">;
  limitTicks?: number;
  /** "rest" (default): REST reduce-only route. "rise": Rise flow with explicit subaccountIndex (T6 fallback). */
  closePath?: "rest" | "rise";
  simulate?: boolean;
  blockhash?: LatestBlockhash;
  signal?: AbortSignal;
}

export interface BuiltCashOut {
  betId: string;
  transaction: BuiltTransaction;
  limitTicks: number;
  walk?: BookWalk;
  cancelled: { index: number; executionDirection: string }[];
  warnings: string[];
}

export async function buildCashOutTransaction(input: CashOutTxInput, deps: BetTxDeps): Promise<BuiltCashOut> {
  const builder = requireBuilderAuthority(deps.config);
  const { position: pos } = input;
  if (pos.subaccountIndex <= 0 || pos.lots <= 0) {
    throw new BetBuildError("NO_LOTS", "No open isolated position to cash out.", pos);
  }
  const warnings: string[] = [];
  let walk: BookWalk | undefined;
  let limitTicks = input.limitTicks;
  if (limitTicks === undefined) {
    if (!input.book) throw new Error("Pass the order book (or limitTicks) to price the close.");
    walk = walkBook(input.book, pos.side, pos.lots * input.lot);
    if (!walk.filled) warnings.push("The visible book is thinner than the position; the limit uses the last visible level.");
    if (!Number.isFinite(walk.worst)) throw new BetBuildError("REST_REFUSED", "Empty order book: cannot price a cash-out right now.");
    limitTicks = closeLimitTicks(pos.side, walk.worst, input.tick);
  }

  const env = await resolveTxEnv(deps, input.blockhash);
  warnings.push(...env.warnings);

  const ixs: Instruction[] = [];
  const cancelled: BuiltCashOut["cancelled"] = [];
  try {
    for (const t of pos.triggers) {
      const body = buildCancelConditionalOrderRequest({
        authority: input.authority,
        symbol: pos.symbol,
        conditionalOrderIndex: t.index,
        executionDirection: t.executionDirection,
        traderSubaccountIndex: pos.subaccountIndex,
      });
      ixs.push(...(await deps.ix.cancelConditionalOrder(body, input.signal)).map(toKitInstruction));
      cancelled.push({ index: t.index, executionDirection: t.executionDirection });
    }
    if (input.closePath === "rise") {
      const flow = await deps.rise.pathBOpen({
        authority: input.authority,
        symbol: pos.symbol,
        side: pos.side === "long" ? "sell" : "buy",
        numBaseLots: pos.lots,
        priceInTicksLimit: limitTicks,
        transferAmountNative: 0n,
        builderAuthority: builder,
        subaccountIndex: pos.subaccountIndex,
        isReduceOnly: true,
      });
      ixs.push(...flow.instructions);
    } else {
      const body = buildReduceOnlyCloseRequest({
        authority: input.authority,
        symbol: pos.symbol,
        positionSide: pos.side,
        numBaseLots: pos.lots,
        maxPriceInTicks: limitTicks,
        flightBuilderAuthority: builder,
      });
      let collector: string | undefined;
      try {
        collector = await deps.rise.feeCollector(builder);
      } catch {
        collector = undefined;
      }
      const res = await deps.ix.placeIsolatedMarketOrder(collector ? { ...body, flightFeeCollectorTrader: collector } : body, input.signal);
      ixs.push(...res.map(toKitInstruction));
    }
  } catch (e) {
    if (e instanceof BetBuildError) throw e;
    throw new BetBuildError("REST_REFUSED", `Phoenix refused to build the cash-out: ${(e as Error).message}`, e);
  }

  const memo = betMemo(input.betId, "close");
  const description = describeCashOutIntent({
    symbol: pos.symbol,
    positionSide: pos.side,
    size: pos.lots * input.lot,
    tick: input.tick,
    limitTicks,
    cancelledTriggers: cancelled.length,
    subaccountIndex: pos.subaccountIndex,
    memo,
  });
  const [transaction] = await finalizeParts(
    [{ role: "bet", instructions: ixs, memo, description, dependsOnPrevious: false }],
    { authority: input.authority, ...(input.simulate === undefined ? {} : { simulate: input.simulate }) },
    deps,
    env,
  );
  if (!transaction!.withinBudget) warnings.push(`Cash-out tx is ${transaction!.bytes} bytes (budget 1100).`);
  return { betId: input.betId, transaction: transaction!, limitTicks, ...(walk ? { walk } : {}), cancelled, warnings };
}
