/**
 * Wire types for the PUBLIC Phoenix REST endpoints Before reads.
 *
 * Handwritten from ../openapi.json (vendored 2026-12-06) and checked against live
 * responses recorded in ../test/fixtures. Where the live API differs from the spec,
 * the type follows the live API and says so in a `LIVE:` note. Only the fields Before
 * uses are typed precisely; everything else is still present at runtime.
 *
 * Conventions on the wire:
 *  - Market symbols are bare tickers: "SOL", "ETH", "BTC" ("SOL-PERP" returns 404).
 *  - u64/i64 quantities (`JsSafeU64` / `JsSafeI64`) are decimal strings.
 *  - Money/size amounts on positions are decimal strings in USD / base units.
 */

/** u64 serialized as a decimal string (OpenAPI `JsSafeU64`). */
export type JsSafeU64 = string;
/** i64 serialized as a decimal string (OpenAPI `JsSafeI64`). */
export type JsSafeI64 = string;
/** Decimal number serialized as a string, e.g. "61.03". */
export type DecimalString = string;

// ---------------------------------------------------------------------------
// Exchange / markets: GET /v1/view/exchange/markets, /v1/view/exchange/market/{symbol}
// ---------------------------------------------------------------------------

export type MarketStatus = "uninitialized" | "active" | "postOnly" | "paused" | "closed" | "tombstoned";

export interface ExchangeLeverageTier {
  maxLeverage: number;
  maxSizeBaseLots: number;
  /** Percent, e.g. 100 = 100%. */
  limitOrderRiskFactor: number;
  limitOrderRiskFactorBps?: number | null;
}

/** Risk factors as percentages (e.g. maintenance 50 = 50% of initial margin). */
export interface ExchangeRiskFactors {
  maintenance: number;
  backstop: number;
  highRisk: number;
  upnl: number;
  upnlForWithdrawals: number;
  cancelOrder: number;
  maintenanceBps?: number | null;
  backstopBps?: number | null;
  highRiskBps?: number | null;
  upnlBps?: number | null;
  upnlForWithdrawalsBps?: number | null;
  cancelOrderBps?: number | null;
}

export interface MarketStatsSnapshot {
  slot: number;
  slotIndex: number;
  openInterestBaseLots: JsSafeU64;
  /** Unix seconds. */
  fundingStartIntervalTimestamp: JsSafeU64;
  cumulativeFundingRate: JsSafeI64;
}

export interface MarketPublicMetadata {
  name?: string | null;
  description?: string | null;
  assetClass?: string | null;
  classifications?: string[];
  logoUri?: string | null;
  displayColor?: string | null;
  coinGeckoId?: string | null;
  circulatingSupply?: number | null;
}

export interface ExchangeMarketConfig {
  symbol: string;
  assetId: number;
  marketStatus: MarketStatus;
  marketPubkey: string;
  splinePubkey: string;
  /** Quote lots (1e-6 USDC) per base lot per tick. See `marketUnits()`. */
  tickSize: number;
  /** One base lot = 10^-baseLotsDecimals base units. */
  baseLotsDecimals: number;
  /**
   * Taker fee as a FRACTION of notional (0.00035 = 3.5 bps).
   * LIVE: the spec says "(percent)", but the value only makes sense as a fraction (PLAN §4.1 f).
   */
  takerFee: number;
  /** Same unit as `takerFee`. */
  makerFee: number;
  leverageTiers: ExchangeLeverageTier[];
  riskFactors: ExchangeRiskFactors;
  fundingIntervalSeconds: number;
  fundingPeriodSeconds: number;
  maxFundingRatePerInterval: number;
  /** Percent of notional per funding interval. */
  maxFundingRatePerIntervalPercentage?: number;
  openInterestCapBaseLots: JsSafeU64;
  maxLiquidationSizeBaseLots: JsSafeU64;
  isolatedOnly: boolean;
  displayName?: string | null;
  metadata?: MarketPublicMetadata | null;
  statsSnapshot?: MarketStatsSnapshot | null;
  commodityMetadata?: unknown;
}

/** GET /v1/view/exchange/status */
export interface ExchangeStatusView {
  active: boolean;
  gated: boolean;
  runningState?: "unknown" | "active" | "maintenance" | "suspended";
  withdrawalsAvailable?: boolean;
}

