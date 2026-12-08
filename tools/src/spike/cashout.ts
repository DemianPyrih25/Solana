/**
 * T6 cash out (PLAN §7.3 cash-out transaction): cancel each remaining trigger of the isolated
 * position + reduce-only all-or-none IOC close, in ONE atomic tx. Bodies from @before/phoenix.
 */
import { ceilTicks, floorTicks } from "@before/core";
import {
  buildCancelConditionalOrderRequest,
  buildReduceOnlyCloseRequest,
  type ConditionalExecutionDirection,
  type TraderStatePosition,
} from "@before/phoenix";
import type { PhoenixClient as RiseClient } from "@ellipsis-labs/rise";
import type { Instruction } from "@solana/kit";
import { errorMessage } from "../lib/json";
import { composeSimulateAndMaybeSend } from "../lib/live";
import { saveRun } from "../lib/runlog";
import { DRY_RUN_AUTHORITY, toRisePlaceRequest } from "./order";
import type { SpikeOptions } from "./options";
import { dryRunBanner, heading, printRecord, printRequest } from "./print";
import { printStatus } from "./read";
import { dryRunIdentity, loadMarket, openLiveSession } from "./session";

/** Rise's cancel request type (not exported by name from the package root). */
type RiseCancel = Parameters<ReturnType<RiseClient["api"]["orders"]>["cancelConditionalOrder"]>[0];

/** Close limit (§7.3 step 3): mark ∓ 0.5% (the app walks the l2 book; the spike uses mark). */
export const CLOSE_BAND = 0.005;

export function closeLimitTicks(positionSide: "long" | "short", mark: number, tick: number): number {
  return positionSide === "long" ? floorTicks(mark * (1 - CLOSE_BAND), tick) : ceilTicks(mark * (1 + CLOSE_BAND), tick);
}

export interface TriggerRef {
  readonly index: number;
  readonly direction: ConditionalExecutionDirection;
}

/**
 * Remaining triggers of a position as (conditionalOrderIndex, executionDirection). The index is
 * taken from the trigger id (mapping UNVERIFIED, T6); direction from trigger vs entry price.
 */
