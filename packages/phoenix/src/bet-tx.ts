/**
 * The bet transaction (PLAN §7.3, D4, D5, D9, §4.4 checks 1–2): unsigned v0 transaction(s) for the
 * USER's wallet to sign. The user is fee payer and sole signer; the server never holds user keys.
 *
 *   [SetComputeUnitLimit, SetComputeUnitPrice, (child→parent sweep), (deposit), Phoenix ixs, Memo]
 *
 * Paths (D4, `BEFORE_OPEN_PATH`):
 *   A  REST `place-isolated-market-order-enhanced` (isolated open + bracket, Flight-wrapped), deposit inline.
 *   B  Rise `buildPlaceMarketOrderFlow` + `flight.wrapInstructionWithFlight`, bracket from REST
 *      `place-position-conditional-order`, deposit inline.
 *   C  deposit in a separate funding tx first, then the path-A open tx.
 *
 * Size budget (§7.3): ≤ 1,100 bytes. Over budget → drop the sweep. Over 1,232 → split the deposit
 * into a funding tx (path C) when allowed, else refuse. Every returned tx passes the program
 * allow-list, has the user as fee payer and needs no other signer, and was simulated
 * (sigVerify false, replaceRecentBlockhash true) when an RPC is available.
 */
import { liqPrice, type Direction } from "@before/core";
import type { Instruction } from "@solana/kit";
import type { TraderFunding } from "./chain-state";
import {
  assertTransactionSafe,
  betMemo,
  composeTransaction,
  toKitInstruction,
  writableAccounts,
  type AddressesByLookupTableAddress,
  type ComposedTransaction,
} from "./compose";
import { describeBetIntent, inspectWireTransaction, type TxDescription } from "./describe";
import type { PhoenixIxClient } from "./ix-client";
import { buildBracketOpenRequest, type BracketOpenRequest, type PlaceIsolatedMarketOrderRequest } from "./orders";
import type { RiseAdapter } from "./rise-adapter";
import type { LatestBlockhash, SimulationResult, SolanaRpc } from "./rpc";
import { MAX_CU_PRICE_MICROLAMPORTS, requireBuilderAuthority, type OpenPath, type PhoenixTxConfig } from "./tx-config";

/** The CU limit used for simulation, so the real need can be measured. */
export const SIMULATION_CU_LIMIT = 1_400_000;

export type BetBuildErrorCode =
  | "LEVELS_CROSSED"
  | "NO_LOTS"
  | "REST_REFUSED"
  | "PATH_B_BRACKET_REFUSED"
  | "LIQ_ESTIMATE_OUTSIDE_BOUND"
  | "TX_TOO_LARGE"
  | "TX_REJECTED";