// ---------------------------------------------------------------------------
// Prices and stats
// ---------------------------------------------------------------------------

/** GET /v1/market/{symbol}/mark-price */
export interface MarkPriceResponse {
  symbol: string;
  slot: number;
  slotIndex: number;
  markPrice?: { price: number; slot: number } | null;
}

/** GET /v1/market/{symbol}/stats/latest (snake_case on the wire). */
export interface LatestMarketStatsResponse {
  symbol: string;
  /** Unix milliseconds as a decimal string. */
  timestamp_ms: JsSafeU64;
  mark_price: number;
  oracle_price: number;
  prev_day_mark_price: number;
  open_interest: number;
  day_volume_usd: number;
  day_volume_base: number;
  current_funding_rate: number;
  eight_hour_funding_rate: number;
  annualized_funding_rate: number;
  circulating_supply?: number | null;
  market_cap?: number | null;
}

/** Timeframes accepted by /v1/market/{symbol}/stats (per the spec). */
export type StatsTimeframe = "1s" | "5s" | "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "1d";

export interface MarketStatsPoint {
  /** ISO 8601. */
  timestamp: string;
  mark_price: number;
  spot_price: number;
  open_interest: number;
  slot: number;
  total_maker_fees?: number | null;
  total_taker_fees?: number | null;
}

/** GET /v1/market/{symbol}/stats */
export interface MarketStatsHistoryResponse {
  market_id: number;
  symbol: string;
  timeframe?: string | null;
  stats: MarketStatsPoint[];
}

// ---------------------------------------------------------------------------
// Candles: GET /v1/candles/{symbol}
// ---------------------------------------------------------------------------

/**
 * Timeframes accepted by /v1/candles (verified live 2026-12-06: these return 200,
 * everything else tried — 15s, 3m, 2h, 6h, 8h, 12h, 3d, 1w, 1M, 1H, 60 — returns
 * 400 "Invalid timeframe"). "1s" and "5s" are accepted but returned [] for SOL.
 */
