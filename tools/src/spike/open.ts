/**
 * Open one spike bet (T1 path A/B/C, T2, T4 no-fill, T8 concurrency). PLAN §7.3 bet transaction:
 * [CU limit, CU price, (deposit), REST isolated open + bracket (all Flight-wrapped), Memo].
 */
import {
  buildPlaceMarketOrderFlow,
  MarginType,
  Side,
  type Authority,
  type PhoenixClient as RiseClient,
} from "@ellipsis-labs/rise";
import type { Instruction } from "@solana/kit";
import { errorMessage, toJson } from "../lib/json";
import { composeSimulateAndMaybeSend, type SentTx } from "../lib/live";
import { createFlowClient } from "../lib/rise";
import { saveRun } from "../lib/runlog";
import { DEFAULT_CU_LIMIT } from "../lib/tx";
import {
  describeBet,
  noFillBody,
  openBody,
  oursAt,
  planSpikeBet,
  positionBracketRequest,
  toRisePlaceRequest,
  type SpikeBet,
} from "./order";
import type { OpenPath, SpikeOptions } from "./options";
import type { TestId } from "./plan";
import { dryRunBanner, heading, printRecord, printRequest } from "./print";
import { printStatus } from "./read";
import { dryRunIdentity, dryRunReader, loadMarket, openLiveSession, type LiveSession } from "./session";

export interface OpenVariant {
  readonly test: TestId;
  readonly path: OpenPath;
  readonly noFill: boolean;
}

type FlowParams = Parameters<typeof buildPlaceMarketOrderFlow>[0];

function memoFor(test: TestId): string {
  return `before:v1:spike-${test.toLowerCase()}-${Date.now().toString(36)}`;
}

function printLiqCheck(bet: SpikeBet, maintenance: number, estimate: number | null): void {
  const atMark = oursAt(bet, bet.mark, maintenance);
  const atWorst = bet.sizing.liqAtEntry;
  console.log(`   ours: liq @P0 $${atMark.toFixed(4)}, @P_in $${atWorst.toFixed(4)} (bound $${bet.sizing.liqBound.toFixed(4)})`);
  if (estimate === null) {
    console.log("   Phoenix estimatedLiquidationPriceUsd: null");
    return;
  }
  const shifted = estimate + (atWorst - atMark);
  const ok = bet.direction === "up" ? shifted <= bet.sizing.liqBound : shifted >= bet.sizing.liqBound;
  console.log(`   Phoenix estimate $${estimate.toFixed(4)} → shifted to worst fill $${shifted.toFixed(4)}: ${ok ? "within bound" : "OUTSIDE BOUND (§4.4 check 2 fails)"}`);
}

function flowParams(bet: SpikeBet, authority: string, subaccountIndex: number | undefined): FlowParams {
  const params: FlowParams = {
    authority: authority as Authority,
    symbol: bet.symbol as FlowParams["symbol"],
    side: bet.levels.side === "buy" ? Side.Bid : Side.Ask,
    numBaseLots: BigInt(bet.levels.numBaseLots) as FlowParams["numBaseLots"],
    marginType: MarginType.Isolated,
    transferAmount: bet.transferAmount,
    priceInTicksLimit: BigInt(bet.levels.entryLimitTicks) as NonNullable<FlowParams["priceInTicksLimit"]>,
    minBaseLotsToFill: BigInt(bet.levels.numBaseLots) as NonNullable<FlowParams["minBaseLotsToFill"]>,
    pdaIndex: 0,
  };
  return subaccountIndex === undefined ? params : { ...params, subaccountIndex };
}

// ───────────────────────────── dry run ─────────────────────────────

