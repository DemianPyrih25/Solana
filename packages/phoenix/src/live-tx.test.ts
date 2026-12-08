/**
 * Opt-in LIVE test of the bet composer (partial evidence for PLAN §8.1 T1). Skipped unless
 * PHOENIX_LIVE=1. Uses PUBLIC keys only and never signs or sends:
 *
 *   1. find a public, already-onboarded mainnet trader from /v1/trades/{symbol}/fills
 *      (fill tx → RPC getTransaction → fee payer), or use PHOENIX_LIVE_TRADER;
 *   2. quote BTC (PHOENIX_LIVE_SYMBOL) ±5% $10 with @before/core;
 *   3. POST /v1/ix/place-isolated-market-order-enhanced (path A) for that trader,
 *      compose the v0 tx, check the allow-list, and simulateTransaction (sigVerify false);
 *   4. repeat with a forced inline deposit (as if the Phoenix balance were 0).
 *
 * Simulation may fail (the trader's balances are not ours): the response is recorded, not asserted.
 * With FLIGHT_BUILDER_AUTHORITY unset, the order is built WITHOUT Flight routing (no builder).
 *
 *   PHOENIX_LIVE=1 pnpm --filter @before/phoenix exec vitest run src/live-tx.test.ts
 *   PHOENIX_LIVE=1 PHOENIX_RECORD=1 …   also writes test/fixtures/live-*.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { quote, REFERENCE_MARKETS, type Quote } from "@before/core";
import { describe, expect, it } from "vitest";
import { buildBetTransactions, finalizeParts, resolveTxEnv, type BetTxDeps } from "./bet-tx";
import { traderFunding } from "./chain-state";
import { createPhoenixClient } from "./client";
import { betMemo, composeTransaction, lookupTableCandidates, toKitInstruction, type AddressesByLookupTableAddress } from "./compose";
import { describeBetIntent, inspectWireTransaction } from "./describe";
import { buildBracketOpenRequest } from "./orders";
import { toMarketParams } from "./market-params";
import { createSolanaRpc } from "./rpc";
import { createTxDeps } from "./tx-deps";
import { readTxConfig } from "./tx-config";

const LIVE = process.env.PHOENIX_LIVE === "1";
const RECORD = process.env.PHOENIX_RECORD === "1";
/** BTC by default: the public bot traders we can find hold cross SOL/ETH positions, and Phoenix refuses an
 * isolated order next to a cross position in the same asset unless allowCrossAndIsolatedForAsset (finding). */
const SYMBOL = (process.env.PHOENIX_LIVE_SYMBOL ?? "BTC") as "SOL" | "ETH" | "BTC";

function record(name: string, value: unknown) {
  const json = JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v), 2);
  console.log(`\n── ${name}\n${json.length > 4000 ? `${json.slice(0, 4000)}…` : json}`);
  if (RECORD) {
    mkdirSync(new URL("../test/fixtures/", import.meta.url), { recursive: true });
    writeFileSync(new URL(`../test/fixtures/live-${name}.json`, import.meta.url), json + "\n");
  }
}