export const CANDLE_TIMEFRAMES = ["1s", "5s", "1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const;
export type CandleTimeframe = (typeof CANDLE_TIMEFRAMES)[number];

/**
 * One candle. LIVE: returned oldest-first; the last candle is the current (partial) one.
 * `open/high/low/close` are trade prices; `mark*` are mark prices (Before uses mark).
 */
export interface ApiCandle {
  /** Candle open time, Unix milliseconds (UTC). */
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
  volumeQuote?: number | null;
  tradeCount?: number | null;
  externalSource?: string | null;
}

// ---------------------------------------------------------------------------
// Orderbook: GET /v1/view/orderbook/{symbol}
// ---------------------------------------------------------------------------

/** `[priceUsd, sizeBaseUnits]` */
export type BookLevel = [price: number, size: number];

export interface OrderbookView {
  symbol: string;
  slot: number;
  /** Best bid first. */
  bids: BookLevel[];
  /** Best ask first. */
  asks: BookLevel[];
  mid?: number | null;
  splines?: unknown[] | null;
}

// ---------------------------------------------------------------------------
// Funding
// ---------------------------------------------------------------------------

export interface FundingRatePoint {
  /**
   * Interval start. LIVE: Unix SECONDS as a number (the spec says an ISO string).
   * Use `toEpochMs()` to normalize.
   */
  timestamp: number | string;
  /** Percent of notional for the interval (`fundingIntervalSeconds`, 3600 for SOL/ETH/BTC). Longs pay when > 0. */
  fundingRatePercentage: DecimalString;
}

/** GET /v1/funding/{symbol}/rates */
export interface FundingRateHistoryResponse {
  marketId: number;
  symbol: string;
  rates: FundingRatePoint[];
}

export interface FundingOverviewPoint {
  /** LIVE: Unix SECONDS as a number (spec: ISO string). */
  timestamp: number | string;
  fundingAmountPerUnit: DecimalString;
  markPrice: DecimalString;
  /**
   * LIVE: basis points of notional per interval (SOL 0.132 ≈ 0.0013 %/h, which matches
   * fundingAmountPerUnit / markPrice). The spec says "as a decimal"; prefer /rates.
   */
  fundingRate: DecimalString;
}

export interface FundingOverviewSeries {
  marketId: number;
  symbol: string;
  points: FundingOverviewPoint[];
}

/** GET /v1/funding/overview */
export interface FundingOverviewResponse {
  series: FundingOverviewSeries[];
}

// ---------------------------------------------------------------------------
// Positions: GET /v1/users/{user_pubkey}/positions
// ---------------------------------------------------------------------------

export type PositionStatus = "open" | "closed";
export type PositionSide = "long" | "short";
export type PositionCloseReason =
  | "closed"
  | "reversed"
  | "liquidated"
  | "adl"
  | "marketSettled"
  | "takeProfit"
  | "stopLoss";

export interface TradeKey {
  slot: number;
  slotIndex: number;
  eventIndex: number;
}

/**
 * One position of one subaccount. Sizes in base units and money in USD, as decimal
 * strings. `netPnl = realizedPnl + fundingPayment - fees`; open positions exclude uPnL.
 */
export interface PositionSummary {
  positionId: string;
  userPubkey: string;
  traderPdaIndex: number;
  /** 0 is the cross account; isolated positions live in subaccounts > 0. */
  subaccountIndex: number;
  marketSymbol: string;
  side: PositionSide;
  status: PositionStatus;
  /** ISO 8601. */
  openedAt: string;
  closedAt?: string | null;
  openKey: TradeKey;
  closeKey?: TradeKey | null;
  closeReason?: PositionCloseReason | null;
  entrySize: DecimalString;
  exitSize: DecimalString;
  peakSize: DecimalString;
  avgEntryPrice: DecimalString;
  avgExitPrice?: DecimalString | null;
  realizedPnl: DecimalString;
  fundingPayment: DecimalString;
  fees: DecimalString;
  netPnl: DecimalString;
  /** `false` when recorded history does not cover the whole position. */
  complete: boolean;
  reversedFrom?: string | null;
  reversedInto?: string | null;
  tradesCursor?: string | null;
}

export interface Paginated<T> {
  data: T[];
  hasMore: boolean;
  nextCursor?: string | null;
  prevCursor?: string | null;
}

export type PositionsPage = Paginated<PositionSummary>;

// ---------------------------------------------------------------------------
// Trader state: GET /v1/trader/state/{authority_pubkey}
// ---------------------------------------------------------------------------

/**
 * LIVE: margin amounts are `{value, decimals, ui}` objects (the spec says strings).
 * Same shape as Rise's `TokenAmount`. `value` is in 10^-decimals units.
 */
export interface TokenAmount {
  value: number;
  decimals: number;
  ui: string;
}

export type TraderStateSide = "bid" | "ask";
export type TraderStateTriggerKind = "ioc" | "limit";
export type TraderActivityState = "uninitialized" | "cold" | "active" | "reduceOnly" | "frozen";
export type RiskState = "healthy" | "unhealthy" | "underwater" | "zeroCollateralNoPositions";
export type RiskTier = "safe" | "atRisk" | "cancellable" | "liquidatable" | "backstopLiquidatable" | "highRisk";

export interface CapabilityAccess {
  immediate: boolean;
  viaColdActivation?: boolean;
}

export interface TraderStateCapabilities {
  flags: number;
  state: TraderActivityState;
  capabilities: {
    placeLimitOrder: CapabilityAccess;
    placeMarketOrder: CapabilityAccess;
    riskIncreasingTrade: CapabilityAccess;
    riskReducingTrade: CapabilityAccess;
    depositCollateral: CapabilityAccess;
    withdrawCollateral: CapabilityAccess;
  };
}

export interface TraderStateTrigger {
  triggerPriceTicks: string;
  executionPriceTicks: string;
  side: TraderStateSide;
  kind: TraderStateTriggerKind;
}

export interface TraderStateConditionalTrigger extends TraderStateTrigger {
  attachedOrderSequenceNumber?: string | null;
  maxSizeLots: string;
  fillableSizeLots: string;
  filledSizeLots: string;
  usePercent: boolean;
  percent: number;
}

export interface TraderStateTriggerLists {
  takeProfitTriggers: { takeProfitId: string; trigger: TraderStateTrigger; status: string }[];
  stopLossTriggers: { stopLossId: string; trigger: TraderStateTrigger; status: string }[];
  conditionalTakeProfitTriggers?: {
    conditionalTakeProfitId: string;
    trigger: TraderStateConditionalTrigger;
    status: string;
  }[];
  conditionalStopLossTriggers?: {
    conditionalStopLossId: string;
    trigger: TraderStateConditionalTrigger;
    status: string;
  }[];
}

export interface TraderStatePosition extends TraderStateTriggerLists {
  symbol: string;
  positionSequenceNumber: string;
  /** Signed: > 0 long, < 0 short. */
  basePositionLots: string;
  basePositionUnits?: string;
  entryPriceTicks: string;
  entryPriceUsd?: string;
  virtualQuotePositionLots: string;
  unsettledFundingQuoteLots: string;
  accumulatedFundingQuoteLots: string;
}

export interface TraderStateTriggerSnapshot extends TraderStateTriggerLists {
  symbol: string;
}

export interface TraderStatePositionMargin {
  positionValue: TokenAmount;
  positionInitialMargin: TokenAmount;
  initialMargin: TokenAmount;
  maintenanceMargin: TokenAmount;
  backstopMargin: TokenAmount;
  limitOrderMargin: TokenAmount;
  liquidationPrice: TokenAmount;
}

export interface TraderStateMargin {
  effectiveCollateral: TokenAmount;
  effectiveCollateralForWithdrawals: TokenAmount;
  withdrawableQuoteCollateral: TokenAmount;
  lockedDepositRemaining: TokenAmount;
  unrealizedPnl: TokenAmount;
  discountedUnrealizedPnl: TokenAmount;
  unsettledFundingOwed: TokenAmount;
  accumulatedFunding: TokenAmount;
  portfolioValue: TokenAmount;
  maintenanceMargin: TokenAmount;
  cancelMargin: TokenAmount;
  initialMargin: TokenAmount;
  initialMarginForWithdrawals: TokenAmount;
  riskState: RiskState;
  riskTier: RiskTier;
  /** Keyed by market symbol. */
  positions: Record<string, TraderStatePositionMargin>;
}

export interface TraderStateLimitOrder {
  orderSequenceNumber: string;
  side: TraderStateSide;
  orderType: string;
  priceTicks: string;
  priceUsd: string;
  sizeRemainingLots: string;
  initialSizeLots: string;
  reduceOnly: boolean;
  status: string;
  isConditionalOrder?: boolean;
  isStopLoss?: boolean;
  conditionalKind?: string | null;
}

/**
 * LIVE: `positions`, `orders`, `splines` and `triggers` are omitted when empty
 * (the spec marks them as arrays), so they are optional here.
 */
export interface TraderStateSubaccount {
  subaccountIndex: number;
  sequence: number;
  /**
   * Quote collateral in NATIVE USDC units (1e-6 $), as an integer string. LIVE 2026-12-07: "78357926"
   * next to `margin.effectiveCollateral.ui` "78.26". Not dollars.
   */
  collateral: string;
  spotCollaterals?: { assetIndex: number; symbol: string; balance: string; decimals: number; maxBalance: string }[];
  lockedDeposit?: { lockedQuoteLots: string; consumedQuoteLots: string } | null;
  escrowRequests?: unknown[];
  cooldownStatus?: { lastDepositSlot: number; cooldownPeriodInSlots: number } | null;
  capabilities?: TraderStateCapabilities | null;
  margin?: TraderStateMargin | null;
  marginError?: string | null;
  positions?: TraderStatePosition[];
  orders?: { symbol: string; orders: TraderStateLimitOrder[] }[];
  splines?: unknown[];
  triggers?: TraderStateTriggerSnapshot[];
}

export interface TraderStateSnapshot {
  version: number;
  capabilities: TraderStateCapabilities;
  makerFeeOverrideMultiplier: number;
  takerFeeOverrideMultiplier: number;
  subaccounts: TraderStateSubaccount[];
}

export interface TraderStateSnapshotResponse {
  authority: string;
  traderPdaIndex: number;
  slot: number;
  slotIndex: number;
  snapshot: TraderStateSnapshot;
}

/** Error body shape (e.g. 404 `{"error":"Market 'NOPE' not found"}`). Some 400s are plain text. */
export interface ApiErrorBody {
  error: string;
}
