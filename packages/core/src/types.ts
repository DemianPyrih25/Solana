/**
 * Shared types and default configuration (PLAN §4.1).
 *
 * Units: prices in USD, sizes in base units (SOL, ETH, BTC), stake in USDC, rates as plain
 * fractions (0.0003 = 0.03 %), time in days. Floats are for display; integers on-chain.
 */

/** "up" = up first = long (TP at U, SL at L). "down" = down first = short (TP at L, SL at U). */
export type Direction = "up" | "down";

/** Static per-market parameters, from `GET /v1/view/exchange/markets` (§4.1). */
export interface MarketParams {
  readonly symbol: string;
  /** Base lot size in base units (SOL 0.01, ETH 0.001, BTC 0.0001). */
  readonly lot: number;
  /** Tick size in USD (SOL 0.01, ETH 0.1, BTC 1). */
  readonly tick: number;
  /** Maintenance margin per $ notional, m = (maintenance/100)/Lmax (SOL/ETH 0.02, BTC 0.0125). */
  readonly maintenance: number;
  /** Tier-1 max leverage, Lmax (SOL/ETH 25, BTC 40). */
  readonly maxLeverage: number;
  /** Taker fee per side (0.00035). The builder fee is added from {@link BetConfig}. */
  readonly takerFee: number;
  /** Tier-1 `maxSizeBaseLots`, if known (§4.3.7). */
  readonly maxSizeLots?: number;
  /** Remaining room under `openInterestCapBaseLots`, if known (§4.3.7). */
  readonly oiRoomLots?: number;
}

/** Live market state that changes between quotes (§4.1). */
export interface MarketState {
  /** Current mark price P0. */
  readonly mark: number;
  /** Daily volatility σ (fraction per √day). */
  readonly sigma: number;
  /** Spot funding φ paid by longs, fraction of notional per day (negative = shorts pay). */
  readonly fundingPerDay: number;
  /** Max |φ| over the last 7 days, fraction per day (stress input for φ_s). */
  readonly funding7dMaxPerDay: number;
}

/** Product configuration (§4.1, Appendix A constants). */
export interface BetConfig {
  /** Builder fee per side (5 bps, D8). f = takerFee + builderFee. */
  readonly builderFee: number;
  /** δ: gap buffer beyond the stop (1 %). */
  readonly gapBuffer: number;
  /** ε: max entry slippage (0.3 %). */
  readonly entrySlippage: number;
  /** s_tp: expected TP exit slippage for display (2 bps). */
  readonly tpSlippage: number;
  /** s_sl: expected SL exit slippage for display (5 bps). */
  readonly slSlippage: number;
  /** Floor for the stressed funding rate φ_s (0.1 %/day). */
  readonly fundingFloorPerDay: number;
  /** SL execution band beyond the stop before the bankruptcy clamp (5 %). */
  readonly slBand: number;
  /** TP execution band (0.5 %). */
  readonly tpBand: number;
}

/** Appendix A constants (TAKER is per market; see {@link REFERENCE_MARKETS}). */
export const DEFAULT_CONFIG: BetConfig = Object.freeze({
  builderFee: 0.0005,
  gapBuffer: 0.01,
  entrySlippage: 0.003,
  tpSlippage: 0.0002,
  slSlippage: 0.0005,
  fundingFloorPerDay: 0.001,
  slBand: 0.05,
  tpBand: 0.005,
});

/**
 * Market parameters as read live on 2026-12-06 (§4.1). For tests, docs and offline
 * simulation only: production code reads them from Phoenix and passes them in.
 */
export const REFERENCE_MARKETS = Object.freeze({
  SOL: Object.freeze({ symbol: "SOL", lot: 0.01, tick: 0.01, maintenance: 0.02, maxLeverage: 25, takerFee: 0.00035 }),
  ETH: Object.freeze({ symbol: "ETH", lot: 0.001, tick: 0.1, maintenance: 0.02, maxLeverage: 25, takerFee: 0.00035 }),
  BTC: Object.freeze({ symbol: "BTC", lot: 0.0001, tick: 1, maintenance: 0.0125, maxLeverage: 40, takerFee: 0.00035 }),
} satisfies Record<string, MarketParams>);

/** Fee per side f = taker + builder (§4.1). Same summation order as Appendix A. */
export function feePerSide(market: MarketParams, config: BetConfig = DEFAULT_CONFIG): number {
  return market.takerFee + config.builderFee;
}

/** Maintenance margin per $ notional from Phoenix risk factors: m = (maintenance/100)/Lmax (§4.1). */
export function maintenanceFromRiskFactor(maintenanceRiskFactor: number, maxLeverage: number): number {
  return maintenanceRiskFactor / 100 / maxLeverage;
}

/** Stressed funding φ_s = max(|φ|, max |φ| over 7 d, floor) (§4.1). Applied to both directions. */
export function stressedFunding(state: MarketState, config: BetConfig = DEFAULT_CONFIG): number {
  return Math.max(Math.abs(state.fundingPerDay), Math.abs(state.funding7dMaxPerDay), config.fundingFloorPerDay);
}

/**
 * Funding per day from Phoenix `fundingRatePercentage` (percent per `fundingIntervalSeconds`)
 * (§4.1: φ = rate/100 × 24 for hourly intervals).
 */
export function fundingPerDayFromRate(ratePercentPerInterval: number, intervalSeconds = 3600): number {
  return (ratePercentPerInterval / 100) * (86_400 / intervalSeconds);
}
