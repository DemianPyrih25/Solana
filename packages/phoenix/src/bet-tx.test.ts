import { AccountRole, address } from "@solana/kit";
import { describe, expect, it } from "vitest";
import {
  BLOCKHASH,
  BUILDER,
  btcQuote,
  enhanced,
  fakeAddress,
  fakeDeposit,
  fakeDeps,
  fakeIx,
  fakeRise,
  fakeRpc,
  LIVE_TRADER,
  PHOENIX,
} from "../test/tx-helpers";
import {
  BetBuildError,
  buildBetTransactions,
  checkLiquidationEstimate,
  depositNeeded,
  explainSimulation,
  tightenedCuLimit,
  type BetTxInput,
} from "./bet-tx";
import { lookupTableCandidates, toKitInstruction, verifyTransaction } from "./compose";
import { inspectWireTransaction } from "./describe";
import { TxConfigError, readTxConfig } from "./tx-config";

const ZERO_FUNDING = { crossFreeNative: 0n, idleChildSubaccounts: [] as number[] };
const FUNDED = { crossFreeNative: 56_225_146n, idleChildSubaccounts: [] as number[] };

function input(over: Partial<BetTxInput> = {}): BetTxInput {
  return {
    betId: "bet_7f3a",
    authority: LIVE_TRADER,
    quote: btcQuote(),
    tick: 1,
    maintenance: 0.0125,
    funding: FUNDED,
    ...over,
  };
}

/** An ALT holding every shared (non-user) account of the recorded open + fake deposit. */
function altFor(authority: string) {
  const ixs = [...fakeDeposit(authority), ...enhanced().instructions.map(toKitInstruction)];
  const table = fakeAddress(4242);
  return { table, addresses: lookupTableCandidates(ixs, [authority]) };
}

