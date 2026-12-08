/**
 * Server-side product constants (PLAN §3, §4.1, §4.3, §7.4). One place to tune them.
 */

/** MVP markets (D7). 24/7 crypto only. */
export const MVP_SYMBOLS = ["SOL", "ETH", "BTC"] as const;
export type MvpSymbol = (typeof MVP_SYMBOLS)[number];

export function isMvpSymbol(s: string): s is MvpSymbol {
  return (MVP_SYMBOLS as readonly string[]).includes(s);
}

/** Builder fee per side, 5 bps (D8). Added to Phoenix's taker fee: f = taker + builder. */
export const BUILDER_FEE = 0.0005;

/** Sizing and display constants (PLAN §4.1, Appendix A). */
export const BET_PARAMS = {
  /** δ: gap buffer beyond the stop. */
  delta: 0.01,
  /** ε: max entry slippage (worst allowed fill). */
  eps: 0.003,
  /** Expected exit slippage for display (majors). */
  sTp: 0.0002,
  sSl: 0.0005,
  /** Floor of the stressed funding rate φ_s, per day. */
  phiFloor: 0.001,
  /** SL execution band (clamped at bankruptcy) and TP execution band. */
  slBand: 0.05,
  tpBand: 0.005,
} as const;

/** Guards and limits (PLAN §4.3). Distances are fractions; overhead is in probability points. */
export const GUARDS = {
  minDistance: 0.005,
  maxDistance: 0.5,
  warnOverheadPts: 3,
  blockOverheadPts: 5,
  maxP90Days: 30,
  minLots: 20,
  productMinStakeUsd: 5,
  maxStakeUsd: 100,
  /** §4.4 check 3: shrink N by this factor, at most `liqRetries` times, before refusing. */
  liqShrink: 0.97,
  liqRetries: 3,
} as const;

/** Nice drag steps in USD (PLAN §4.3.1); fine mode = 1 tick. */
export const NICE_STEP_USD: Record<MvpSymbol, number> = { SOL: 0.1, ETH: 1, BTC: 10 };

/** Cache and TTLs (PLAN §7.4, §7.6). */
export const TTL = {
  quoteMs: 15_000,
  marketParamsMs: 60_000,
  marketStatsMs: 15 * 60_000,
  markMs: 2_000,
  candlesMs: 5_000,
  /** Candles before a moment that has passed (the chart's scroll-back pages) never change. */
  candleHistoryMs: 6 * 3_600_000,
} as const;

/** σ input: 30 days of 1h mark closes (PLAN §4.1). */
export const SIGMA_CANDLES = { timeframe: "1h", limit: 720, minPoints: 48 } as const;

/** Funding history window for the 7-day max (hourly intervals). */
export const FUNDING_HISTORY_LIMIT = 168;

/** Candle timeframes accepted by GET /api/markets/[symbol]/candles. */
export const CANDLE_TIMEFRAMES = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const;
export type CandleTimeframe = (typeof CANDLE_TIMEFRAMES)[number];
/** Each timeframe's candle length in seconds (UTC-aligned boundaries). */
export const CANDLE_FRAME_SEC: Record<CandleTimeframe, number> = { "1m": 60, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14_400, "1d": 86_400 };
/** Candle `limit`s are rounded up to this step (then sliced), so at most 10 cache keys per market and timeframe. */
export const CANDLE_LIMIT_STEP = 100;
export const CANDLE_LIMIT_MAX = 1000;

/** Per-IP request budget for POST /api/quote (PLAN §7.8). Ticket refreshes every 5 s plus drags. */
export const QUOTE_RATE_LIMIT = { windowMs: 60_000, max: 120 } as const;

/** Per-IP, per-route budget for the build/submit routes (/api/bets, /api/onboard, …; PLAN §7.8). */
export const ACTION_RATE_LIMIT = { windowMs: 60_000, max: 20 } as const;

/**
 * Per-IP, per-route budget for the per-wallet reads that call Phoenix/RPC on our behalf
 * (GET /api/me/bets, /api/me/balance, /api/attest). Generous: the bet flow polls every ~2 s and a
 * demo room shares one IP; it only stops one client from sweeping wallets through our upstreams.
 */
export const READ_RATE_LIMIT = { windowMs: 60_000, max: 300 } as const;

/** Costs outside the stake shown on the ticket (D1, §4.5). Setup rent is measured in Phase 0 T3. */
export const OFF_STAKE_COSTS = {
  firstBetSetupSol: null as number | null,
  setupRefundable: null as boolean | null,
  /** Phoenix withdrawal fee (F9; research-pass value, re-check in Phase 0). */
  withdrawFeeUsd: 0.5,
} as const;

/** Public feed delay (PLAN §11.2 feed privacy). */
export const FEED_DELAY_SECONDS = 10;