describe.skipIf(!LIVE)("bet composer against mainnet (live, unsigned, simulate only)", () => {
  it("builds + simulates a path-A bet for a public onboarded trader", async () => {
    const config = readTxConfig();
    const deps: BetTxDeps = createTxDeps({ config });
    const rpc = deps.rpc ?? createSolanaRpc({ url: config.rpcUrl });
    const phx = createPhoenixClient({ timeoutMs: 15_000 });

    // 1. A public trader.
    let trader = process.env.PHOENIX_LIVE_TRADER;
    if (!trader) {
      const fills = await fetch(`${deps.ix.baseUrl}/v1/trades/${SYMBOL}/fills?limit=20`).then((r) => r.json() as Promise<{ data: { transactionSignature: string }[] }>);
      const sigs = [...new Set(fills.data.map((f) => f.transactionSignature))].slice(0, 3);
      for (const sig of sigs) {
        const tx = await rpc.call<{ transaction: { message: { accountKeys: string[] } } } | null>("getTransaction", [
          sig,
          { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
        ]);
        const payer = tx?.transaction.message.accountKeys[0];
        if (payer) {
          trader = payer;
          break;
        }
      }
    }
    expect(trader, "no public trader found").toBeTruthy();
    const state = await phx.getTraderState(trader!, { traderPdaIndex: 0 });
    const funding = traderFunding(state);
    record("trader", {
      trader,
      state: funding.state,
      crossCollateralNative: funding.crossCollateralNative,
      crossFreeNative: funding.crossFreeNative,
      isolatedCount: funding.isolatedPositions.length,
      hasSolPosition: funding.openSymbols.includes(SYMBOL),
      subaccounts: state.snapshot.subaccounts.length,
    });

    // 2. Quote.
    const params = toMarketParams(await phx.getMarket(SYMBOL));
    const mark = await phx.getMarkPrice(SYMBOL);
    const market = { ...REFERENCE_MARKETS[SYMBOL], lot: params.lotSize, tick: params.tickUsd, maintenance: params.maintenanceFraction, maxLeverage: params.maxLeverage, takerFee: params.takerFee };
    const q = quote({
      direction: "up",
      upper: mark * 1.05,
      lower: mark * 0.95,
      stake: 10,
      market,
      state: { mark, sigma: 0.046, fundingPerDay: 0.0003, funding7dMaxPerDay: 0.00083 },
    });
    expect(q.kind).toBe("quote");
    const qq = q as Quote;
    record("quote", { mark, upper: qq.upper, lower: qq.lower, lots: qq.sizing.lots, size: qq.sizing.size, orders: qq.orders, rWin: qq.outcomes });

    const betId = `livetest${Date.now().toString(36)}`;
    const results: Record<string, unknown> = {};
    for (const variant of ["state-funding", "forced-deposit"] as const) {
      const f = variant === "forced-deposit" ? { crossFreeNative: 0n, idleChildSubaccounts: [] } : funding;
      try {
        if (config.flightBuilderAuthority) {
          const built = await buildBetTransactions(
            { betId, authority: trader!, quote: qq, tick: market.tick, maintenance: market.maintenance, funding: f, path: "A" },
            deps,
          );
          results[variant] = {
            path: built.path,
            estimate: built.estimatedLiquidationPriceUsd,
            liquidationCheck: built.liquidationCheck,
            deposit: built.depositNative,
            warnings: built.warnings,
            txs: built.transactions.map((t) => ({ role: t.role, bytes: t.bytes, cu: t.simulation?.unitsConsumed, ok: t.simulation?.ok, err: t.simulation?.err, cuLimit: t.computeUnitLimit, programs: t.programs, logs: t.simulation?.logs.slice(-15), summary: t.description.summary })),
          };
        } else {
          // No builder registered yet: same request without Flight fields, same composer.
          const body = buildBracketOpenRequest({
            authority: trader!,
            symbol: SYMBOL,
            direction: "up_first",
            numBaseLots: qq.orders.numBaseLots,
            maxPriceInTicks: qq.orders.entryLimitTicks,
            transferAmount: 10_000_000,
            upper: { triggerPriceInTicks: qq.orders.greaterTrigger.triggerTicks, executionPriceInTicks: qq.orders.greaterTrigger.executionTicks },
            lower: { triggerPriceInTicks: qq.orders.lessTrigger.triggerTicks, executionPriceInTicks: qq.orders.lessTrigger.executionTicks },
            flightBuilderAuthority: "11111111111111111111111111111111",
          });
          delete (body as { flightBuilderAuthority?: string | null }).flightBuilderAuthority;
          const res = await deps.ix.placeIsolatedMarketOrderEnhanced(body);
          if (RECORD && variant === "state-funding") record("enhanced-response", res);
          const deposit = variant === "forced-deposit" ? await deps.rise.deposit({ authority: trader!, amountNative: 10_000_000n }) : [];
          if (variant === "forced-deposit") {
            // Size only: measure with and without a hypothetical ALT holding every non-signer account.
            const ixs = [...deposit, ...res.instructions.map(toKitInstruction)];
            const bh = await rpc.getLatestBlockhash();
            const base = { feePayer: trader!, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight, instructions: ixs, computeUnitLimit: 1_000_000, computeUnitPriceMicroLamports: 50_000n, memo: betMemo(betId) };
            const plain = composeTransaction(base);
            const alt = composeTransaction({ ...base, lookupTables: { ["AddressLookupTab1e1111111111111111111111111"]: lookupTableCandidates(ixs) } as AddressesByLookupTableAddress });
            results[variant] = { depositInstructions: deposit.length, depositPrograms: [...new Set(deposit.map((i) => i.programAddress))], bytesNoAlt: plain.bytes, bytesWithHypotheticalAlt: alt.bytes, altEntries: lookupTableCandidates(ixs).length, programs: plain.programs };
            continue;
          }
          const env = await resolveTxEnv(deps);
          const memo = betMemo(betId);
          const [tx] = await finalizeParts(
            [
              {
                role: "bet",
                instructions: [...deposit, ...res.instructions.map(toKitInstruction)],
                memo,
                dependsOnPrevious: false,
                description: describeBetIntent({ symbol: SYMBOL, direction: "up", size: qq.sizing.size, tick: market.tick, entryLimitTicks: qq.orders.entryLimitTicks, takeProfit: qq.orders.takeProfit, stopLoss: qq.orders.stopLoss, stakeNative: 10_000_000n, depositNative: 0n }),
              },
            ],
            { authority: trader! },
            deps,
            env,
          );
          if (RECORD && variant === "state-funding") record("bet-tx-base64", { base64: tx!.base64, blockhash: env.blockhash.blockhash });
          results[variant] = {
            flight: false,
            restInstructions: res.instructions.length,
            restPrograms: [...new Set(res.instructions.map((i) => i.programId))],
            depositInstructions: deposit.length,
            estimate: res.estimatedLiquidationPriceUsd,
            ours: { liqAtEntry: qq.sizing.liqAtEntry, liqAfterFunding: qq.sizing.liqAfterFunding, bound: qq.sizing.liqBound },
            bytes: tx!.bytes,
            usesAlt: tx!.usesLookupTable,
            cuLimit: tx!.computeUnitLimit,
            cu: tx!.simulation?.unitsConsumed,
            simOk: tx!.simulation?.ok,
            simErr: tx!.simulation?.err,
            explanation: tx!.simulation?.explanation,
            logs: tx!.simulation?.logs.slice(-15),
            wire: inspectWireTransaction(tx!.base64),
            summary: tx!.description.summary,
          };
        }
      } catch (e) {
        results[variant] = { error: (e as Error).message, details: (e as { details?: unknown; body?: unknown }).details ?? (e as { body?: unknown }).body };
      }
    }
    record("bet-results", results);
    expect(Object.keys(results)).toHaveLength(2);
  }, 120_000);
});