export async function dryRunOpen(opts: SpikeOptions, variant: OpenVariant): Promise<void> {
  dryRunBanner();
  const snap = await loadMarket(dryRunReader(opts), opts.symbol, opts.mark);
  const bet = planSpikeBet({
    market: snap.market,
    direction: opts.direction,
    mark: snap.mark,
    ...(opts.stake === undefined ? {} : { stakeUsd: opts.stake }),
    ...(opts.range === undefined ? {} : { rangePct: opts.range }),
    ...(opts.sigma === undefined ? {} : { sigma: opts.sigma }),
  });
  heading(`${variant.test}: open (path ${variant.path.toUpperCase()}${variant.noFill ? ", forced no-fill" : ""}) — market data: ${snap.source}`);
  console.log(describeBet(bet));
  const id = dryRunIdentity(opts);
  let body = openBody(bet, id);
  if (variant.noFill) body = noFillBody(bet, body, snap.market.tick);
  const restBody = toRisePlaceRequest(body, opts.sideStyle);
  const depositCall = `Rise client.ixs.buildDepositIxs({ authority, amount: ${bet.transferAmount}n, traderPdaIndex: 0, traderSubaccountIndex: 0 })  [ATA create, Ember wrap, DepositFunds]`;

  console.log("\nWould request:");
  printRequest("GET", `/v1/trader/state/${id.authority}?traderPdaIndex=0`);
  console.log(`  (deposit = ${opts.deposit}; auto adds the deposit when cross collateral < $${bet.stakeUsd})`);
  if (variant.path === "a") {
    console.log(`  ${depositCall}`);
    printRequest("POST", "/v1/ix/place-isolated-market-order-enhanced", restBody);
    console.log(`\nWould compose ONE v0 tx (fee payer = test wallet): [SetComputeUnitLimit ${DEFAULT_CU_LIMIT}, SetComputeUnitPrice (Helius Medium), deposit…, REST instructions…, Memo "${memoFor(variant.test)}"]`);
  } else if (variant.path === "c") {
    console.log(`  tx 1: [CU limit, CU price, ${depositCall}]`);
    console.log("  tx 2 (after tx 1 confirms):");
    printRequest("POST", "/v1/ix/place-isolated-market-order-enhanced", restBody);
  } else {
    console.log(`  ${depositCall}`);
    console.log(`  Rise buildPlaceMarketOrderFlow(${toJson(flowParams(bet, id.authority, opts.subaccount), 0)}, flightClient)`);
    printRequest("POST", "/v1/ix/place-position-conditional-order", positionBracketRequest(body, opts.subaccount ?? 1, opts.sideStyle));
    console.log("  (if the bracket route refuses a position that does not exist yet, the open is sent first and the bracket second)");
  }
  console.log("\nThen: print size/programs/base64 → simulate (sigVerify false) → type YES → sign → send → confirm → Solscan link.");
  printRecord(variant.test);
}

// ───────────────────────────── live ─────────────────────────────

async function crossCollateral(s: LiveSession): Promise<number | undefined> {
  try {
    const state = await s.phx.getTraderState(s.authority, { traderPdaIndex: 0 });
    const sub0 = state.snapshot.subaccounts.find((x) => x.subaccountIndex === 0);
    if (sub0 === undefined) {
      console.log("Trader state has no subaccount 0: the wallet is not onboarded. Run `spike onboard --live` first.");
      return undefined;
    }
    // `collateral` is NATIVE USDC (1e-6 $) as an integer string (LIVE 2026-12-07), not dollars.
    const collateral = Number(sub0.collateral) / 1e6;
    console.log(`Cross (subaccount 0) collateral: $${collateral.toFixed(6)}`);
    return Number.isFinite(collateral) ? collateral : undefined;
  } catch (e) {
    console.log(`Could not read trader state: ${errorMessage(e)}`);
    return undefined;
  }
}

async function depositInstructions(rise: RiseClient, authority: string, amount: bigint): Promise<Instruction[]> {
  const result = await rise.ixs.buildDepositIxs({
    authority: authority as Authority,
    amount,
    feePayer: authority as Authority,
    traderPdaIndex: 0,
    traderSubaccountIndex: 0,
  });
  return [...result.instructions];
}