describe("buildBetTransactions — path A (recorded live builder response)", () => {
  it("funded account: one tx, user is sole signer, allow-listed, memo, tightened CU, both amounts described", async () => {
    const deps = fakeDeps();
    const built = await buildBetTransactions(input(), deps);
    expect(built.path).toBe("A");
    expect(built.depositNative).toBe(0n);
    expect(built.transactions).toHaveLength(1);
    const tx = built.transactions[0]!;
    expect(tx.role).toBe("bet");
    expect(tx.signers).toEqual([LIVE_TRADER]);
    // Same instruction set as the live run: 906 bytes there with a 26-char memo, 8 chars longer than this one.
    expect(tx.bytes).toBe(906 - 8);
    expect(tx.programs).toEqual(["ComputeBudget", "Phoenix", "Memo"]);
    expect(tx.memo).toBe("before:v1:bet_7f3a");
    expect(tx.computeUnitLimit).toBe(tightenedCuLimit(825_250, 350_000));
    expect(tx.simulation?.ok).toBe(true);
    expect(verifyTransaction(tx.base64, { feePayer: LIVE_TRADER }).ok).toBe(true);

    const wire = inspectWireTransaction(tx.base64);
    expect(wire.memo).toBe("before:v1:bet_7f3a");
    expect(wire.computeUnitLimit).toBe(tx.computeUnitLimit);
    expect(wire.computeUnitPriceMicroLamports).toBe(50_000n);
    expect(tx.maxNetworkFeeLamports).toBe(5000n + (BigInt(tx.computeUnitLimit) * 50_000n + 999_999n) / 1_000_000n);
    expect(tx.description.summary).toBe(
      "This transaction: open isolated long 0.0027 BTC with $10.00 margin (worst price $46763), attach TP $48954 / SL $44292 (stop fills no worse than $43294, target no worse than $48709)",
    );

    // The REST body: D5 bracket, all-or-none, Flight, fee collector, no targetLeverage / tpSl.
    const body = deps.ix.calls[0]!.body as Record<string, unknown>;
    expect(deps.ix.calls[0]!.route).toBe("enhanced");
    expect(body).toMatchObject({
      authority: LIVE_TRADER,
      symbol: "BTC",
      side: "buy",
      numBaseLots: 27,
      minBaseLotsToFill: 27,
      maxPriceInTicks: 46763,
      transferAmount: 10_000_000,
      sizePercent: 100,
      flightBuilderAuthority: BUILDER,
      flightFeeCollectorTrader: fakeAddress(999),
      feePayer: LIVE_TRADER,
      greaterTrigger: { side: "sell", orderKind: "ioc", triggerPriceInTicks: 48954, executionPriceInTicks: 48709 },
      lessTrigger: { side: "sell", orderKind: "ioc", triggerPriceInTicks: 44292, executionPriceInTicks: 43294 },
    });
    expect(body).not.toHaveProperty("targetLeverage");
    expect(body).not.toHaveProperty("tpSl");
    // §4.4 check 2 with the live estimate ($43,604.35) passes.
    expect(built.liquidationCheck).toMatchObject({ checked: true, ok: true, estimate: 43604.350679793715 });
  });

  it("zero balance without an ALT: deposit makes it too big → split into funding tx + bet (path C fallback)", async () => {
    const deps = fakeDeps({ rise: fakeRise() });
    const built = await buildBetTransactions(input({ funding: ZERO_FUNDING }), deps);
    expect(built.requestedPath).toBe("A");
    expect(built.path).toBe("C");
    expect(built.transactions.map((t) => t.role)).toEqual(["fund", "bet"]);
    expect(built.transactions[0]!.memo).toBe("before:v1:bet_7f3a:fund");
    expect(built.transactions[1]!.simulation?.dependsOnPrevious).toBe(true);
    expect(built.warnings.join(" ")).toMatch(/split into a funding transaction/);
    expect(built.warnings.join(" ")).toMatch(/No BEFORE_ALT_ADDRESS/);
    expect(built.transactions[0]!.description.summary).toBe("This transaction: deposit $10.00 USDC");
  });

  it("zero balance WITH our ALT: deposit + open + bracket fit in ONE tx (path A, D4)", async () => {
    const { table, addresses } = altFor(LIVE_TRADER);
    const deps = fakeDeps({ configEnv: { BEFORE_ALT_ADDRESS: table }, rpc: fakeRpc({ alt: { [table]: addresses } }) });
    const built = await buildBetTransactions(input({ funding: ZERO_FUNDING }), deps);
    expect(built.path).toBe("A");
    expect(built.transactions).toHaveLength(1);
    const tx = built.transactions[0]!;
    expect(tx.usesLookupTable).toBe(true);
    expect(tx.withinBudget).toBe(true);
    expect(tx.programs).toEqual(["ComputeBudget", "AssociatedToken", "Ember", "Phoenix", "Memo"]);
    expect(inspectWireTransaction(tx.base64).lookupTables).toEqual([table]);
    expect(tx.description.summary.startsWith("This transaction: deposit $10.00 USDC, open isolated long 0.0027 BTC")).toBe(true);
    expect(tx.description.plain[0]).toBe("Move $10.00 USDC from your wallet into your Before balance");
  });

  it("deposits only the shortfall, rounded up to the cent", async () => {
    const rise = fakeRise();
    await buildBetTransactions(input({ funding: { crossFreeNative: 3_333_333n, idleChildSubaccounts: [] } }), fakeDeps({ rise }));
    expect(rise.deposits).toEqual([6_670_000n]);
    expect(depositNeeded(10_000_000n, 10_000_001n)).toBe(0n);
    expect(depositNeeded(10_000_000n, 9_999_999n)).toBe(10_000n);
  });

  it("explicit path C: funding tx first, then the open", async () => {
    const built = await buildBetTransactions(input({ funding: ZERO_FUNDING, path: "C" }), fakeDeps());
    expect(built.path).toBe("C");
    expect(built.transactions.map((t) => t.role)).toEqual(["fund", "bet"]);
    expect(built.transactions[1]!.programs).toEqual(["ComputeBudget", "Phoenix", "Memo"]);
  });

  it("drops the idle-child sweep first when over the 1,100-byte budget", async () => {
    const built = await buildBetTransactions(
      input({ funding: { crossFreeNative: 10_000_000n, idleChildSubaccounts: [4, 5, 6] } }),
      fakeDeps(),
    );
    expect(built.sweptChildren).toEqual([]);
    expect(built.warnings.join(" ")).toMatch(/dropped the idle-collateral sweep/);
    expect(built.transactions).toHaveLength(1);
  });

  it("keeps a sweep that fits (with the ALT)", async () => {
    const { table, addresses } = altFor(LIVE_TRADER);
    const sweepAccounts = [1, 2, 3, 4, 5, 6].map((i) => fakeAddress(300 + i));
    const deps = fakeDeps({ configEnv: { BEFORE_ALT_ADDRESS: table }, rpc: fakeRpc({ alt: { [table]: [...addresses, ...sweepAccounts] } }) });
    const built = await buildBetTransactions(input({ funding: { crossFreeNative: 10_000_000n, idleChildSubaccounts: [4] } }), deps);
    expect(built.sweptChildren).toEqual([4]);
    expect(built.transactions[0]!.bytes).toBeLessThanOrEqual(1100);
  });
});

