/**
 * Maps the server's JSON contract (src/lib/api-types.ts, produced by src/server) to the view
 * shapes the components read (./types.ts). Pure functions; the only place the two meet.
 */
import type * as S from "../api-types";
import type {
  BetStatus,
  Candle,
  CandlesResponse,
  Direction,
  GeoResponse,
  GuardLevel,
  MarketSummary,
  MarketsResponse,
  ProofResponse,
  ProofRow,
  Quote,
  QuoteRequest,
  Timeframe,
} from "./types";

const NAMES: Readonly<Record<string, string>> = { SOL: "Solana", ETH: "Ethereum", BTC: "Bitcoin" };

export const toServerDirection = (d: Direction): S.BetDirection => (d === "up" ? "up_first" : "down_first");
export const fromServerDirection = (d: S.BetDirection): Direction => (d === "up_first" ? "up" : "down");

export function toQuoteRequestBody(req: QuoteRequest): S.QuoteRequestBody {
  return {
    symbol: req.symbol,
    direction: toServerDirection(req.direction),
    upper: req.upper,
    lower: req.lower,
    stake: req.stake,
    ...(req.wallet ? { wallet: req.wallet } : {}),
  };
}

export function adaptGeo(g: S.GeoResponse): GeoResponse {
  return { country: g.country, allowed: g.allowed, ...(g.reason ? { reason: g.reason } : {}) };
}

export function adaptMarket(m: S.MarketSummary): MarketSummary {
  return {
    symbol: m.symbol,
    name: NAMES[m.symbol] ?? m.symbol,
    mark: m.mark,
    change24h: m.change24h ?? 0,
    status: m.tradable && m.status === "active" ? "active" : "paused",
    tick: m.tickUsd,
    lot: m.lot,
    niceStep: m.niceStepUsd,
    closes: m.sparkline,
    ...(m.high24h != null ? { high24h: m.high24h } : {}),
    ...(m.low24h != null ? { low24h: m.low24h } : {}),
  };
}

export function adaptMarkets(r: S.MarketsResponse): MarketsResponse {
  return { markets: r.markets.map(adaptMarket), asOf: r.updatedAt };
}

export function adaptCandles(r: S.CandlesResponse, timeframe: Timeframe): CandlesResponse {
  const candles: Candle[] = r.candles.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close }));
  return { symbol: r.symbol, timeframe, candles };
}

/** Tick size in USD recovered from a snapped level (price = ticks × tick); 0.01, 0.1, 1 … */
function tickOf(level: S.QuoteLevel): number {
  return level.ticks > 0 ? Number((level.price / level.ticks).toPrecision(6)) : Number.NaN;
}

/** One ticket-level guard: unbypassed blocks first, then warnings (§4.3). */
function guardOf(q: S.QuoteResponse): { level: GuardLevel; message?: string } {
  const live = q.guards.issues.filter((i) => !i.bypassed);
  const blocks = live.filter((i) => i.severity === "block");
  const warns = live.filter((i) => i.severity === "warn");
  if (!q.bettable || blocks.length > 0) {
    const message = blocks.map((i) => i.message).join(" ");
    return { level: "block", ...(message ? { message } : {}) };
  }
  if (warns.length > 0) return { level: "warn", message: warns.map((i) => i.message).join(" ") };
  return { level: "ok" };
}

export function adaptQuote(q: S.QuoteResponse): Quote {
  const h = q.underTheHood;
  return {
    quoteId: q.quoteId,
    expiresAt: q.expiresAt,
    symbol: q.symbol,
    direction: fromServerDirection(q.direction),
    upper: q.levels.upper.price,
    lower: q.levels.lower.price,
    stake: q.stake.usd,
    mark: q.mark,
    tick: tickOf(q.levels.upper),
    chance: q.chance,
    distanceUp: q.levels.upper.distance,
    distanceDown: q.levels.lower.distance,
    timing: {
      mean: q.timing.meanDays,
      median: q.timing.medianDays,
      p90: q.timing.p90Days,
      within1d: q.timing.within1Day,
      within7d: 1 - q.timing.over7Days,
    },
    outcomes: {
      getBackIfTarget: q.outcomes.getBackIfTarget,
      getBackIfTargetMin: q.outcomes.getBackIfTargetAtLeast,
      getBackIfStop: q.outcomes.getBackIfStop,
      worstCase: 0,
      cost: q.outcomes.feesAndFunding,
      fees: h.fees,
      funding: h.estFunding,
      win: h.toWin,
      loss: h.atRisk,
      pi: h.centsPerDollar / 100,
      notional: h.notional,
      leverage: h.leverage,
    },
    sizing: {
      size: h.size,
      lots: h.lots,
      liqAtEntry: h.liquidationAtWorstFill,
      liqAfterFunding: h.liquidationAfterStress,
      liqBound: h.liquidationBound,
      bankruptcy: h.bankruptcy,
      stopExecution: h.stopExecutionPrice,
      stressedFundingPerDay: h.fundingStressPerDay,
    },
    network: { firstBetSetupSol: q.costs.firstBetSetupSol, setupRefundable: q.costs.setupRefundable, txFeeSol: null, txFeeUsd: null },
    withdrawFeeUsd: q.costs.withdrawFeeUsd,
    guard: guardOf(q),
    canary: q.canary,
  };
}

export function adaptProofBet(b: S.ProofBet): ProofRow {
  return {
    id: b.code,
    symbol: b.symbol,
    direction: fromServerDirection(b.direction),
    upper: b.upper,
    lower: b.lower,
    stake: b.stake,
    wallet: b.wallet,
    status: b.status as BetStatus,
    openedAt: b.openedAt ?? "",
    settledAt: b.settledAt,
    result: b.returned != null ? b.returned - b.stake : null,
    openSig: b.openSig,
    closeSig: b.closeSig,
    isCanary: b.isCanary,
    code: b.code,
    chanceAtEntry: b.chanceAtEntry ?? null,
    returned: b.returned,
    ...(b.isDemo ? { isDemo: true } : {}),
  };
}

export function adaptProof(r: S.ProofResponse): ProofResponse {
  const c = r.counts;
  return {
    rows: r.bets.map(adaptProofBet),
    counts: {
      bets: c.total,
      wallets: c.distinctWallets,
      settled: c.won + c.lostStop + c.cashedOut + c.liquidated,
      liquidations: c.liquidated,
      canary: c.canary,
      open: c.open,
      won: c.won,
      lostStop: c.lostStop,
      cashedOut: c.cashedOut,
      settledWallets: c.distinctSettledWallets,
    },
    asOf: r.updatedAt,
  };
}

/** Feed rows are privacy-bucketed (§11.2): stake shown as its bucket, no transaction link. */
export function adaptFeedItem(f: S.FeedItem): ProofRow {
  return {
    id: f.code,
    symbol: f.symbol,
    direction: fromServerDirection(f.direction),
    upper: f.upper,
    lower: f.lower,
    stake: Number.NaN,
    stakeLabel: f.stakeBucket,
    wallet: f.wallet,
    status: f.status as BetStatus,
    openedAt: f.openedAt,
    settledAt: null,
    result: null,
    openSig: null,
    closeSig: null,
    isCanary: f.isCanary,
  };
}

/** Landing strip: rows from /api/feed, totals from /api/proof (the feed carries no counts). */
export function adaptFeed(feed: S.FeedResponse, proof: S.ProofResponse): ProofResponse {
  return { rows: feed.items.map(adaptFeedItem), counts: adaptProof(proof).counts, asOf: feed.updatedAt };
}