export function triggerRefs(pos: TraderStatePosition): TriggerRef[] {
  const entryTicks = Number(pos.entryPriceTicks);
  const raw = [
    ...(pos.conditionalTakeProfitTriggers ?? []).map((t) => ({ id: t.conditionalTakeProfitId, trig: Number(t.trigger.triggerPriceTicks) })),
    ...(pos.conditionalStopLossTriggers ?? []).map((t) => ({ id: t.conditionalStopLossId, trig: Number(t.trigger.triggerPriceTicks) })),
  ];
  const seen = new Set<string>();
  const out: TriggerRef[] = [];
  for (const r of raw) {
    const index = Number(r.id);
    if (!Number.isSafeInteger(index)) continue;
    const direction: ConditionalExecutionDirection = r.trig > entryTicks ? "greater_than" : "less_than";
    const key = `${index}:${direction}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ index, direction });
    }
  }
  return out;
}

function toRiseCancel(body: ReturnType<typeof buildCancelConditionalOrderRequest>): RiseCancel {
  const req: RiseCancel = {
    authority: body.authority,
    traderPdaIndex: body.traderPdaIndex,
    symbol: body.symbol,
    conditionalOrderIndex: body.conditionalOrderIndex,
    executionDirection: body.executionDirection,
    isIsolated: true,
  };
  if (typeof body.traderSubaccountIndex === "number") req.traderSubaccountIndex = body.traderSubaccountIndex;
  return req;
}

export async function dryRunCashout(opts: SpikeOptions): Promise<void> {
  dryRunBanner();
  const id = dryRunIdentity(opts);
  const authority = opts.authority ?? DRY_RUN_AUTHORITY;
  const snap = await loadMarket(undefined, opts.symbol, opts.mark);
  const sub = opts.subaccount ?? 1;
  heading("T6 cash out (example values; live mode reads them from trader state)");
  printRequest("GET", `/v1/trader/state/${authority}?traderPdaIndex=0`);
  for (const direction of ["greater_than", "less_than"] as const) {
    printRequest("POST", "/v1/ix/cancel-conditional-order", toRiseCancel(buildCancelConditionalOrderRequest({
      authority, symbol: opts.symbol, conditionalOrderIndex: opts.condIndex ?? 0, executionDirection: direction, traderSubaccountIndex: sub,
    })));
  }
  const side = opts.direction === "up" ? "long" : "short";
  printRequest("POST", "/v1/ix/place-isolated-market-order", toRisePlaceRequest(buildReduceOnlyCloseRequest({
    authority, symbol: opts.symbol, positionSide: side, numBaseLots: 100,
    maxPriceInTicks: closeLimitTicks(side, snap.mark, snap.market.tick), flightBuilderAuthority: id.builderAuthority,
  }), opts.sideStyle));
  console.log("\nWould compose ONE tx: [CU limit, CU price, cancel…, reduce-only close (+ server-appended child→parent sweep), Memo before:v1:…:close]");
  printRecord("T6");
}

export async function liveCashout(opts: SpikeOptions): Promise<void> {
  const s = await openLiveSession(opts, "T6 cash out");
  const snap = await loadMarket(s.phx, opts.symbol);
  const subs = await printStatus(s.phx, s.authority, opts.symbol);
  const candidates = subs.filter((x) => x.subaccountIndex > 0 && (x.positions ?? []).some((p) => p.symbol === opts.symbol));
  const sub = opts.subaccount === undefined ? candidates.at(-1) : candidates.find((x) => x.subaccountIndex === opts.subaccount);
  const pos = sub?.positions?.find((p) => p.symbol === opts.symbol);
  if (sub === undefined || pos === undefined) throw new Error(`No isolated ${opts.symbol} position to cash out.`);
  const lots = Math.abs(Number(pos.basePositionLots));
  const side = Number(pos.basePositionLots) > 0 ? "long" : "short";
  const refs = opts.condIndex === undefined
    ? triggerRefs(pos)
    : (["greater_than", "less_than"] as const).map((direction) => ({ index: opts.condIndex as number, direction }));
  console.log(`Cashing out subaccount ${sub.subaccountIndex}: ${side} ${lots} lots; triggers to cancel: ${refs.map((r) => `#${r.index} ${r.direction}`).join(", ") || "none"}`);

  const ixs: Instruction[] = [];
  const record: Record<string, unknown> = { subaccount: sub.subaccountIndex, side, lots, refs };
  try {
    for (const r of refs) {
      const body = toRiseCancel(buildCancelConditionalOrderRequest({
        authority: s.authority, symbol: opts.symbol, conditionalOrderIndex: r.index, executionDirection: r.direction, traderSubaccountIndex: sub.subaccountIndex,
      }));
      printRequest("POST", "/v1/ix/cancel-conditional-order", body);
      ixs.push(...(await s.rise.api.orders().cancelConditionalOrder(body)));
    }
    const close = toRisePlaceRequest(buildReduceOnlyCloseRequest({
      authority: s.authority, symbol: opts.symbol, positionSide: side, numBaseLots: lots,
      maxPriceInTicks: closeLimitTicks(side, snap.mark, snap.market.tick), flightBuilderAuthority: s.builderAuthority,
    }), opts.sideStyle);
    printRequest("POST", "/v1/ix/place-isolated-market-order", close);
    ixs.push(...(await s.rise.api.orders().placeIsolatedMarketOrder(close)));
  } catch (e) {
    console.log(`Builder REFUSED: ${errorMessage(e)}`);
    record.error = errorMessage(e);
    console.log(`Run record: ${await saveRun("cashout", record)}`);
    return;
  }
  const sent = await composeSimulateAndMaybeSend(s.ctx, "T6 cash out: cancel triggers + reduce-only close", ixs, {
    memo: `before:v1:spike-t6-${Date.now().toString(36)}:close`,
  });
  record.tx = { bytes: sent.report.bytes, cu: sent.simulation.unitsConsumed, signature: sent.signature, outcome: sent.outcome };
  if (sent.outcome === "confirmed") await printStatus(s.phx, s.authority, opts.symbol);
  console.log(`Run record: ${await saveRun("cashout", record)}`);
  printRecord("T6");
}
