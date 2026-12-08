/**
 * Normalizes an `ExchangeMarketConfig` into the numbers PLAN §4 needs
 * (tick, lot, Lmax, m, taker fee, size caps). Pure; no I/O.
 */
import type { ExchangeMarketConfig, MarketStatus } from "./types";
import { marketUnits } from "./units";

/** MVP markets (PLAN §3 D7). */
export const MVP_SYMBOLS = ["SOL", "ETH", "BTC"] as const;
export type MvpSymbol = (typeof MVP_SYMBOLS)[number];

export const isMvpSymbol = (s: string): s is MvpSymbol => (MVP_SYMBOLS as readonly string[]).includes(s);

export interface MarketParams {
  symbol: string;
  status: MarketStatus;
  isolatedOnly: boolean;
  /** For Rise helpers (`priceUsdToTicksWithMarketParams`). */
  tickSize: number;
  baseLotsDecimals: number;
  /** USD per tick for 1 base unit (SOL 0.01). */
  tickUsd: number;
  /** Base units per lot (SOL 0.01). */
  lotSize: number;
  /** Tier-1 max leverage (SOL 25, ETH 25, BTC 40). */
  maxLeverage: number;
  /** Maintenance margin per $ notional = (riskFactors.maintenance / 100) / Lmax (SOL 0.02, BTC 0.0125). */
  maintenanceFraction: number;
  /** Taker fee as a fraction (0.00035). Builder fee is added by `@before/core`, not here. */
  takerFee: number;
  makerFee: number;
  tier1MaxSizeBaseLots: number;
  openInterestCapBaseLots: bigint;
  maxLiquidationSizeBaseLots: bigint;
  fundingIntervalSeconds: number;
  /** Funding cap as a fraction of notional per day, if published. */
  maxFundingPerDay: number | undefined;
}

export function toMarketParams(m: ExchangeMarketConfig): MarketParams {
  const tier1 = m.leverageTiers[0];
  if (!tier1) throw new Error(`Market ${m.symbol} has no leverage tiers`);
  const { tickUsd, lotSize } = marketUnits(m);
  const perDay = 86_400 / m.fundingIntervalSeconds;
  return {
    symbol: m.symbol,
    status: m.marketStatus,
    isolatedOnly: m.isolatedOnly,
    tickSize: m.tickSize,
    baseLotsDecimals: m.baseLotsDecimals,
    tickUsd,
    lotSize,
    maxLeverage: tier1.maxLeverage,
    maintenanceFraction: m.riskFactors.maintenance / 100 / tier1.maxLeverage,
    takerFee: m.takerFee,
    makerFee: m.makerFee,
    tier1MaxSizeBaseLots: tier1.maxSizeBaseLots,
    openInterestCapBaseLots: BigInt(m.openInterestCapBaseLots),
    maxLiquidationSizeBaseLots: BigInt(m.maxLiquidationSizeBaseLots),
    fundingIntervalSeconds: m.fundingIntervalSeconds,
    maxFundingPerDay:
      m.maxFundingRatePerIntervalPercentage === undefined
        ? undefined
        : (m.maxFundingRatePerIntervalPercentage / 100) * perDay,
  };
}
