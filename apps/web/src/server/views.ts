/**
 * Maps internal market snapshots to the public JSON contract (src/lib/api-types.ts).
 */
import type { Candle, MarketSummary, MarketsResponse } from "@/lib/api-types";
import type { MarketSnapshot } from "./markets";
import { STAKE_LIMITS } from "./markets";
import type { ApiCandle } from "./phoenix/types";

export function toMarketSummary(s: MarketSnapshot): MarketSummary {
  const p = s.params;
  const closes = s.stats.closes24h;
  const dayAgo = closes.length >= 25 ? closes[0] : undefined;
  return {
    symbol: p.symbol,
    status: p.status,
    tradable: s.tradable,
    mark: s.mark.price,
    markSlot: s.mark.slot,
    change24h: dayAgo ? Math.round(((s.mark.price - dayAgo) / dayAgo) * 1e6) / 1e6 : null,
    sparkline: [...s.stats.closes48h.slice(1), s.mark.price],
    high24h: s.stats.range24h ? Math.max(s.stats.range24h.high, s.mark.price) : null,
    low24h: s.stats.range24h ? Math.min(s.stats.range24h.low, s.mark.price) : null,
    tickUsd: p.tickUsd,
    lot: p.lot,
    tickSize: p.tickSize,
    baseLotsDecimals: p.baseLotsDecimals,
    niceStepUsd: p.niceStepUsd,
    maxLeverage: p.maxLeverage,
    maintenance: p.maintenance,
    fees: { taker: p.takerFee, builder: p.builderFee, perSide: p.feePerSide },
    tier1MaxLots: p.tier1MaxLots,
    oiCapLots: p.oiCapLots,
    openInterestLots: p.openInterestLots,
    isolatedOnly: p.isolatedOnly,
    sigmaDay: Math.round(s.stats.sigmaDay * 1e6) / 1e6,
    funding: {
      ratePct: s.stats.fundingRatePct,
      intervalSeconds: p.fundingIntervalSeconds,
      perDay: s.stats.fundingDay,
      max7dPerDay: s.stats.funding7dMaxDay,
      stressPerDay: s.stats.fundingStressDay,
      capPerIntervalPct: p.maxFundingRatePerIntervalPct,
    },
    stake: { min: STAKE_LIMITS.min, max: STAKE_LIMITS.max },
    statsUpdatedAt: new Date(s.stats.statsAt).toISOString(),
  };
}

export function toMarketsResponse(snaps: MarketSnapshot[], now: number): MarketsResponse {
  const ex = snaps[0]?.exchange;
  return {
    markets: snaps.map(toMarketSummary),
    exchange: {
      active: ex?.active ?? false,
      gated: ex?.gated ?? false,
      runningState: ex?.runningState ?? null,
      withdrawalsAvailable: ex?.withdrawalsAvailable ?? null,
    },
    updatedAt: new Date(now).toISOString(),
  };
}

export function toCandle(c: ApiCandle): Candle {
  return {
    time: Math.floor(c.time / 1000),
    open: c.markOpen ?? c.open,
    high: c.markHigh ?? c.high,
    low: c.markLow ?? c.low,
    close: c.markClose ?? c.close,
    volume: c.volume ?? null,
  };
}
