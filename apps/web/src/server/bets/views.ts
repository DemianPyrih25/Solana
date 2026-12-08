/**
 * Read models for the bet routes: My Bets cards (with live chance, cash-out and hold values,
 * §4.7, §5.2 F7), /proof rows, the public feed (privacy: 10 s delay, bucketed stake, truncated
 * wallet, §11.2) and /stats (§12).
 */
import { cashOut, DEFAULT_CONFIG, estimatedExitVwap, holdValue, liveChance, outcomes, type BetConfig, type Direction } from "@before/core";
import type { BookLevel } from "@before/phoenix";
import type { FeedItem, MarketSymbol, MyBetView, ProofBet, ProofResponse, StatsResponse } from "@/lib/api-types";
import { BET_PARAMS, FEED_DELAY_SECONDS } from "../config";
import { betConfig } from "../quote";
import { bothAmounts, levelsOf, question, statusLine, WHERE_IS_MY_MONEY } from "./copy";
import { isLive, isTerminal, priceOf, SETTLED_RESULT, usdFromNative, type BetQuoteRecord, type BetRecord } from "./model";
import { buildFactsOf, type WalletContext } from "./reconcile";
import { livePositionFacts } from "./settlement";

export const solscanTx = (sig: string | null): string | null => (sig ? `https://solscan.io/tx/${encodeURIComponent(sig)}` : null);

export const truncateWallet = (w: string): string => (w.length > 10 ? `${w.slice(0, 4)}…${w.slice(-4)}` : w);

