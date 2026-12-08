/**
 * POST /api/bets {quoteId, wallet} → {betId, tx, describe} (PLAN §4.4, §4.6, §4.10, §7.3, §7.4).
 *
 * The server never trusts client numbers: the stored quote only names WHAT the user asked for
 * (symbol, direction, levels, stake). Everything is re-quoted from fresh Phoenix data with
 * @before/core; if the result drifted beyond tolerance the user must confirm the new numbers.
 * Then: D6 one open bet per asset (our DB AND Phoenix positions), §4.4 check 2 against Phoenix's
 * own liquidation estimate (shrink ×0.97 up to 3 times), deposit if the Before balance is short
 * (path A), compose + allow-list + simulate, persist PENDING, return the unsigned tx.
 */
import { randomUUID } from "node:crypto";
import {
  bankruptcy as coreBankruptcy,
  liqPrice,
  outcomes as coreOutcomes,
  slExecutionTicks,
  type Direction,
} from "@before/core";
import { buildBracketOpenRequest, OrderRequestError, type BracketOpenRequest, type TraderStateSnapshotResponse } from "@before/phoenix";
import type { Instruction } from "@solana/kit";
import { z } from "zod";
import type { BetBuildResponse, BetDescribe, QuoteResponse } from "@/lib/api-types";
import { track } from "../analytics";
import { requireAttested, walletSchema } from "../attest";
import { PhoenixBuildError } from "../chain/phoenix-trading";
import { prepareUserTx, type PreparedTx } from "../chain/prepare";
import { betMemo } from "../chain/rpc";
import { fromBuilderInstruction } from "../chain/tx";
import { BET_PARAMS, GUARDS, OFF_STAKE_COSTS, TTL } from "../config";
import type { ServerDeps } from "../deps";
import { ApiError } from "../http";
import type { MarketSnapshot } from "../markets";
import { betConfig, buildQuote, type QuoteBody } from "../quote";
import { bothAmounts, chanceLabel, levelsOf, medianLine, money, price, question } from "./copy";
import { isTerminal, nativeFromUsd, type BetRecord } from "./model";
import { maybeReconcileWallet, type BuildFacts } from "./reconcile";
import { collateralUsd } from "./settlement";

export const betBuildSchema = z.object({ quoteId: z.string().trim().min(1).max(100), wallet: walletSchema }).strict();
export type BetBuildInput = z.infer<typeof betBuildSchema>;

/** Re-quote tolerance (§4.10): mark drift beyond ε, or either get-back amount moving > max($0.05, 1 %). */
export function quoteDrift(prev: QuoteBody, next: QuoteBody): string | null {
  if (Math.abs(next.mark - prev.mark) / prev.mark > BET_PARAMS.eps) return "price moved";
  const moved = (a: number, b: number) => Math.abs(a - b) > Math.max(0.05, 0.01 * Math.abs(b));
  if (moved(next.outcomes.getBackIfTarget, prev.outcomes.getBackIfTarget) || moved(next.outcomes.getBackIfStop, prev.outcomes.getBackIfStop)) {
    return "amounts changed";
  }
  return null;
}

/** Free collateral in the cross account (subaccount 0), USD. */
export function freeCrossCollateral(state: TraderStateSnapshotResponse | null): number {
  const sub0 = state?.snapshot.subaccounts.find((s) => s.subaccountIndex === 0);
  if (!sub0) return 0;
  const w = sub0.margin?.withdrawableQuoteCollateral;
  if (w) {
    const ui = Number(w.ui);
    if (Number.isFinite(ui)) return Math.max(0, ui);
  }
  const c = collateralUsd(sub0.collateral);
  return c === null ? 0 : Math.max(0, c);
}

/** Any position on this asset in any subaccount (cross or isolated): MVP blocks (§4.10, D6). */
export function hasPositionInState(state: TraderStateSnapshotResponse | null, symbol: string): boolean {
  return (state?.snapshot.subaccounts ?? []).some((s) =>
    (s.positions ?? []).some((p) => p.symbol.toUpperCase() === symbol.toUpperCase() && Number(p.basePositionLots) !== 0),
  );
}