export async function liveOpen(opts: SpikeOptions, variant: OpenVariant): Promise<SentTx[]> {
  const s = await openLiveSession(opts, `${variant.test} open`);
  const snap = await loadMarket(s.phx, opts.symbol, opts.mark);
  const bet = planSpikeBet({
    market: snap.market,
    direction: opts.direction,
    mark: snap.mark,
    ...(opts.stake === undefined ? {} : { stakeUsd: opts.stake }),
    ...(opts.range === undefined ? {} : { rangePct: opts.range }),
    ...(opts.sigma === undefined ? {} : { sigma: opts.sigma }),
  });
  heading(`${variant.test}: open (path ${variant.path.toUpperCase()}${variant.noFill ? ", forced no-fill" : ""})`);
  console.log(describeBet(bet));
  let body = openBody(bet, { authority: s.authority, builderAuthority: s.builderAuthority });
  if (variant.noFill) body = noFillBody(bet, body, snap.market.tick);
  const restBody = toRisePlaceRequest(body, opts.sideStyle);

  const collateral = await crossCollateral(s);
  const needDeposit = opts.deposit === "always" || (opts.deposit === "auto" && (collateral ?? 0) < bet.stakeUsd);
  const deposit = needDeposit ? await depositInstructions(s.rise, s.authority, bet.transferAmount) : [];
  console.log(needDeposit ? `Including deposit of ${bet.transferAmount} native USDC (${deposit.length} ixs).` : "No deposit needed.");

  const memo = memoFor(variant.test);
  const maintenance = snap.market.maintenance;
  const sent: SentTx[] = [];
  const record: Record<string, unknown> = { test: variant.test, path: variant.path, bet, restBody, collateralBefore: collateral, deposit: needDeposit };

  const restOpen = async (): Promise<Instruction[] | undefined> => {
    printRequest("POST", "/v1/ix/place-isolated-market-order-enhanced", restBody);
    try {
      const res = await s.rise.api.orders().placeIsolatedMarketOrderEnhanced(restBody);
      console.log(`REST builder ACCEPTED: ${res.instructions.length} instructions.`);
      printLiqCheck(bet, maintenance, res.estimatedLiquidationPriceUsd);
      record.estimatedLiquidationPriceUsd = res.estimatedLiquidationPriceUsd;
      return [...res.instructions];
    } catch (e) {
      console.log(`REST builder REFUSED: ${errorMessage(e)}`);
      record.restError = errorMessage(e);
      return undefined;
    }
  };

  if (variant.path === "a") {
    const open = await restOpen();
    if (open !== undefined) {
      sent.push(await composeSimulateAndMaybeSend(s.ctx, `${variant.test} path A: deposit + open + bracket`, [...deposit, ...open], {
        memo,
        sendIfSimulationFails: variant.noFill,
      }));
    }
  } else if (variant.path === "c") {
    if (deposit.length > 0) {
      const tx1 = await composeSimulateAndMaybeSend(s.ctx, `${variant.test} path C tx 1: deposit`, deposit, { memo: `${memo}:fund` });
      sent.push(tx1);
      if (tx1.outcome !== "confirmed") return finish(sent, record);
    }
    const open = await restOpen();
    if (open !== undefined) {
      sent.push(await composeSimulateAndMaybeSend(s.ctx, `${variant.test} path C tx 2: open + bracket`, open, { memo }));
    }
  } else {
    const flowClient = await createFlowClient(s.rise, s.builderAuthority);
    const flow = await buildPlaceMarketOrderFlow(flowParams(bet, s.authority, opts.subaccount), flowClient);
    console.log(`Rise flow: ${flow.instructions.length} instructions, isolated subaccount ${flow.subaccountIndex}.`);
    record.subaccountIndex = flow.subaccountIndex;
    const bracketBody = positionBracketRequest(body, flow.subaccountIndex, opts.sideStyle);
    printRequest("POST", "/v1/ix/place-position-conditional-order", bracketBody);
    let bracket: Instruction[] | undefined;
    try {
      bracket = [...(await s.rise.api.orders().placePositionConditionalOrder(bracketBody))];
      console.log(`Bracket builder ACCEPTED before the position exists: ${bracket.length} instructions.`);
    } catch (e) {
      console.log(`Bracket builder REFUSED before the position exists: ${errorMessage(e)}`);
      record.bracketPreOpenError = errorMessage(e);
    }
    const opened = await composeSimulateAndMaybeSend(
      s.ctx,
      `${variant.test} path B: deposit + Rise isolated open${bracket ? " + bracket" : ""}`,
      [...deposit, ...flow.instructions, ...(bracket ?? [])],
      { memo },
    );
    sent.push(opened);
    if (bracket === undefined && opened.outcome === "confirmed") {
      console.log("Building the bracket now that the position exists (second signature).");
      const late = [...(await s.rise.api.orders().placePositionConditionalOrder(bracketBody))];
      sent.push(await composeSimulateAndMaybeSend(s.ctx, `${variant.test} path B: bracket`, late, { memo: `${memo}:bracket` }));
    }
  }
  return finish(sent, record);

  async function finish(txs: SentTx[], rec: Record<string, unknown>): Promise<SentTx[]> {
    rec.txs = txs.map((t) => ({ label: t.label, bytes: t.report.bytes, cu: t.simulation.unitsConsumed, signature: t.signature, outcome: t.outcome, simError: t.simulation.err }));
    console.log(`\nRun record: ${await saveRun("open", rec)}`);
    if (txs.some((t) => t.outcome === "confirmed")) await printStatus(s.phx, s.authority, opts.symbol);
    printRecord(variant.test);
    return txs;
  }
}