describe("buildBetTransactions — refusals", () => {
  it("needs FLIGHT_BUILDER_AUTHORITY, with an actionable error", async () => {
    const deps = fakeDeps();
    deps.config = readTxConfig({});
    await expect(buildBetTransactions(input(), deps)).rejects.toBeInstanceOf(TxConfigError);
    await expect(buildBetTransactions(input(), deps)).rejects.toThrow(/flight\.phoenix\.trade/);
  });

  it("refuses programs outside the PLAN §7.8 allow-list", async () => {
    const evil = { ...enhanced(), instructions: [...enhanced().instructions, { programId: fakeAddress(666), keys: [], data: [1] }] };
    const deps = fakeDeps({ ix: fakeIx({ placeIsolatedMarketOrderEnhanced: async () => evil }) });
    await expect(buildBetTransactions(input(), deps)).rejects.toMatchObject({ code: "TX_REJECTED" });
  });

  it("refuses instructions that need another signer", async () => {
    const r = enhanced();
    r.instructions[0]!.keys.push({ pubkey: fakeAddress(7), isSigner: true, isWritable: false });
    const deps = fakeDeps({ ix: fakeIx({ placeIsolatedMarketOrderEnhanced: async () => r }) });
    await expect(buildBetTransactions(input(), deps)).rejects.toThrow(/unexpected signers/);
  });

  it("maps a REST refusal (e.g. cross position in the same asset)", async () => {
    const deps = fakeDeps({
      ix: fakeIx({
        placeIsolatedMarketOrderEnhanced: () => Promise.reject(new Error("Cannot place isolated order: Cross margin position already exists for SOL.")),
      }),
    });
    await expect(buildBetTransactions(input(), deps)).rejects.toMatchObject({ code: "REST_REFUSED" });
  });

  it("refuses when Phoenix's liquidation estimate (shifted to the worst fill) is inside the buffer (§4.4 check 2)", async () => {
    const deps = fakeDeps({ ix: fakeIx({ placeIsolatedMarketOrderEnhanced: async () => ({ ...enhanced(), estimatedLiquidationPriceUsd: 44_100 }) }) });
    const err = await buildBetTransactions(input(), deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BetBuildError);
    expect((err as BetBuildError).code).toBe("LIQ_ESTIMATE_OUTSIDE_BOUND");
  });

  it("refuses a quote whose sizing failed", async () => {
    const q = btcQuote();
    await expect(buildBetTransactions(input({ quote: { ...q, sizing: { ...q.sizing, ok: false } } }), fakeDeps())).rejects.toMatchObject({ code: "NO_LOTS" });
  });

  it("refuses crossed levels at build time", async () => {
    const q = btcQuote();
    const crossed = { ...q, orders: { ...q.orders, entryLimitTicks: 50_000 } };
    await expect(buildBetTransactions(input({ quote: crossed }), fakeDeps())).rejects.toMatchObject({ code: "LEVELS_CROSSED" });
  });

  it("refuses an over-limit tx that cannot be split", async () => {
    await expect(buildBetTransactions(input({ funding: ZERO_FUNDING, allowSplitFunding: false }), fakeDeps())).rejects.toMatchObject({ code: "TX_TOO_LARGE" });
  });
});

describe("buildBetTransactions — path B", () => {
  const flowIx = {
    programAddress: address("F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W"),
    accounts: [{ address: address(LIVE_TRADER), role: AccountRole.WRITABLE_SIGNER }, { address: address(fakeAddress(55)), role: AccountRole.WRITABLE }],
    data: new Uint8Array(30),
  };

  it("Rise flow (Flight-wrapped) + REST position bracket for the flow's subaccount", async () => {
    const deps = fakeDeps({ rise: fakeRise({ pathBOpen: async () => ({ instructions: [flowIx], subaccountIndex: 3 }) }) });
    const built = await buildBetTransactions(input({ path: "B" }), deps);
    expect(built.path).toBe("B");
    expect(built.subaccountIndex).toBe(3);
    expect(built.transactions[0]!.programs).toEqual(["ComputeBudget", "Flight", "Phoenix", "Memo"]);
    expect(deps.ix.calls[0]).toMatchObject({
      route: "position-conditional",
      body: { traderSubaccountIndex: 3, isIsolated: true, sizePercent: 100, flightBuilderAuthority: BUILDER, traderPdaIndex: 0 },
    });
  });

  it("bracket refused before the position exists → PATH_B_BRACKET_REFUSED (use path C)", async () => {
    const deps = fakeDeps({
      rise: fakeRise({ pathBOpen: async () => ({ instructions: [flowIx], subaccountIndex: 3 }) }),
      ix: fakeIx({ placePositionConditionalOrder: () => Promise.reject(new Error("position not found")) }),
    });
    await expect(buildBetTransactions(input({ path: "B" }), deps)).rejects.toMatchObject({ code: "PATH_B_BRACKET_REFUSED" });
  });
});