interface Sized {
  lots: number;
  size: number;
  stopExecTicks: number;
  body: BracketOpenRequest;
  outcomes: { getBackIfTarget: number; getBackIfTargetAtLeast: number; getBackIfStop: number; feesAndFunding: number };
}

function phoenixLiqCheck(i: {
  direction: Direction;
  estimate: number | null;
  mark: number;
  worstEntry: number;
  size: number;
  stake: number;
  fee: number;
  maintenance: number;
  bound: number;
}): { ok: boolean; shifted: number | null } {
  if (i.estimate === null || !(i.estimate > 0)) return { ok: true, shifted: null };
  const base = { direction: i.direction, size: i.size, stake: i.stake, fee: i.fee, maintenance: i.maintenance };
  const shifted = i.estimate + (liqPrice({ ...base, entry: i.worstEntry }) - liqPrice({ ...base, entry: i.mark }));
  return { ok: i.direction === "up" ? shifted <= i.bound : shifted >= i.bound, shifted };
}

/** §4.4 check 3 applied to Phoenix's estimate: same bet with N ← shrink^k·N, all numbers from core. */
function resize(s: MarketSnapshot, q: QuoteBody, wallet: string, builder: string, lots: number): Sized {
  const direction: Direction = q.direction === "up_first" ? "up" : "down";
  const p = s.params;
  const cfg = betConfig(s);
  const C = q.stake.usd;
  const size = lots * p.lot;
  const H = q.timing.p90Days;
  const phiS = q.underTheHood.fundingStressPerDay;
  const worst = q.underTheHood.worstEntry;
  const bk = coreBankruptcy({ direction, entry: worst, size, stake: C, fee: p.feePerSide, maintenance: p.maintenance, fundingDrain: phiS * size * worst * H });
  const { stop } = levelsOf(q.direction, q.levels.upper.price, q.levels.lower.price);
  const stopExecTicks = slExecutionTicks(direction, stop, bk, p.tickUsd, cfg.slBand);
  const o = q.underTheHood.order;
  const up = direction === "up";
  const leg = (t: { triggerPriceInTicks: number; executionPriceInTicks: number }, isStop: boolean) => ({
    triggerPriceInTicks: t.triggerPriceInTicks,
    executionPriceInTicks: isStop ? stopExecTicks : t.executionPriceInTicks,
  });
  let body: BracketOpenRequest;
  try {
    body = buildBracketOpenRequest({
      authority: wallet,
      symbol: q.symbol,
      direction: q.direction,
      numBaseLots: lots,
      maxPriceInTicks: o.maxPriceInTicks,
      transferAmount: Number(q.stake.native),
      upper: leg(o.greaterTrigger, !up),
      lower: leg(o.lessTrigger, up),
      flightBuilderAuthority: builder,
    });
  } catch (err) {
    if (err instanceof OrderRequestError) throw new ApiError(422, "UNSAFE_BET", "Can't place this bet safely right now.", { reason: err.message });
    throw err;
  }
  const out = coreOutcomes({
    direction,
    upper: q.levels.upper.price,
    lower: q.levels.lower.price,
    stake: C,
    size,
    fillPrice: q.mark,
    fee: p.feePerSide,
    fundingPerDay: s.stats.fundingDay,
    meanIfUp: q.timing.meanIfUpDays,
    meanIfDown: q.timing.meanIfDownDays,
    chance: q.chance,
    tick: p.tickUsd,
    config: cfg,
  });
  const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    lots,
    size,
    stopExecTicks,
    body,
    outcomes: {
      getBackIfTarget: r4(out.getBackIfTarget),
      getBackIfTargetAtLeast: r4(out.getBackIfTargetMin),
      getBackIfStop: r4(out.getBackIfStop),
      feesAndFunding: r4(out.cost),
    },
  };
}

