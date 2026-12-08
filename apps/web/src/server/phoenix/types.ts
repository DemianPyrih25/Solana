/**
 * Minimal Phoenix REST response types for the read-only endpoints the API layer uses.
 * Hand-written from packages/phoenix/openapi.json (components.schemas) and checked against
 * live responses on 2026-12-06. Deviations from the spec are noted inline.
 *
 * Integrator: once @before/phoenix exports generated types, replace these with re-exports.
 */

export type MarketStatus = "uninitialized" | "active" | "postOnly" | "paused" | "closed" | "tombstoned";

export interface ExchangeLeverageTier {
  maxLeverage: number;
  maxSizeBaseLots: number;
  limitOrderRiskFactor: number;
  limitOrderRiskFactorBps?: number | null;
}

export interface ExchangeRiskFactors {
  /** Percent, e.g. 50 = 50%. Maintenance per $ notional = (maintenance/100)/Lmax (PLAN §4.1). */
  maintenance: number;
  backstop: number;
  highRisk: number;
  upnl: number;
  upnlForWithdrawals: number;
  cancelOrder: number;
}

export interface MarketStatsSnapshot {
  slot: number;
  slotIndex: number;
  /** JsSafeU64 (string). */
  openInterestBaseLots: string;
  fundingStartIntervalTimestamp: string;
  cumulativeFundingRate: string;
}

/** `ExchangeMarketConfig` (GET /v1/view/exchange/markets). */
export interface ExchangeMarketConfig {
  symbol: string;
  assetId: number;
  marketStatus: MarketStatus;
  marketPubkey: string;
  splinePubkey: string;
  /** Quote lots per base lot per tick. tickUsd = tickSize · 10^(baseLotsDecimals − 6) (USDC quote lot = 1e-6). */
  tickSize: number;
  baseLotsDecimals: number;
  /** Spec says "percent", live value is a fraction (0.00035 = 3.5 bps). See normalizeFee(). */
  takerFee: number;
  makerFee: number;
  leverageTiers: ExchangeLeverageTier[];
  riskFactors: ExchangeRiskFactors;
  fundingIntervalSeconds: number;
  fundingPeriodSeconds: number;
  maxFundingRatePerInterval: number;
  maxFundingRatePerIntervalPercentage?: number;
  /** JsSafeU64 (string). */
  openInterestCapBaseLots: string;
  maxLiquidationSizeBaseLots: string;
  isolatedOnly: boolean;
  statsSnapshot?: MarketStatsSnapshot | null;
  displayName?: string | null;
}

export interface MarkPriceResponse {
  symbol: string;
  slot: number;
  slotIndex: number;
  markPrice?: { price: number; slot: number } | null;
}

/** `ApiCandle`. `time` is Unix milliseconds. Mark OHLC fields are optional in the spec. */
export interface ApiCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  markOpen?: number;
  markHigh?: number;
  markLow?: number;
  markClose?: number;
  volume?: number | null;
}

/** `FundingRatePoint`. Spec says ISO string; live API returns Unix seconds (number). Accept both. */
export interface FundingRatePoint {
  timestamp: number | string;
  /** Percent per funding interval, as a decimal string. */
  fundingRatePercentage: string;
}

export interface FundingRateHistoryResponse {
  marketId: number;
  symbol: string;
  rates: FundingRatePoint[];
}

export interface ExchangeStatusView {
  active: boolean;
  gated: boolean;
  runningState?: "unknown" | "active" | "maintenance" | "suspended";
  withdrawalsAvailable?: boolean;
}
