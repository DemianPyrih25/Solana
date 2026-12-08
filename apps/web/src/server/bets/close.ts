/**
 * POST /api/bets/:id/close {wallet} → unsigned cash-out tx (PLAN §7.3 cash-out transaction, §4.7, §5.2 F8).
 *
 * One atomic tx: [CU limit, CU price, cancel each remaining trigger, reduce-only all-or-none IOC
 * close at the book-walk price ± 0.5 %, Memo before:v1:<betId>:close]. The server-built isolated
 * route appends the child → parent collateral sweep, so there is no separate sweep. TRIGGER_STUCK
 * bets get the same tx labelled "collect". Value shown: V (§4.7) next to the hold value.
 */
import { ceilTicks, floorTicks } from "@before/core";
import { buildCancelConditionalOrderRequest, buildReduceOnlyCloseRequest, OrderRequestError } from "@before/phoenix";
import type { Instruction } from "@solana/kit";
import { z } from "zod";
import type { BetCloseResponse } from "@/lib/api-types";
import { track } from "../analytics";
import { requireAttested, walletSchema } from "../attest";
import { PhoenixBuildError } from "../chain/phoenix-trading";
import { prepareUserTx } from "../chain/prepare";
import { closeMemo } from "../chain/rpc";
import { fromBuilderInstruction, TxBuildError } from "../chain/tx";
import type { ServerDeps } from "../deps";
import { ApiError } from "../http";
import { money } from "./copy";
import { isLive, isTerminal } from "./model";
import { reconcileWallet, WalletContext } from "./reconcile";
import { livePositionFacts } from "./settlement";
import { liveValuation } from "./views";

export const closeSchema = z.object({ wallet: walletSchema }).strict();

/** Close price limit beyond the book walk (§7.3 step 3). */
export const CLOSE_BAND = 0.005;

export async function buildClose(d: ServerDeps, betId: string, wallet: string): Promise<BetCloseResponse> {
  const builder = d.env.flightBuilderAuthority;
  if (!builder) throw new ApiError(503, "NOT_CONFIGURED", "Cash-out is not switched on yet: FLIGHT_BUILDER_AUTHORITY is not set.");
  let bet = await d.store.getBet(betId);
  if (!bet) throw new ApiError(404, "NOT_FOUND", "Bet not found.");
  if (bet.wallet !== wallet) throw new ApiError(403, "CONFLICT", "This bet belongs to another wallet.");
  await requireAttested(d, wallet);

  const ctx = new WalletContext(d, wallet);
  await reconcileWallet(d, wallet, ctx).catch(() => null);
  bet = (await d.store.getBet(betId)) ?? bet;
  if (isTerminal(bet.status)) throw new ApiError(409, "INVALID_STATE", "This bet is already settled.");
  if (!isLive(bet.status)) throw new ApiError(409, "INVALID_STATE", "This bet is still being placed. Try again in a moment.");
  if (bet.status === "MARKET_HALTED") throw new ApiError(409, "INVALID_STATE", "The market is paused by the exchange. Cash-out opens again when it resumes.");
  if (bet.closeSig) throw new ApiError(409, "CONFLICT", "A cash-out for this bet is already on its way.");
  if (bet.subaccountIndex === null) throw new ApiError(409, "INVALID_STATE", "Still confirming your bet with Phoenix. Try again in a moment.");

  const facts = livePositionFacts(await ctx.traderState(), bet.subaccountIndex, bet.symbol);
  if (!facts || facts.baseLots === 0) throw new ApiError(409, "INVALID_STATE", "Phoenix does not show this position right now. Try again in a moment.");
  const quote = bet.quoteId ? await d.store.getQuote(bet.quoteId) : null;
  const value = await liveValuation(ctx, bet, quote);
  // Never show "Cash out now: $0.00" because the collateral could not be read.
  if (!value || value.cashOutValue === null) throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "Live prices are unavailable right now.");

  const snap = await ctx.snapshot(bet.symbol);
  const tick = snap.params.tickUsd;
  const lots = Math.abs(facts.baseLots);
  const positionSide = facts.baseLots > 0 ? "long" : "short";
  const maxPriceInTicks =
    positionSide === "long" ? Math.max(1, floorTicks(value.exitWorst * (1 - CLOSE_BAND), tick)) : ceilTicks(value.exitWorst * (1 + CLOSE_BAND), tick);

  const ixs: Instruction[] = [];
  try {
    for (const t of facts.triggers) {
      const body = buildCancelConditionalOrderRequest({
        authority: wallet,
        symbol: bet.symbol,
        conditionalOrderIndex: t.index,
        executionDirection: t.direction,
        traderSubaccountIndex: bet.subaccountIndex,
      });
      ixs.push(...(await d.trading.cancelConditionalOrder(body)).map(fromBuilderInstruction));
    }
    const close = buildReduceOnlyCloseRequest({ authority: wallet, symbol: bet.symbol, positionSide, numBaseLots: lots, maxPriceInTicks, flightBuilderAuthority: builder });
    ixs.push(...(await d.trading.placeIsolatedMarketOrder(close)).map(fromBuilderInstruction));
  } catch (err) {
    if (err instanceof OrderRequestError) throw new ApiError(422, "TX_REJECTED", `Can't build the cash-out: ${err.message}`);
    if (err instanceof TxBuildError) throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `Phoenix returned an unusable instruction: ${err.message}`);
    if (err instanceof PhoenixBuildError && err.refused) throw new ApiError(422, "TX_REJECTED", `Phoenix refused the cash-out: ${err.message}`);
    if (err instanceof PhoenixBuildError) throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "Phoenix is unavailable right now. Try again shortly.");
    throw err;
  }

  const memo = closeMemo(bet.id);
  const prepared = await prepareUserTx(d, { wallet, instructions: ixs, memo });
  const mode = bet.status === "TRIGGER_STUCK" ? "collect" : "cashout";
  const cashOutValue = value.cashOutValue ?? 0;
  await d.store.appendEvent({
    betId: bet.id,
    type: "close_built",
    payload: { lastValidBlockHeight: prepared.composed.lastValidBlockHeight, mode, cashOutValue, lots, maxPriceInTicks, triggers: facts.triggers.length },
  });
  await track(d, "cashout", { wallet, props: { symbol: bet.symbol, mode, value: cashOutValue } });

  const lines = [
    mode === "collect" ? `Target reached: collect ${money(cashOutValue)}` : `Cash out now: get ${money(cashOutValue)}`,
    ...(value.holdValue !== null ? [`Expected if you hold: ${money(value.holdValue)}`] : []),
    `Live chance ${(value.liveChance * 100).toFixed(1)}% (from price distance)`,
    `Network fee ≈ ${(prepared.feeLamports / 1e9).toFixed(6)} SOL from your wallet`,
    "Money goes to your Before balance. If the price moves before you sign, you may get a little less.",
  ];
  return {
    betId: bet.id,
    tx: prepared.composed.base64,
    txBase64: prepared.composed.base64,
    mode,
    cashOutValue,
    holdValue: value.holdValue,
    liveChance: value.liveChance,
    mark: value.mark,
    lines,
    submit: { path: `/api/bets/${bet.id}/submit`, modes: ["signature", "signedTx"] },
    txInfo: {
      bytes: prepared.composed.bytes,
      programs: prepared.programLabels,
      memo,
      lastValidBlockHeight: prepared.composed.lastValidBlockHeight,
      simulatedUnits: prepared.simulation.unitsConsumed,
    },
  };
}