export function describeBet(i: {
  q: QuoteBody;
  sized: Sized["outcomes"];
  prepared: PreparedTx;
  memo: string;
  depositUsd: number;
  solPriceUsd?: number;
}): BetDescribe {
  const { q, sized, prepared } = i;
  const U = q.levels.upper.price;
  const L = q.levels.lower.price;
  const { target, stop } = levelsOf(q.direction, U, L);
  const feeSol = prepared.feeLamports / 1e9;
  const lines = [
    `${chanceLabel(q.chance)}`,
    `Stake ${money(q.stake.usd)}: the most you can lose`,
    `If ${price(target)} first: get back ~${money(sized.getBackIfTarget)} (at least ${money(sized.getBackIfTargetAtLeast)})`,
    `If ${price(stop)} first: get back ${money(sized.getBackIfStop)}`,
    `Worst case (price gaps past ${price(stop)}): $0`,
    `Fees + est. funding ≈ ${money(sized.feesAndFunding)}`,
    `Network fee ≈ ${feeSol.toFixed(6)} SOL from your wallet (not part of your stake)`,
    ...(OFF_STAKE_COSTS.firstBetSetupSol !== null
      ? [`First bet on ${q.symbol} only: one-time network setup ≈ ${OFF_STAKE_COSTS.firstBetSetupSol} SOL`]
      : [`First bet on ${q.symbol} only: a one-time network setup cost may apply (not part of your stake)`]),
    ...(i.depositUsd > 0 ? [`Moves ${money(i.depositUsd)} USDC from your wallet into your Before balance first`] : []),
    `Withdrawing to your wallet costs ${money(OFF_STAKE_COSTS.withdrawFeeUsd)} (Phoenix fee)`,
    medianLine(q.timing.medianDays),
  ].filter((l) => l.length > 0);
  return {
    question: question(q.symbol, q.direction, U, L),
    symbol: q.symbol,
    direction: q.direction,
    target,
    stop,
    chance: q.chance,
    chanceLabel: chanceLabel(q.chance),
    stakeUsd: q.stake.usd,
    getBackIfTarget: sized.getBackIfTarget,
    getBackIfTargetAtLeast: sized.getBackIfTargetAtLeast,
    getBackIfStop: sized.getBackIfStop,
    worstCase: 0,
    feesAndFunding: sized.feesAndFunding,
    medianDays: q.timing.medianDays,
    summary: bothAmounts(q.direction, U, L, sized.getBackIfTarget, sized.getBackIfStop),
    lines,
    network: {
      feeLamports: prepared.feeLamports,
      feeSol,
      priorityMicroLamportsPerCu: prepared.cuPriceMicroLamports,
      computeUnitLimit: prepared.cuLimit,
      firstBetSetupSol: OFF_STAKE_COSTS.firstBetSetupSol,
      setupRefundable: OFF_STAKE_COSTS.setupRefundable,
    },
    deposit: { needed: i.depositUsd > 0, usd: i.depositUsd },
    withdrawFeeUsd: OFF_STAKE_COSTS.withdrawFeeUsd,
    tx: {
      bytes: prepared.composed.bytes,
      programs: prepared.programLabels,
      memo: i.memo,
      lastValidBlockHeight: prepared.composed.lastValidBlockHeight,
      simulatedUnits: prepared.simulation.unitsConsumed,
    },
    canary: q.canary,
  };
}

function phoenixRefusal(err: unknown): never {
  if (err instanceof PhoenixBuildError && err.refused) {
    const insufficient = /insufficient|not enough|balance/i.test(err.message);
    throw new ApiError(422, insufficient ? "NEEDS_FUNDING" : "TX_REJECTED", insufficient ? "Not enough USDC for this stake." : `Phoenix refused this order: ${err.message}`, {
      phoenix: err.message,
    });
  }
  if (err instanceof PhoenixBuildError) throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "Phoenix is unavailable right now. Try again shortly.");
  throw err;
}