/** Feed privacy buckets (§11.2). */
export function stakeBucket(usd: number): string {
  if (usd < 5) return "<$5";
  if (usd <= 10) return "$5–10";
  if (usd <= 25) return "$10–25";
  if (usd <= 50) return "$25–50";
  return "$50–100";
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** Walks one side of the book for `qty` base units: VWAP and the worst price touched. Null if too thin. */
export function walkBook(levels: readonly BookLevel[], qty: number): { vwap: number; worst: number } | null {
  if (!(qty > 0)) return null;
  let left = qty;
  let cost = 0;
  let worst = NaN;
  for (const [px, size] of levels) {
    if (!(px > 0) || !(size > 0)) continue;
    const take = Math.min(left, size);
    cost += take * px;
    left -= take;
    worst = px;
    if (left <= 1e-12) return { vwap: cost / qty, worst };
  }
  return null;
}

export interface LiveValuation {
  mark: number;
  liveChance: number;
  progress: number;
  cashOutValue: number | null;
  holdValue: number | null;
  fundingSoFar: number | null;
  exitVwap: number;
  exitWorst: number;
}

/** Live numbers for an open bet (§4.7): V from isolated collateral + book walk; Hold from core. */
export async function liveValuation(ctx: WalletContext, bet: BetRecord, quote: BetQuoteRecord | null): Promise<LiveValuation | null> {
  const snap = await ctx.snapshot(bet.symbol);
  const U = priceOf(bet.upperTicks, bet.tickUsd);
  const L = priceOf(bet.lowerTicks, bet.tickUsd);
  const direction: Direction = bet.direction === "up_first" ? "up" : "down";
  const mark = snap.mark.price;
  const chance = liveChance(mark, U, L, direction);
  const progress = Math.min(1, Math.max(0, (mark - L) / (U - L)));
  const facts = buildFactsOf(quote);
  const lot = facts.lot ?? snap.params.lot;
  const live = livePositionFacts(await ctx.traderState(), bet.subaccountIndex, bet.symbol);
  // The size Phoenix holds now (smaller after a partial liquidation / ADL); else the bet's lots.
  const liveLots = live && Number.isFinite(live.baseLots) && live.baseLots !== 0 ? Math.abs(live.baseLots) : null;
  const size = (liveLots ?? bet.lots) * lot;
  const fee = snap.params.feePerSide;
  const stake = Number(bet.stakeNative) / 1e6;

  let exit = { vwap: estimatedExitVwap(direction, mark), worst: estimatedExitVwap(direction, mark) };
  try {
    const book = await ctx.d.trading.orderbook(bet.symbol);
    const walked = walkBook(direction === "up" ? book.bids : book.asks, size);
    if (walked) exit = walked;
  } catch {
    /* book unavailable: mark ∓ display slippage */
  }

  const fill = bet.entryPrice ?? (quote?.mark ?? mark);
  const V =
    live && live.collateral !== null
      ? cashOut({ direction, collateral: live.collateral, unsettledFunding: live.unsettledFundingOwed ?? 0, size, fillPrice: fill, exitVwap: exit.vwap, fee })
      : null;
  const fundingSoFar = live ? fundingPaidSoFar({ stake, size, fillPrice: fill, fee, collateral: live.collateral, unsettledOwed: live.unsettledFundingOwed, sizeIntact: liveLots === bet.lots }) : null;
  let hold: number | null = null;
  try {
    hold = holdValue({
      direction,
      mark,
      upper: U,
      lower: L,
      stake,
      size,
      fillPrice: fill,
      fee,
      fundingPerDay: snap.stats.fundingDay,
      sigma: snap.stats.sigmaDay,
      fundingSoFar: fundingSoFar ?? 0,
      config: betConfig(snap),
    }).value;
  } catch {
    hold = null;
  }
  return {
    mark,
    liveChance: r4(chance),
    progress: r4(progress),
    cashOutValue: V === null ? null : r2(Math.max(0, V)),
    holdValue: hold === null ? null : r2(Math.max(0, hold)),
    fundingSoFar: fundingSoFar === null ? null : r2(fundingSoFar),
    exitVwap: exit.vwap,
    exitWorst: exit.worst,
  };
}

/**
 * Funding paid or owed so far (positive = cost, §4.7): what already left the isolated collateral
 * beyond the open fee (settled funding) plus what is still owed. Hold must deduct the same total
 * that V sees, or V − Hold drifts by the settled funding once Phoenix settles it into collateral.
 * Falls back to the unsettled part when the collateral is unknown or the size changed (then the
 * collateral also moved for other reasons).
 */
export function fundingPaidSoFar(i: {
  stake: number;
  size: number;
  fillPrice: number;
  fee: number;
  collateral: number | null;
  unsettledOwed: number | null;
  sizeIntact: boolean;
}): number | null {
  const owed = i.unsettledOwed;
  if (i.collateral === null || !i.sizeIntact) return owed;
  const settled = i.stake - i.fee * i.size * i.fillPrice - i.collateral;
  return settled + (owed ?? 0);
}

/** Display config for get-back amounts (§4.5): the server's slippage and TP band. */
const DISPLAY_CONFIG: BetConfig = { ...DEFAULT_CONFIG, tpSlippage: BET_PARAMS.sTp, slSlippage: BET_PARAMS.sSl, tpBand: BET_PARAMS.tpBand };

interface StoredQuoteInputs {
  quote?: { underTheHood?: { fundingPerDay?: unknown }; timing?: { meanIfUpDays?: unknown; meanIfDownDays?: unknown } };
}

/**
 * Get-back amounts recomputed at the ACTUAL fill and size (§4.5: "The success card recomputes
 * everything at the actual fill"), with the spot funding and hitting times stored at bet time.
 * Null when the fill is unknown or the stored quote lacks an input (callers keep the ticket
 * numbers then).
 */
export function getBackAtFill(bet: BetRecord, quote: BetQuoteRecord | null): { ifTarget: number; ifTargetAtLeast: number; ifStop: number } | null {
  if (bet.entryPrice === null || !(bet.entryPrice > 0) || !(bet.lots > 0) || !quote) return null;
  const facts = buildFactsOf(quote);
  const q = (quote.params as StoredQuoteInputs).quote;
  const phi = q?.underTheHood?.fundingPerDay;
  const tUp = q?.timing?.meanIfUpDays;
  const tDown = q?.timing?.meanIfDownDays;
  if (typeof facts.lot !== "number" || typeof facts.feePerSide !== "number" || typeof phi !== "number" || typeof tUp !== "number" || typeof tDown !== "number") return null;
  const out = outcomes({
    direction: bet.direction === "up_first" ? "up" : "down",
    upper: priceOf(bet.upperTicks, bet.tickUsd),
    lower: priceOf(bet.lowerTicks, bet.tickUsd),
    stake: Number(bet.stakeNative) / 1e6,
    size: bet.lots * facts.lot,
    fillPrice: bet.entryPrice,
    fee: facts.feePerSide,
    fundingPerDay: phi,
    meanIfUp: tUp,
    meanIfDown: tDown,
    chance: bet.pEntry ?? quote.p,
    tick: bet.tickUsd,
    config: DISPLAY_CONFIG,
  });
  return { ifTarget: out.getBackIfTarget, ifTargetAtLeast: out.getBackIfTargetMin, ifStop: out.getBackIfStop };
}

export function toMyBetView(bet: BetRecord, quote: BetQuoteRecord | null, live: LiveValuation | null, now: number): MyBetView {
  const U = priceOf(bet.upperTicks, bet.tickUsd);
  const L = priceOf(bet.lowerTicks, bet.tickUsd);
  const { target, stop } = levelsOf(bet.direction, U, L);
  const stake = Number(bet.stakeNative) / 1e6;
  const facts = buildFactsOf(quote);
  const atFill = getBackAtFill(bet, quote);
  const ifTarget = atFill?.ifTarget ?? facts.getBackIfTarget ?? quote?.rWin ?? 0;
  const ifTargetAtLeast = atFill?.ifTargetAtLeast ?? facts.getBackIfTargetAtLeast;
  const ifStop = atFill?.ifStop ?? facts.getBackIfStop ?? quote?.rLose ?? 0;
  const returned = usdFromNative(bet.returnedNative);
  const settled = isTerminal(bet.status);
  const openDays = bet.openedAt ? (now - bet.openedAt.getTime()) / 86_400_000 : null;
  const view: MyBetView = {
    id: bet.id,
    code: bet.code,
    symbol: bet.symbol as MarketSymbol,
    direction: bet.direction === "up_first" ? "up" : "down",
    directionCode: bet.direction,
    question: question(bet.symbol, bet.direction, U, L),
    upper: U,
    lower: L,
    target,
    stop,
    stake,
    entryPrice: bet.entryPrice,
    chanceAtEntry: bet.pEntry ?? quote?.p ?? 0,
    status: bet.status,
    statusLine: statusLine({
      status: bet.status,
      direction: bet.direction,
      upper: U,
      lower: L,
      stake,
      returned,
      openDays,
      fundingSoFar: live?.fundingSoFar ?? null,
    }),
    settled,
    openedAt: (bet.openedAt ?? bet.createdAt).toISOString(),
    createdAt: bet.createdAt.toISOString(),
    settledAt: bet.settledAt ? bet.settledAt.toISOString() : null,
    getBackIfTarget: r2(ifTarget),
    getBackIfTargetAtLeast: ifTargetAtLeast !== undefined ? r2(ifTargetAtLeast) : null,
    getBackIfStop: r2(ifStop),
    summary: bothAmounts(bet.direction, U, L, ifTarget, ifStop),
    canCashOut: isLive(bet.status) && bet.status !== "MARKET_HALTED" && bet.subaccountIndex !== null && bet.closeSig === null,
    canCollect: bet.status === "TRIGGER_STUCK" && bet.closeSig === null,
    openSig: bet.openSig,
    closeSig: bet.closeSig,
    openUrl: solscanTx(bet.openSig),
    closeUrl: solscanTx(bet.closeSig),
    isCanary: bet.isCanary,
  };
  if (live) {
    view.mark = live.mark;
    view.liveChance = live.liveChance;
    view.progress = live.progress;
    if (live.cashOutValue !== null) view.cashOutValue = live.cashOutValue;
    if (live.holdValue !== null) view.holdValue = live.holdValue;
    if (live.fundingSoFar !== null) view.fundingSoFar = live.fundingSoFar;
  }
  if (settled && returned !== null) {
    view.returned = r2(returned);
    view.result = r2(returned - stake);
  }
  if (settled && bet.status !== "FAILED_OPEN") view.whereIsMyMoney = WHERE_IS_MY_MONEY;
  return view;
}

/** Never-signed builds are noise on My Bets: hide FAILED_OPEN bets that never had a signature. */
export const visibleToOwner = (b: BetRecord): boolean => !(b.status === "FAILED_OPEN" && b.openSig === null);

/** Real bets = confirmed on chain (opened_at set), never demo rows. */
/**
 * What /proof may show (item 7): real bets only, confirmed on mainnet with an open signature to
 * link on Solscan. Demo rows (seeded or local) never qualify, whatever the store query returned;
 * canary bets stay in and are labelled "canary" by the page.
 */
export function proofBets(bets: readonly BetRecord[]): BetRecord[] {
  return bets.filter((b) => !b.isDemo && b.openedAt !== null && typeof b.openSig === "string" && b.openSig.length > 0);
}

export function toProofBet(b: BetRecord): ProofBet {
  const U = priceOf(b.upperTicks, b.tickUsd);
  const L = priceOf(b.lowerTicks, b.tickUsd);
  const returned = usdFromNative(b.returnedNative);
  return {
    code: b.code,
    symbol: b.symbol as MarketSymbol,
    direction: b.direction,
    upper: U,
    lower: L,
    stake: Number(b.stakeNative) / 1e6,
    status: b.status,
    isCanary: b.isCanary,
    wallet: truncateWallet(b.wallet),
    openSig: b.openSig,
    closeSig: b.closeSig,
    openUrl: solscanTx(b.openSig),
    closeUrl: solscanTx(b.closeSig),
    returned: returned === null ? null : r2(returned),
    openedAt: b.openedAt ? b.openedAt.toISOString() : null,
    settledAt: b.settledAt ? b.settledAt.toISOString() : null,
    chanceAtEntry: b.pEntry,
  };
}

export function proofCounts(bets: readonly BetRecord[]): ProofResponse["counts"] {
  const real = bets.filter((b) => !b.isCanary);
  const settledWallets = new Set(real.filter((b) => SETTLED_RESULT.has(b.status)).map((b) => b.wallet));
  return {
    total: bets.length,
    open: bets.filter((b) => isLive(b.status)).length,
    won: bets.filter((b) => b.status === "WON").length,
    lostStop: bets.filter((b) => b.status === "LOST_STOP").length,
    cashedOut: bets.filter((b) => b.status === "CASHED_OUT").length,
    liquidated: bets.filter((b) => b.status === "LOST_LIQUIDATED").length,
    canary: bets.filter((b) => b.isCanary).length,
    distinctWallets: new Set(real.map((b) => b.wallet)).size,
    distinctSettledWallets: settledWallets.size,
  };
}

export function toFeedItems(bets: readonly BetRecord[], now: number, limit = 20): FeedItem[] {
  const cutoff = now - FEED_DELAY_SECONDS * 1000;
  return bets
    .filter((b) => b.openedAt !== null && b.openedAt.getTime() <= cutoff)
    .sort((a, b) => b.openedAt!.getTime() - a.openedAt!.getTime())
    .slice(0, limit)
    .map((b) => ({
      code: b.code,
      symbol: b.symbol as MarketSymbol,
      direction: b.direction,
      upper: priceOf(b.upperTicks, b.tickUsd),
      lower: priceOf(b.lowerTicks, b.tickUsd),
      chanceAtEntry: b.pEntry ?? 0,
      stakeBucket: stakeBucket(Number(b.stakeNative) / 1e6),
      wallet: truncateWallet(b.wallet),
      status: b.status,
      isCanary: b.isCanary,
      openedAt: b.openedAt!.toISOString(),
    }));
}

export function toStats(bets: readonly BetRecord[], now: number): Omit<StatsResponse, "medianSecondsVisitToConfirmed"> {
  const onChain = bets.filter((b) => b.openedAt !== null);
  const real = onChain.filter((b) => !b.isCanary);
  const byStatus: StatsResponse["byStatus"] = {};
  for (const b of onChain) byStatus[b.status] = (byStatus[b.status] ?? 0) + 1;
  return {
    realBets: real.length,
    distinctWallets: new Set(real.map((b) => b.wallet)).size,
    settled: onChain.filter((b) => SETTLED_RESULT.has(b.status)).length,
    settledCanary: onChain.filter((b) => b.isCanary && SETTLED_RESULT.has(b.status)).length,
    distinctSettledWallets: new Set(real.filter((b) => SETTLED_RESULT.has(b.status)).map((b) => b.wallet)).size,
    liquidations: onChain.filter((b) => b.status === "LOST_LIQUIDATED").length,
    open: onChain.filter((b) => isLive(b.status)).length,
    notionalVolumeUsd: r2(onChain.reduce((s, b) => s + (b.notional ?? 0), 0)),
    builderFeesEstUsd: r4(onChain.reduce((s, b) => s + (b.builderFeeEst ?? 0), 0)),
    byStatus,
    updatedAt: new Date(now).toISOString(),
  };
}