describe("priority fee, CU and simulation helpers", () => {
  it("uses the Helius estimate when available, capped", async () => {
    const a = await buildBetTransactions(input(), fakeDeps({ rpc: fakeRpc({ helius: 12_345.2 }) }));
    expect(a.transactions[0]!.computeUnitPriceMicroLamports).toBe(12_346n);
    const b = await buildBetTransactions(input(), fakeDeps({ rpc: fakeRpc({ helius: 9e9 }) }));
    expect(b.transactions[0]!.computeUnitPriceMicroLamports).toBe(2_000_000n);
  });

  it("keeps the configured CU limit when simulation fails, and explains the failure", async () => {
    const deps = fakeDeps({ rpc: fakeRpc({ sim: { ok: false, err: { InstructionError: [3, { Custom: 1 }] }, logs: ["Program log: Error: insufficient funds"], unitsConsumed: 40_000, failedInstruction: 3 } }) });
    const built = await buildBetTransactions(input(), deps);
    const tx = built.transactions[0]!;
    expect(tx.computeUnitLimit).toBe(350_000);
    expect(tx.simulation).toMatchObject({ ok: false, failedInstruction: 3 });
    expect(tx.simulation?.explanation).toMatch(/Not enough funds/);
  });

  it("can skip simulation; needs a blockhash without RPC", async () => {
    const deps = fakeDeps();
    delete deps.rpc;
    await expect(buildBetTransactions(input(), deps)).rejects.toThrow(/RPC/);
    const built = await buildBetTransactions(input({ blockhash: BLOCKHASH }), deps);
    expect(built.transactions[0]!.simulation).toBeUndefined();
    expect(built.transactions[0]!.computeUnitLimit).toBe(350_000);
  });

  it("tightenedCuLimit adds headroom within [100k, 1.4M]", () => {
    expect(tightenedCuLimit(825_250, 350_000)).toBe(969_038);
    expect(tightenedCuLimit(10_000, 350_000)).toBe(100_000);
    expect(tightenedCuLimit(1_390_000, 350_000)).toBe(1_400_000);
    expect(tightenedCuLimit(undefined, 350_000)).toBe(350_000);
  });

  it("explainSimulation maps common failures", () => {
    const base = { ok: false, logs: [] as string[], unitsConsumed: undefined, failedInstruction: undefined };
    expect(explainSimulation({ ...base, err: "BlockhashNotFound" })).toMatch(/expired/);
    expect(explainSimulation({ ...base, err: "AccountNotFound" })).toMatch(/does not exist/);
    expect(explainSimulation({ ...base, err: { InstructionError: [0, "ComputationalBudgetExceeded"] } })).toMatch(/compute/);
    expect(explainSimulation({ ...base, err: { InstructionError: [2, { Custom: 6001 }] } })).toMatch(/Phoenix rejected/);
    expect(explainSimulation({ ...base, ok: true, err: null })).toBeUndefined();
  });
});

describe("checkLiquidationEstimate (§4.4 check 2)", () => {
  it("shifts Phoenix's estimate from P0 to P_in and compares with L*", () => {
    const q = btcQuote();
    const c = checkLiquidationEstimate(q, 0.0125, 43604.350679793715);
    expect(c.checked).toBe(true);
    expect(c.shifted! - c.estimate!).toBeCloseTo(c.oursAtWorst - c.oursAtMark, 9);
    expect(c.shifted!).toBeLessThanOrEqual(c.bound);
    expect(c.ok).toBe(true);
    // Live finding (2026-12-07, BTC, no Flight fee in the request): Phoenix's estimate ($43,604) is ~0.23%
    // ABOVE our long model at the expected fill ($43,503) and below ours at the worst fill ($43,644), so the
    // shift in check 2 matters; shifted it still clears L* by ~$100.
    expect(c.estimate!).toBeGreaterThan(c.oursAtMark);
    expect(c.estimate!).toBeLessThan(c.oursAtWorst);
    expect(c.bound - c.shifted!).toBeGreaterThan(50);
  });

  it("short: shifted estimate must stay ≥ U*", () => {
    const q = { ...btcQuote(), direction: "down" as const };
    const atBound = checkLiquidationEstimate({ ...q, sizing: { ...q.sizing, liqBound: 50_000 } }, 0.0125, 49_000);
    expect(atBound.ok).toBe(false);
  });

  it("no estimate → unchecked, not a refusal", () => {
    expect(checkLiquidationEstimate(btcQuote(), 0.0125, null)).toMatchObject({ checked: false, ok: true });
  });
});

describe("lookupTableCandidates", () => {
  it("excludes signers and invoked programs", () => {
    const ixs = enhanced().instructions.map(toKitInstruction);
    const c = lookupTableCandidates(ixs);
    expect(c).not.toContain(LIVE_TRADER);
    expect(c).not.toContain(PHOENIX);
    expect(c.length).toBeGreaterThan(5);
  });
});