export async function buildBet(d: ServerDeps, input: BetBuildInput): Promise<BetBuildResponse> {
  const { wallet } = input;
  const builder = d.env.flightBuilderAuthority;
  if (!builder) {
    throw new ApiError(503, "NOT_CONFIGURED", "Real bets are not switched on yet: FLIGHT_BUILDER_AUTHORITY is not set (Phase 0 builder registration).");
  }
  await requireAttested(d, wallet);

  const stored = await d.quotes.take<QuoteResponse>(input.quoteId);
  if (!stored) throw new ApiError(410, "QUOTE_EXPIRED", "This quote expired. Get a fresh one.");
  if (stored.wallet && stored.wallet !== wallet) throw new ApiError(403, "CONFLICT", "This quote was made for another wallet.");
  const asked = stored.payload;

  // Fresh state first: a stale PENDING bet must not block (or hide) a real one.
  await maybeReconcileWallet(d, wallet, undefined, 0).catch(() => null);

  const symbol = asked.symbol;
  const live = await d.store.listBets({ wallet, symbol, includeCanary: true });
  if (live.some((b) => !isTerminal(b.status))) {
    throw new ApiError(409, "BET_EXISTS", `You already have a live ${symbol} bet. One bet per coin for now: try ETH or BTC, or cash out first.`);
  }

  // Phoenix side of D6 + account checks.
  let view: Awaited<ReturnType<typeof d.trading.traderView>>;
  let openOnPhoenix: Awaited<ReturnType<typeof d.trading.positions>>;
  let state: TraderStateSnapshotResponse | null;
  try {
    [view, openOnPhoenix, state] = await Promise.all([
      d.trading.traderView(wallet),
      d.trading.positions(wallet, { symbol, status: "open" }),
      d.trading.traderState(wallet).catch(() => null),
    ]);
  } catch (err) {
    phoenixRefusal(err);
  }
  if (!view.registered) {
    throw new ApiError(409, "NEEDS_ONBOARDING", "Set up your Before balance first (one time).", { onboard: "/api/onboard" });
  }
  if (openOnPhoenix.length > 0 || hasPositionInState(state, symbol)) {
    throw new ApiError(409, "POSITION_EXISTS", `You already have a ${symbol} position on Phoenix. Close it there, or bet on another coin.`);
  }
  const caps = state?.snapshot.capabilities;
  if (caps && caps.capabilities.riskIncreasingTrade.immediate === false && !caps.capabilities.riskIncreasingTrade.viaColdActivation) {
    throw new ApiError(409, "ACCOUNT_INACTIVE", "Your Phoenix account needs activation before it can take new bets. Contact support.");
  }

  // Re-quote from fresh Phoenix data (never trust client numbers).
  const snapshot = await d.markets.snapshot(symbol);
  const canary = d.env.canaryWallets.has(wallet);
  const now = d.now();
  const requote = buildQuote(
    snapshot,
    { symbol, direction: asked.direction, upper: asked.levels.upper.price, lower: asked.levels.lower.price, stake: asked.stake.usd, wallet },
    { canary, now },
  );
  if (!requote.bettable) {
    throw new ApiError(422, "NOT_BETTABLE", requote.guards.issues.find((i) => i.severity === "block" && !i.bypassed)?.message ?? "This bet can't be placed right now.", {
      issues: requote.guards.issues,
    });
  }
  const drift = quoteDrift(asked, requote);
  if (drift) {
    const fresh = await d.quotes.put({ createdAt: now, expiresAt: now + TTL.quoteMs, wallet, canary, payload: requote });
    const quote: QuoteResponse = { quoteId: fresh.id, expiresAt: new Date(fresh.expiresAt).toISOString(), ...requote };
    throw new ApiError(409, "QUOTE_CHANGED", `Chance changed to ${(requote.chance * 100).toFixed(1)}%. Confirm the new numbers.`, {
      reason: drift,
      quote,
      previous: { chance: asked.chance, mark: asked.mark, getBackIfTarget: asked.outcomes.getBackIfTarget, getBackIfStop: asked.outcomes.getBackIfStop },
    });
  }

  // Deposit (path A, §7.3 step 4): only the shortfall, rounded up to the cent.
  const stakeUsd = requote.stake.usd;
  const shortfall = Math.max(0, stakeUsd - freeCrossCollateral(state));
  const depositUsd = shortfall > 0 ? Math.ceil(shortfall * 100 - 1e-9) / 100 : 0;
  if (depositUsd > 0 && d.env.betPath === "C") {
    throw new ApiError(409, "NEEDS_FUNDING", `Fund your Before balance first: ${money(depositUsd)} USDC (one extra signature, once).`, { depositUsd });
  }

  // §4.4 check 2: Phoenix's liquidation estimate, shifted to the worst fill, must respect the bound.
  const direction: Direction = requote.direction === "up_first" ? "up" : "down";
  const p = snapshot.params;
  let sized = resize(snapshot, requote, wallet, builder, requote.underTheHood.lots);
  let open: Awaited<ReturnType<typeof d.trading.placeIsolatedMarketOrderEnhanced>> | null = null;
  let shifted: number | null = null;
  for (let attempt = 0; ; attempt++) {
    try {
      open = await d.trading.placeIsolatedMarketOrderEnhanced(sized.body);
    } catch (err) {
      phoenixRefusal(err);
    }
    const chk = phoenixLiqCheck({
      direction,
      estimate: open.estimatedLiquidationPriceUsd,
      mark: requote.mark,
      worstEntry: requote.underTheHood.worstEntry,
      size: sized.size,
      stake: stakeUsd,
      fee: p.feePerSide,
      maintenance: p.maintenance,
      bound: requote.underTheHood.liquidationBound,
    });
    shifted = chk.shifted;
    if (chk.ok) break;
    const lots = Math.floor(requote.underTheHood.lots * GUARDS.liqShrink ** (attempt + 1));
    if (attempt + 1 > GUARDS.liqRetries || lots < GUARDS.minLots) {
      await d.store.insertIncident({ kind: "liq_check_refused", betId: null, detail: { wallet, symbol, estimate: open.estimatedLiquidationPriceUsd, shifted }, at: new Date(now) });
      throw new ApiError(422, "UNSAFE_BET", "Can't place this bet safely right now.", { estimate: open.estimatedLiquidationPriceUsd, shifted });
    }
    sized = resize(snapshot, requote, wallet, builder, lots);
  }

  let deposit: Instruction[] = [];
  if (depositUsd > 0) {
    try {
      deposit = await d.deposits.buildDeposit(wallet, nativeFromUsd(depositUsd));
    } catch (err) {
      throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "Could not prepare the deposit into your Before balance. Try again shortly.", {
        reason: (err as Error).message,
      });
    }
  }

  const betId = randomUUID();
  const memo = betMemo(betId);
  let instructions: Instruction[];
  try {
    instructions = [...deposit, ...open.instructions.map(fromBuilderInstruction)];
  } catch (err) {
    throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `Phoenix returned an unusable instruction: ${(err as Error).message}`);
  }
  const prepared = await prepareUserTx(d, { wallet, instructions, memo });

  // Persist: quote row (ticket numbers + build facts) and the PENDING bet.
  const facts: BuildFacts = {
    blockhash: prepared.composed.blockhash,
    lastValidBlockHeight: prepared.composed.lastValidBlockHeight,
    lot: p.lot,
    feePerSide: p.feePerSide,
    p90Days: requote.timing.p90Days,
    getBackIfTarget: sized.outcomes.getBackIfTarget,
    getBackIfTargetAtLeast: sized.outcomes.getBackIfTargetAtLeast,
    getBackIfStop: sized.outcomes.getBackIfStop,
    feesAndFunding: sized.outcomes.feesAndFunding,
    chance: requote.chance,
  };
  const quoteId = `q_${betId}`;
  const stakeNative = BigInt(requote.stake.native);
  await d.store.insertQuote({
    id: quoteId,
    wallet,
    symbol,
    direction: requote.direction,
    upperTicks: requote.levels.upper.ticks,
    lowerTicks: requote.levels.lower.ticks,
    stakeNative,
    mark: requote.mark,
    p: requote.chance,
    lots: sized.lots,
    notional: sized.size * requote.mark,
    rWin: sized.outcomes.getBackIfTarget,
    rWinMin: sized.outcomes.getBackIfTargetAtLeast,
    rLose: sized.outcomes.getBackIfStop,
    cost: sized.outcomes.feesAndFunding,
    liqEst: open.estimatedLiquidationPriceUsd ?? requote.underTheHood.liquidationAtWorstFill,
    liqStress: requote.underTheHood.liquidationAfterStress,
    slExecTicks: sized.stopExecTicks,
    params: {
      quote: requote,
      build: facts,
      requestedQuoteId: input.quoteId,
      phoenixLiqEstimate: open.estimatedLiquidationPriceUsd,
      phoenixLiqShifted: shifted,
      depositUsd,
      tx: { bytes: prepared.composed.bytes, programs: prepared.programLabels, cuPrice: prepared.cuPriceMicroLamports },
    },
    canary,
    expiresAt: new Date(now + TTL.quoteMs),
    createdAt: new Date(now),
  });
  const bet: BetRecord = await d.store.insertBet({
    id: betId,
    wallet,
    symbol,
    direction: requote.direction,
    upperTicks: requote.levels.upper.ticks,
    lowerTicks: requote.levels.lower.ticks,
    tickUsd: p.tickUsd,
    stakeNative,
    lots: sized.lots,
    entryPrice: null,
    notional: sized.size * requote.mark,
    pEntry: requote.chance,
    quoteId,
    openSig: null,
    submitMode: null,
    subaccountIndex: null,
    phoenixPositionId: null,
    status: "PENDING",
    closeReason: null,
    closeSig: null,
    returnedNative: null,
    netPnl: null,
    fees: null,
    funding: null,
    builderFeeEst: requote.underTheHood.builderRevenue,
    setupRentLamports: null,
    isCanary: canary,
    isDemo: false,
    openedAt: null,
    settledAt: null,
    createdAt: new Date(now),
  });
  // D6 race: two builds for the same wallet and coin can both pass the check above. After the
  // insert each one looks again; a build that sees another live bet created no later than itself
  // steps back before its transaction is handed out (a same-millisecond tie retires both, never
  // neither).
  const rival = (await d.store.listBets({ wallet, symbol, includeCanary: true })).find(
    (b) => b.id !== bet.id && !isTerminal(b.status) && b.createdAt.getTime() <= bet.createdAt.getTime(),
  );
  if (rival) {
    await d.store.updateBet(bet.id, { status: "FAILED_OPEN" }, ["PENDING"]);
    await d.store.appendEvent({ betId, type: "d6_rejected", payload: { rival: rival.id } });
    throw new ApiError(409, "BET_EXISTS", `You already have a live ${symbol} bet. One bet per coin for now: try ETH or BTC, or cash out first.`);
  }
  await d.store.appendEvent({
    betId,
    type: "built",
    payload: { bytes: prepared.composed.bytes, depositUsd, lots: sized.lots, mark: requote.mark, phoenixLiqEstimate: open.estimatedLiquidationPriceUsd },
  });
  await track(d, "bet_build", { wallet, props: { symbol, direction: requote.direction, stake: stakeUsd, canary, deposit: depositUsd > 0 } });

  const quote: QuoteResponse = { quoteId: null, expiresAt: null, ...requote };
  return {
    betId,
    code: bet.code,
    tx: prepared.composed.base64,
    txBase64: prepared.composed.base64,
    submit: { path: `/api/bets/${betId}/submit`, modes: ["signature", "signedTx"] },
    describe: describeBet({ q: requote, sized: sized.outcomes, prepared, memo, depositUsd }),
    quote,
  };
}
