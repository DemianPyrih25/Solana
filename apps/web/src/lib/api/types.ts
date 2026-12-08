/**
 * Response shapes the UI reads from our API (PLAN §7.4), written from PLAN §4 / §4.9 / §7.5 while
 * the route handlers are built in parallel. Field names follow @before/core (the server maps its
 * quote() result onto src/lib/api-types.ts in src/server/quote.ts). If a route ships
 * a different shape, adapt it in ./client.ts, not in the components.
 *
 * Units: prices and money in USD floats (display only), fractions for chances and distances,
 * days for durations, ISO-8601 strings for times.
 */

export type Direction = "up" | "down";

/** GET /api/geo */
export interface GeoResponse {
  /** ISO alpha-2, or null when unknown. */
  readonly country: string | null;
  /** false → simulation mode (D12). */
  readonly allowed: boolean;
  readonly reason?: string;
}

export type MarketStatus = "active" | "paused";

/** One entry of GET /api/markets (cached Phoenix params + mark). */
export interface MarketSummary {
  readonly symbol: string;
  readonly name: string;
  readonly mark: number;
  /** 24h change as a fraction (0.0857 = +8.57 %). */
  readonly change24h: number;
  readonly status: MarketStatus;
  /** Tick size in USD (SOL 0.01). */
  readonly tick: number;
  /** Base lot size (SOL 0.01). */
  readonly lot: number;
  /** Drag step in USD (§4.3.1). */
  readonly niceStep: number;
  /** Hourly mark closes, oldest first, for sparklines (~48 points). */
  readonly closes: readonly number[];
  readonly high24h?: number;
  readonly low24h?: number;
}

export interface MarketsResponse {
  readonly markets: readonly MarketSummary[];
  readonly asOf: string;
}

export type Timeframe = "1m" | "5m" | "1h" | "4h" | "1d";