export class BetBuildError extends Error {
  override readonly name = "BetBuildError";
  constructor(
    readonly code: BetBuildErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** The subset of a `@before/core` Quote the builder needs. */
export interface BetQuote {
  symbol: string;
  direction: Direction;
  mark: number;
  /** Stake C in USD. */
  stake: number;
  sizing: { lots: number; size: number; worstEntry: number; liqBound: number; fee: number; ok: boolean };
  orders: {
    side: "buy" | "sell";
    numBaseLots: number;
    entryLimitTicks: number;
    takeProfit: { triggerTicks: number; executionTicks: number };
    stopLoss: { triggerTicks: number; executionTicks: number };
    greaterTrigger: { triggerTicks: number; executionTicks: number };
    lessTrigger: { triggerTicks: number; executionTicks: number };
  };
}

export interface BetTxInput {
  betId: string;
  /** User wallet: authority, fee payer, sole signer (D9). */
  authority: string;
  quote: BetQuote;
  /** USD per tick for this market (SOL 0.01). */
  tick: number;
  /** Maintenance margin per $ notional (for §4.4 check 2). */
  maintenance: number;
  /** From {@link readTraderFunding}. */
  funding: Pick<TraderFunding, "crossFreeNative" | "idleChildSubaccounts">;
  /** Override `BEFORE_OPEN_PATH`. */
  path?: OpenPath;
  /** Prepend the idle-child sweep (§7.3 step 3). Default true. */
  sweepIdleChildren?: boolean;
  /** When the inline deposit makes the tx too big, split it into a funding tx. Default true. */
  allowSplitFunding?: boolean;
  /** Default true when an RPC is configured. */
  simulate?: boolean;
  /** Send `flightFeeCollectorTrader` (as Rise's REST client does). Default true. */
  sendFeeCollector?: boolean;
  /** Tests: fixed blockhash instead of RPC. */
  blockhash?: LatestBlockhash;
  signal?: AbortSignal;
}

export interface BetTxDeps {
  config: PhoenixTxConfig;
  ix: PhoenixIxClient;
  rise: Pick<RiseAdapter, "deposit" | "sweepChild" | "feeCollector" | "pathBOpen">;
  /** Blockhash, simulation, ALT, priority fee. Optional only when `input.blockhash` is given. */
  rpc?: SolanaRpc;
  /** ALT cache (shared across requests). */
  lookupTableCache?: LookupTableCache;
}

export interface LiquidationEstimateCheck {
  /** False when Phoenix returned no estimate (cannot verify; warning). */
  checked: boolean;
  ok: boolean;
  estimate: number | null;
  /** Estimate shifted from the expected fill (P0) to the worst fill (P_in) by our own model. */
  shifted?: number;
  bound: number;
  oursAtMark: number;
  oursAtWorst: number;
}

/** PLAN §4.4 check 2: Phoenix's estimate, shifted to the worst fill, must stay beyond L* (long) / U* (short). */
export function checkLiquidationEstimate(quote: BetQuote, maintenance: number, estimate: number | null | undefined): LiquidationEstimateCheck {
  const base = { direction: quote.direction, size: quote.sizing.size, stake: quote.stake, fee: quote.sizing.fee, maintenance };
  const oursAtMark = liqPrice({ ...base, entry: quote.mark });
  const oursAtWorst = liqPrice({ ...base, entry: quote.sizing.worstEntry });
  const bound = quote.sizing.liqBound;
  if (estimate === null || estimate === undefined || !(estimate > 0)) {
    return { checked: false, ok: true, estimate: estimate ?? null, bound, oursAtMark, oursAtWorst };
  }
  const shifted = estimate + (oursAtWorst - oursAtMark);
  const ok = quote.direction === "up" ? shifted <= bound : shifted >= bound;
  return { checked: true, ok, estimate, shifted, bound, oursAtMark, oursAtWorst };
}

/** Deposit = C − free cross collateral, rounded UP to the cent (§7.3 step 4). Native USDC. */
export function depositNeeded(stakeNative: bigint, crossFreeNative: bigint): bigint {
  const need = stakeNative - crossFreeNative;
  if (need <= 0n) return 0n;
  const cent = 10_000n;
  return ((need + cent - 1n) / cent) * cent;
}

export interface BuiltTransaction {
  /** "fund" (path C / split) is signed and confirmed BEFORE "bet". */
  role: "fund" | "bet";
  base64: string;
  bytes: number;
  withinBudget: boolean;
  /** Allow-list labels of invoked programs. */
  programs: string[];
  signers: string[];
  computeUnitLimit: number;
  computeUnitPriceMicroLamports: bigint;
  /** 5000 lamports per signature + priority fee at the CU limit. Rent is NOT included (T3). */
  maxNetworkFeeLamports: bigint;
  memo: string;
  lastValidBlockHeight: bigint;
  usesLookupTable: boolean;
  /** Undefined when not simulated. */
  simulation?: SimulationResult & {
    /** The tx depends on an earlier one in this list (path C open before funding lands). */
    dependsOnPrevious: boolean;
    explanation?: string;
  };
  description: TxDescription;
}

export interface BuiltBet {
  betId: string;
  requestedPath: OpenPath;
  /** "C" when an A/B build had to be split for size. */
  path: OpenPath;
  /** In signing order. */
  transactions: BuiltTransaction[];
  /** The exact REST body sent (path A/C) or the bracket body (path B), for the audit record. */
  openRequest: PlaceIsolatedMarketOrderRequest | Record<string, unknown>;
  estimatedLiquidationPriceUsd: number | null;
  liquidationCheck: LiquidationEstimateCheck;
  depositNative: bigint;
  stakeNative: bigint;
  sweptChildren: number[];
  /** Path B only. */
  subaccountIndex?: number;
  warnings: string[];
}

// ───────────────────────── ALT cache ─────────────────────────

export class LookupTableCache {
  private readonly entries = new Map<string, { at: number; addresses: string[] }>();
  constructor(private readonly ttlMs = 10 * 60_000) {}
  async get(rpc: SolanaRpc, table: string): Promise<AddressesByLookupTableAddress> {
    const hit = this.entries.get(table);
    if (hit && Date.now() - hit.at < this.ttlMs) return { [table]: hit.addresses } as AddressesByLookupTableAddress;
    const addresses = await rpc.getLookupTableAddresses(table);
    this.entries.set(table, { at: Date.now(), addresses });
    return { [table]: addresses } as AddressesByLookupTableAddress;
  }
}

const defaultAltCache = new LookupTableCache();

// ───────────────────────── helpers shared with cash-out ─────────────────────────

export interface TxEnv {
  blockhash: LatestBlockhash;
  lookupTables: AddressesByLookupTableAddress | undefined;
  warnings: string[];
}

export async function resolveTxEnv(deps: Pick<BetTxDeps, "config" | "rpc" | "lookupTableCache">, blockhash?: LatestBlockhash): Promise<TxEnv> {
  const warnings: string[] = [];
  if (!blockhash && !deps.rpc) throw new Error("An RPC (or an explicit blockhash) is required to build a transaction.");
  const bh = blockhash ?? (await deps.rpc!.getLatestBlockhash());
  let lookupTables: AddressesByLookupTableAddress | undefined;
  if (deps.config.altAddress) {
    if (!deps.rpc) warnings.push("BEFORE_ALT_ADDRESS is set but no RPC is available to read it; composing without the ALT.");
    else {
      try {
        lookupTables = await (deps.lookupTableCache ?? defaultAltCache).get(deps.rpc, deps.config.altAddress);
      } catch (e) {
        warnings.push(`Could not read ALT ${deps.config.altAddress}: ${(e as Error).message}. Composing without it.`);
      }
    }
  } else {
    warnings.push("No BEFORE_ALT_ADDRESS: transactions are composed without our lookup table and may exceed the size budget (§7.3).");
  }
  return { blockhash: bh, lookupTables, warnings };
}

/** Helius `getPriorityFeeEstimate` (Medium) when available, else the configured default; capped. */
export async function priorityFee(deps: Pick<BetTxDeps, "config" | "rpc">, instructions: readonly Instruction[]): Promise<bigint> {
  const est = deps.rpc?.isHelius ? await deps.rpc.getPriorityFeeEstimate(writableAccounts(instructions), "Medium") : undefined;
  const fee = est === undefined ? deps.config.fallbackCuPriceMicroLamports : BigInt(Math.ceil(est));
  return fee > MAX_CU_PRICE_MICROLAMPORTS ? MAX_CU_PRICE_MICROLAMPORTS : fee;
}

/** Final CU limit after a successful simulation: +15% + 20k headroom, within [100k, 1.4M]. */
export function tightenedCuLimit(unitsConsumed: number | undefined, fallback: number): number {
  if (unitsConsumed === undefined || !(unitsConsumed > 0)) return fallback;
  return Math.min(SIMULATION_CU_LIMIT, Math.max(100_000, Math.ceil(unitsConsumed * 1.15) + 20_000));
}

/** Short, user-safe explanation of a failed simulation (F6 "simulation failed → mapped error"). */
export function explainSimulation(sim: SimulationResult): string | undefined {
  if (sim.ok) return undefined;
  const logs = sim.logs.join("\n").toLowerCase();
  const err = JSON.stringify(sim.err ?? "").toLowerCase();
  if (logs.includes("insufficient funds") || logs.includes("insufficient lamports") || err.includes("insufficientfunds")) {
    return "Not enough funds in the wallet for this bet (USDC for the stake, SOL for network costs).";
  }
  if (logs.includes("exceeded cus meter") || err.includes("computationalbudgetexceeded")) return "The transaction ran out of compute.";
  if (err.includes("blockhashnotfound")) return "Network busy: the transaction expired. Rebuild it.";
  if (err.includes("accountnotfound")) return "An account the bet needs does not exist yet (is the wallet funded and onboarded?).";
  return "Phoenix rejected the order in simulation.";
}

export interface TxPart {
  role: "fund" | "bet";
  instructions: Instruction[];
  memo: string;
  description: TxDescription;
  dependsOnPrevious: boolean;
}

export async function finalizeParts(
  parts: TxPart[],
  input: { authority: string; simulate?: boolean; signal?: AbortSignal },
  deps: Pick<BetTxDeps, "config" | "rpc">,
  env: TxEnv,
): Promise<BuiltTransaction[]> {
  const out: BuiltTransaction[] = [];
  for (const part of parts) {
    const price = await priorityFee(deps, part.instructions);
    const compose = (limit: number): ComposedTransaction =>
      composeTransaction({
        feePayer: input.authority,
        blockhash: env.blockhash.blockhash,
        lastValidBlockHeight: env.blockhash.lastValidBlockHeight,
        instructions: part.instructions,
        computeUnitLimit: limit,
        computeUnitPriceMicroLamports: price,
        memo: part.memo,
        ...(env.lookupTables ? { lookupTables: env.lookupTables } : {}),
      });
    const safe = (base64: string) => {
      try {
        assertTransactionSafe(base64, { feePayer: input.authority });
      } catch (e) {
        throw new BetBuildError("TX_REJECTED", (e as Error).message, e);
      }
    };
    let limit = deps.config.computeUnitLimit;
    let simulation: BuiltTransaction["simulation"];
    if (input.simulate !== false && deps.rpc) {
      const probe = compose(SIMULATION_CU_LIMIT);
      safe(probe.base64); // allow-list, signers and size BEFORE anything leaves the process
      const sim = await deps.rpc.simulate(probe.base64);
      const explanation = explainSimulation(sim);
      simulation = { ...sim, dependsOnPrevious: part.dependsOnPrevious, ...(explanation ? { explanation } : {}) };
      if (sim.ok) limit = tightenedCuLimit(sim.unitsConsumed, limit);
    }
    const tx = compose(limit);
    safe(tx.base64);
    const wire = inspectWireTransaction(tx.base64);
    out.push({
      role: part.role,
      base64: tx.base64,
      bytes: tx.bytes,
      withinBudget: tx.withinBudget,
      programs: [...new Set(wire.instructions.map((i) => i.program))],
      signers: tx.signers,
      computeUnitLimit: limit,
      computeUnitPriceMicroLamports: price,
      maxNetworkFeeLamports: wire.maxNetworkFeeLamports,
      memo: part.memo,
      lastValidBlockHeight: tx.lastValidBlockHeight,
      usesLookupTable: tx.usesLookupTable,
      ...(simulation ? { simulation } : {}),
      description: part.description,
    });
  }
  return out;
}

function measure(parts: TxPart[], authority: string, env: TxEnv, cuLimit: number): ComposedTransaction[] {
  return parts.map((p) =>
    composeTransaction({
      feePayer: authority,
      blockhash: env.blockhash.blockhash,
      lastValidBlockHeight: env.blockhash.lastValidBlockHeight,
      instructions: p.instructions,
      computeUnitLimit: cuLimit,
      computeUnitPriceMicroLamports: MAX_CU_PRICE_MICROLAMPORTS,
      memo: p.memo,
      ...(env.lookupTables ? { lookupTables: env.lookupTables } : {}),
    }),
  );
}

// ───────────────────────── the builder ─────────────────────────

export async function buildBetTransactions(input: BetTxInput, deps: BetTxDeps): Promise<BuiltBet> {
  const builder = requireBuilderAuthority(deps.config);
  const requestedPath = input.path ?? deps.config.openPath;
  const { quote } = input;
  const warnings: string[] = [];
  if (!quote.sizing.ok || quote.orders.numBaseLots <= 0) {
    throw new BetBuildError("NO_LOTS", "Can't place this bet safely right now (sizing check failed).", quote.sizing);
  }
  const stakeNative = BigInt(Math.round(quote.stake * 1e6));
  const leg = (l: { triggerTicks: number; executionTicks: number }) => ({ triggerPriceInTicks: l.triggerTicks, executionPriceInTicks: l.executionTicks });
  let body: BracketOpenRequest;
  try {
    body = buildBracketOpenRequest({
      authority: input.authority,
      symbol: quote.symbol,
      direction: quote.direction === "up" ? "up_first" : "down_first",
      numBaseLots: quote.orders.numBaseLots,
      maxPriceInTicks: quote.orders.entryLimitTicks,
      transferAmount: Number(stakeNative),
      upper: leg(quote.orders.greaterTrigger),
      lower: leg(quote.orders.lessTrigger),
      flightBuilderAuthority: builder,
    });
  } catch (e) {
    throw new BetBuildError("LEVELS_CROSSED", (e as Error).message, e);
  }
  if (input.sendFeeCollector !== false) {
    try {
      body = { ...body, flightFeeCollectorTrader: await deps.rise.feeCollector(builder) };
    } catch (e) {
      warnings.push(`Could not derive flightFeeCollectorTrader (${(e as Error).message}); letting Phoenix default it.`);
    }
  }

  const env = await resolveTxEnv(deps, input.blockhash);
  warnings.push(...env.warnings);

  const depositNative = depositNeeded(stakeNative, input.funding.crossFreeNative);
  const deposit = depositNative > 0n ? await deps.rise.deposit({ authority: input.authority, amountNative: depositNative }) : [];
  const sweepTargets = input.sweepIdleChildren === false ? [] : input.funding.idleChildSubaccounts;
  const sweep: Instruction[] = [];
  for (const child of sweepTargets) sweep.push(...(await deps.rise.sweepChild({ authority: input.authority, childSubaccountIndex: child })));

  // Phoenix instructions for the open + bracket.
  let open: Instruction[];
  let estimate: number | null = null;
  let subaccountIndex: number | undefined;
  let openRequest: BuiltBet["openRequest"] = body;
  if (requestedPath === "B") {
    const flow = await deps.rise.pathBOpen({
      authority: input.authority,
      symbol: quote.symbol,
      side: quote.orders.side,
      numBaseLots: quote.orders.numBaseLots,
      priceInTicksLimit: quote.orders.entryLimitTicks,
      transferAmountNative: stakeNative,
      builderAuthority: builder,
    });
    subaccountIndex = flow.subaccountIndex;
    const bracketBody = {
      authority: input.authority,
      feePayer: input.authority,
      traderPdaIndex: 0,
      traderSubaccountIndex: flow.subaccountIndex,
      isIsolated: true,
      symbol: quote.symbol,
      greaterTrigger: body.greaterTrigger,
      lessTrigger: body.lessTrigger,
      sizePercent: 100,
      flightBuilderAuthority: builder,
      ...(body.flightFeeCollectorTrader ? { flightFeeCollectorTrader: body.flightFeeCollectorTrader } : {}),
    };
    openRequest = bracketBody;
    try {
      const bracket = await deps.ix.placePositionConditionalOrder(bracketBody, input.signal);
      open = [...flow.instructions, ...bracket.map(toKitInstruction)];
    } catch (e) {
      throw new BetBuildError(
        "PATH_B_BRACKET_REFUSED",
        `The bracket builder refused a position that does not exist yet: ${(e as Error).message}. Path B would need two signatures; use path C.`,
        e,
      );
    }
    warnings.push("Path B: Phoenix's liquidation estimate is not available; only our §4.4 check 1 applies.");
  } else {
    try {
      const res = await deps.ix.placeIsolatedMarketOrderEnhanced(body, input.signal);
      open = res.instructions.map(toKitInstruction);
      estimate = res.estimatedLiquidationPriceUsd ?? null;
    } catch (e) {
      throw new BetBuildError("REST_REFUSED", `Phoenix refused to build the order: ${(e as Error).message}`, e);
    }
  }

  const liquidationCheck = checkLiquidationEstimate(quote, input.maintenance, estimate);
  if (!liquidationCheck.ok) {
    throw new BetBuildError(
      "LIQ_ESTIMATE_OUTSIDE_BOUND",
      "Can't place this bet safely right now: Phoenix's liquidation estimate is inside the safety buffer. Shrink N by 3% and rebuild (§4.4 check 3).",
      liquidationCheck,
    );
  }
  if (!liquidationCheck.checked && requestedPath !== "B") warnings.push("Phoenix returned no liquidation estimate; §4.4 check 2 skipped.");

  const memo = betMemo(input.betId);
  const intent = (dep: bigint, swept: number[]) =>
    describeBetIntent({
      symbol: quote.symbol,
      direction: quote.direction,
      size: quote.sizing.size,
      tick: input.tick,
      entryLimitTicks: quote.orders.entryLimitTicks,
      takeProfit: quote.orders.takeProfit,
      stopLoss: quote.orders.stopLoss,
      stakeNative,
      depositNative: dep,
      sweptChildren: swept,
      memo,
    });
  const fundingDescription = (swept: number[]): TxDescription => {
    const usd = `$${(Number(depositNative) / 1e6).toFixed(2)}`;
    const lines = [
      ...(swept.length ? [`collect idle collateral from isolated subaccounts ${swept.join(", ")}`] : []),
      ...(depositNative > 0n ? [`deposit ${usd} USDC`] : []),
    ];
    return {
      summary: `This transaction: ${lines.join(", ")}`,
      lines,
      plain:
        depositNative > 0n
          ? [`Move ${usd} USDC from your wallet into your Before balance (one-time funding)`]
          : ["Collect leftover money from your settled bets into your Before balance"],
    };
  };
  const splitParts = (swept: Instruction[], sweptIdx: number[]): TxPart[] => [
    ...(deposit.length || swept.length
      ? [{ role: "fund" as const, instructions: [...swept, ...deposit], memo: betMemo(input.betId, "fund"), description: fundingDescription(sweptIdx), dependsOnPrevious: false }]
      : []),
    { role: "bet" as const, instructions: open, memo, description: intent(0n, []), dependsOnPrevious: deposit.length > 0 || swept.length > 0 },
  ];
  const inlineParts = (swept: Instruction[], sweptIdx: number[]): TxPart[] => [
    { role: "bet", instructions: [...swept, ...deposit, ...open], memo, description: intent(depositNative, sweptIdx), dependsOnPrevious: false },
  ];

  let path: OpenPath = requestedPath;
  let sweptChildren = [...sweepTargets];
  let parts = requestedPath === "C" ? splitParts(sweep, sweptChildren) : inlineParts(sweep, sweptChildren);
  let sizes = measure(parts, input.authority, env, deps.config.computeUnitLimit);

  if (sizes.some((s) => !s.withinBudget) && sweep.length > 0) {
    warnings.push(`Over the ${1100}-byte budget: dropped the idle-collateral sweep (§7.3 fallback); collect it later.`);
    sweptChildren = [];
    parts = requestedPath === "C" ? splitParts([], []) : inlineParts([], []);
    sizes = measure(parts, input.authority, env, deps.config.computeUnitLimit);
  }
  if (sizes.some((s) => !s.withinLimit) && requestedPath !== "C" && deposit.length > 0 && input.allowSplitFunding !== false) {
    warnings.push("Too large for one transaction with the deposit: split into a funding transaction + the bet (path C).");
    path = "C";
    parts = splitParts([], []);
    sizes = measure(parts, input.authority, env, deps.config.computeUnitLimit);
  }
  const tooBig = sizes.find((s) => !s.withinLimit);
  if (tooBig) {
    throw new BetBuildError(
      "TX_TOO_LARGE",
      `Transaction is ${tooBig.bytes} bytes (limit 1232)${env.lookupTables ? "" : "; set BEFORE_ALT_ADDRESS (tools: create-alt)"}.`,
      sizes.map((s) => s.bytes),
    );
  }
  if (sizes.some((s) => !s.withinBudget)) warnings.push("Over the 1,100-byte budget but under 1,232: Phantom Lighthouse instructions may not fit.");

  const transactions = await finalizeParts(parts, { authority: input.authority, ...(input.simulate === undefined ? {} : { simulate: input.simulate }) }, deps, env);
  return {
    betId: input.betId,
    requestedPath,
    path,
    transactions,
    openRequest,
    estimatedLiquidationPriceUsd: estimate,
    liquidationCheck,
    depositNative,
    stakeNative,
    sweptChildren,
    ...(subaccountIndex === undefined ? {} : { subaccountIndex }),
    warnings,
  };
}