export interface Candle {
  /** Unix seconds (UTC), bar open time. */
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/** GET /api/markets/:symbol/candles?timeframe=&limit= (mark-price candles). */
export interface CandlesResponse {
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly candles: readonly Candle[];
}

/** POST /api/quote body (§7.4). */
export interface QuoteRequest {
  readonly symbol: string;
  readonly direction: Direction;
  readonly upper: number;
  readonly lower: number;
  /** Stake C in USDC. */
  readonly stake: number;
  readonly wallet?: string;
}

export type GuardLevel = "ok" | "warn" | "block";

/** POST /api/quote response: the full §4 output (§4.2, §4.4, §4.5) + quoteId (TTL 15 s). */
export interface Quote {
  /** null when a guard blocks the bet (no bettable quote is stored). */
  readonly quoteId: string | null;
  readonly expiresAt: string | null;
  readonly symbol: string;
  readonly direction: Direction;
  /** Snapped levels actually quoted (§4.3.1). */
  readonly upper: number;
  readonly lower: number;
  readonly stake: number;
  /** P0 used for this quote. */
  readonly mark: number;
  readonly tick: number;
  /** Displayed chance P (§4.2, D3), "from price distance". */
  readonly chance: number;
  /** a = (U−P0)/P0, b = (P0−L)/P0. */
  readonly distanceUp: number;
  readonly distanceDown: number;
  /** Hitting-time distribution in days (§4.2). */
  readonly timing: {
    readonly mean: number;
    readonly median: number;
    readonly p90: number;
    readonly within1d: number;
    readonly within7d: number;
  };
  /** Ticket amounts (§4.5). All net of trading fees and expected funding. */
  readonly outcomes: {
    /** R_win = C + W: "If target first: get back ~$X". */
    readonly getBackIfTarget: number;
    /** C + W_min: "at least $X" (TP execution band). */
    readonly getBackIfTargetMin: number;
    /** R_lose = C − Lo: "If stop first: get back $X". */
    readonly getBackIfStop: number;
    /** Price gaps past the stop: $0. */
    readonly worstCase: 0;
    /** −EV: "Fees + est. funding". */
    readonly cost: number;
    readonly fees: { readonly open: number; readonly closeAtTarget: number; readonly closeAtStop: number };
    /** Expected funding per outcome at spot φ (negative = received). */
    readonly funding: { readonly ifTarget: number; readonly ifStop: number };
    /** Drawer only. */
    readonly win: number;
    readonly loss: number;
    readonly pi: number;
    readonly notional: number;
    readonly leverage: number;
  };
  /** "Under the hood" drawer (§4.5). */
  readonly sizing: {
    /** Position size in base units (1.52 SOL). */
    readonly size: number;
    readonly lots: number;
    readonly liqAtEntry: number;
    readonly liqAfterFunding: number;
    /** L* or U*: the bound liquidation must stay beyond. */
    readonly liqBound: number;
    readonly bankruptcy: number;
    /** SL execution limit price (clamped at bankruptcy, §4.6). */
    readonly stopExecution: number;
    readonly stressedFundingPerDay: number;
  };
  /** Costs outside the stake (D1). null = not measured yet (Phase 0 T3). */
  readonly network: {
    readonly firstBetSetupSol: number | null;
    readonly setupRefundable: boolean | null;
    readonly txFeeSol: number | null;
    readonly txFeeUsd: number | null;
  };
  readonly withdrawFeeUsd: number;
  /** Cost guard (§4.3.4) and other blocking reasons. */
  readonly guard: { readonly level: GuardLevel; readonly message?: string };
  readonly canary: boolean;
}

/** §4.9 settlement states. */
export type BetStatus =
  | "QUOTED"
  | "PENDING"
  | "PENDING_UNKNOWN"
  | "FAILED_OPEN"
  | "OPEN"
  | "NEAR_TARGET"
  | "NEAR_STOP"
  | "TRIGGER_STUCK"
  | "LIQ_RISK"
  | "LONG_OPEN"
  | "WON"
  | "LOST_STOP"
  | "LOST_LIQUIDATED"
  | "CASHED_OUT"
  | "CLOSED_EXTERNALLY"
  | "CLOSED_BY_EXCHANGE"
  | "MARKET_HALTED"
  | "ERROR_REVERSED";

/** One bet as GET /api/me/bets returns it (reconciled on read). */
export interface BetView {
  readonly id: string;
  readonly code: string;
  readonly symbol: string;
  readonly direction: Direction;
  readonly upper: number;
  readonly lower: number;
  readonly stake: number;
  readonly entryPrice: number | null;
  readonly chanceAtEntry: number;
  readonly status: BetStatus;
  readonly openedAt: string;
  readonly settledAt: string | null;
  /** Live, while open. */
  readonly mark?: number;
  readonly liveChance?: number;
  readonly cashOutValue?: number;
  readonly holdValue?: number;
  readonly getBackIfTarget: number;
  readonly getBackIfStop: number;
  readonly fundingSoFar?: number;
  /** Settled. */
  readonly returned?: number;
  readonly openSig: string | null;
  readonly closeSig: string | null;
  readonly isCanary: boolean;
  // Extra fields GET /api/me/bets sends (MyBetView in ../api-types.ts); optional for mock data.
  /** 0 at the lower level, 1 at the upper level (tug-of-war bar). */
  readonly progress?: number;
  readonly canCashOut?: boolean;
  /** TRIGGER_STUCK: "Target reached, tap to collect". */
  readonly canCollect?: boolean;
  /** "If $70 first: get back $21.79 · If $58 first: get back $3.58". */
  readonly summary?: string;
  /** §4.9 "User sees" line. */
  readonly statusLine?: string;
  readonly getBackIfTargetAtLeast?: number | null;
  /** returned − stake, once settled. */
  readonly result?: number;
  readonly whereIsMyMoney?: string;
  readonly openUrl?: string | null;
  readonly closeUrl?: string | null;
}

export interface MyBetsResponse {
  readonly bets: readonly BetView[];
  /** Before balance = Phoenix cross account (F9). */
  readonly balance?: number;
  /** Phoenix or the RPC could not be reached: statuses may be a little behind. */
  readonly stale?: boolean;
  readonly updatedAt?: string;
}

/** One row of GET /api/proof: every real bet with its Solscan link (§2 step 7). */
export interface ProofRow {
  readonly id: string;
  readonly symbol: string;
  readonly direction: Direction;
  readonly upper: number;
  readonly lower: number;
  readonly stake: number;
  /** Public feed only: privacy bucket shown instead of the stake (e.g. "$5–10", §11.2). */
  readonly stakeLabel?: string;
  readonly wallet: string;
  readonly status: BetStatus;
  readonly openedAt: string;
  readonly settledAt: string | null;
  /** Net result in USD once settled (returned − stake). */
  readonly result: number | null;
  /** null on the public feed, which links to /proof instead. */
  readonly openSig: string | null;
  readonly closeSig: string | null;
  readonly isCanary: boolean;
  // /api/proof only (absent on feed rows).
  /** Share code for /b/{code}. */
  readonly code?: string;
  readonly chanceAtEntry?: number | null;
  readonly returned?: number | null;
  /** Local seed row (dev only). Never a real bet. */
  readonly isDemo?: boolean;
}

export interface ProofResponse {
  readonly rows: readonly ProofRow[];
  readonly counts: {
    readonly bets: number;
    readonly wallets: number;
    readonly settled: number;
    readonly liquidations: number;
    readonly canary: number;
    // /api/proof breakdown (optional: older shapes and mocks may omit them).
    readonly open?: number;
    readonly won?: number;
    readonly lostStop?: number;
    readonly cashedOut?: number;
    /** North star: distinct non-canary wallets with ≥ 1 settled bet (PLAN §1.7). */
    readonly settledWallets?: number;
  };
  readonly asOf: string;
}

/** Uniform error envelope from every route (src/server/http.ts). */
export interface ApiErrorBody {
  readonly error: { readonly code: string; readonly message: string; readonly details?: unknown };
}
