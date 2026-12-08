/**
 * Public JSON contract of the /api routes (PLAN §7.4). Types only: safe to import from client
 * components with `import type`. Server code in src/server produces exactly these shapes.
 *
 * Units: prices and money in USD (floats, display only); on-chain quantities as integers
 * (ticks, lots) or decimal strings (native USDC, 6 decimals). Times: ISO strings or days.
 * Errors from every route: { error: { code, message, details? } } (see ApiErrorBody).
 */

export type MarketSymbol = "SOL" | "ETH" | "BTC";

/** "up_first" = target above (long); "down_first" = target below (short). */
export type BetDirection = "up_first" | "down_first";

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

// ---------------------------------------------------------------- /api/markets

export interface MarketSummary {
  symbol: MarketSymbol;
  /** Phoenix market status; anything but "active" → "Paused by exchange". */
  status: string;
  /** Exchange and market both accept orders. */
  tradable: boolean;
  mark: number;
  markSlot: number;
  /** % change vs the mark close ~24 h ago (fraction, 0.012 = +1.2 %). Null if unknown. */
  change24h: number | null;
  /** ~49 hourly mark closes (48 h), oldest first, ending with the live mark (for the sparkline). */
  sparkline: number[];
  /** 24 h high / low of the mark (hourly mark candles plus the live mark). Null if unknown. */
  high24h: number | null;
  low24h: number | null;
  tickUsd: number;
  lot: number;
  /** Raw Phoenix params for order building. */
  tickSize: number;
  baseLotsDecimals: number;
  /** Drag step in USD (fine mode = 1 tick). */
  niceStepUsd: number;
  maxLeverage: number;
  maintenance: number;
  fees: { taker: number; builder: number; perSide: number };
  tier1MaxLots: number;
  oiCapLots: number;
  openInterestLots: number | null;
  isolatedOnly: boolean;
  /** σ per √day from 30 d of 1h mark closes. */
  sigmaDay: number;
  funding: {
    /** Latest rate, percent per interval (as Phoenix reports). */
    ratePct: number;
    intervalSeconds: number;
    /** φ per day, fraction (positive: up-first bets pay). */
    perDay: number;
    max7dPerDay: number;
    /** φ_s used for sizing. */
    stressPerDay: number;
    capPerIntervalPct: number | null;
  };
  stake: { min: number; max: number };
  statsUpdatedAt: string;
}

export interface MarketsResponse {
  markets: MarketSummary[];
  exchange: { active: boolean; gated: boolean; runningState: string | null; withdrawalsAvailable: boolean | null };
  updatedAt: string;
}

// ---------------------------------------------------- /api/markets/:s/candles

export interface Candle {
  /** Unix seconds (UTC), bar open time (lightweight-charts UTCTimestamp). */
  time: number;
  /** Mark-price OHLC (falls back to trade OHLC when the mark is missing). */
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface CandlesResponse {
  symbol: MarketSymbol;
  timeframe: string;
  candles: Candle[];
}

// ------------------------------------------------------------------ /api/quote

export interface QuoteRequestBody {
  symbol: MarketSymbol | string;
  /** "up" / "down" accepted as aliases. */
  direction: BetDirection | "up" | "down";
  /** Upper level in USD (snapped to tick by the server). */
  upper: number;
  /** Lower level in USD (snapped to tick by the server). */
  lower: number;
  /** Stake in USDC. */
  stake: number;
  /** Optional connected wallet (enables canary mode for allow-listed operators). */
  wallet?: string;
}

export type GuardCode =
  | "MARKET_HALTED"
  | "DISTANCE_TOO_CLOSE"
  | "DISTANCE_TOO_FAR"
  | "COST_WARN"
  | "COST_BLOCK"
  | "TOO_LONG"
  | "STAKE_BELOW_MIN"
  | "STAKE_BELOW_LOT_RULE"
  | "STAKE_ABOVE_MAX"
  | "NO_PAYOFF"
  | "LOPSIDED"
  | "LEVERAGE_ABOVE_MAX"
  | "LIQUIDATION_CHECK";

export interface GuardIssue {
  code: GuardCode;
  severity: "warn" | "block";
  message: string;
  /** True when canary mode lifted this block (D13). Liquidation is never bypassed. */
  bypassed: boolean;
  /** Suggested fix, e.g. { minSymmetricDistance: 0.031 } or { minStake: 5 }. */
  hint?: Record<string, number>;
}

export interface QuoteLevel {
  price: number;
  ticks: number;
  /** Distance from the mark as a fraction (always positive). */
  distance: number;
  role: "target" | "stop";
}

export interface ConditionalTriggerPreview {
  side: "buy" | "sell";
  orderKind: "ioc";
  triggerPriceInTicks: number;
  executionPriceInTicks: number;
}

export interface QuoteResponse {
  /** Present only when the quote can be bet on (no unbypassed blocks). */
  quoteId: string | null;
  expiresAt: string | null;
  ttlMs: number;
  bettable: boolean;
  canary: boolean;
  symbol: MarketSymbol;
  direction: BetDirection;
  mark: number;
  markSlot: number;
  computedAt: string;
  levels: { upper: QuoteLevel; lower: QuoteLevel };
  stake: { usd: number; native: string };
  /** Chance from price distance (gross), 0..1. */
  chance: number;
  timing: {
    meanDays: number;
    meanIfUpDays: number;
    meanIfDownDays: number;
    medianDays: number;
    p90Days: number;
    within1Day: number;
    over7Days: number;
  };
  /** Main ticket (§1.5, §4.5): net of fees and expected funding. */
  outcomes: {
    getBackIfTarget: number;
    getBackIfTargetAtLeast: number;
    getBackIfStop: number;
    worstCase: 0;
    feesAndFunding: number;
  };
  guards: { status: "ok" | "warn" | "blocked"; issues: GuardIssue[] };
  /** Costs outside the stake (D1). null = not measured yet (Phase 0 T3). */
  costs: {
    /** One-time Solana rent for a wallet new to Phoenix (its first real bet only), measured on mainnet (lib/setup-cost.ts). */
    firstBetSetupSol: number | null;
    setupRefundable: boolean | null;
    /** Phoenix withdrawal fee in USD (F9: 0.50 USDC, re-check in Phase 0). */
    withdrawFeeUsd: number;
  };
  /** "Under the hood" drawer only. Never on main screens (§1.5). */
  underTheHood: {
    side: "long" | "short";
    lots: number;
    size: number;
    notional: number;
    leverage: number;
    worstEntry: number;
    liquidationAtWorstFill: number;
    liquidationAfterStress: number;
    liquidationBound: number;
    bankruptcy: number;
    stopExecutionPrice: number;
    targetExecutionPrice: number;
    atRisk: number;
    toWin: number;
    centsPerDollar: number;
    overheadPts: number;
    fees: { open: number; closeAtTarget: number; closeAtStop: number };
    estFunding: { ifTarget: number; ifStop: number };
    fundingStressPerDay: number;
    builderRevenue: number;
    sigmaDay: number;
    fundingPerDay: number;
    /** Non-binding preview of the §4.6 order fields; POST /api/bets rebuilds from scratch. */
    order: {
      side: "buy" | "sell";
      numBaseLots: number;
      minBaseLotsToFill: number;
      maxPriceInTicks: number;
      transferAmount: string;
      greaterTrigger: ConditionalTriggerPreview;
      lessTrigger: ConditionalTriggerPreview;
      sizePercent: 100;
    };
  };
}

// -------------------------------------------------------------------- /api/geo

export interface GeoResponse {
  country: string | null;
  region: string | null;
  allowed: boolean;
  mode: "live" | "simulation";
  reason: string | null;
  source: "vercel" | "cloudflare" | "override" | "none";
  vpn: "unchecked";
}

// ------------------------------------------------------------ /api/feed, /proof

export interface FeedItem {
  code: string;
  symbol: MarketSymbol;
  direction: BetDirection;
  upper: number;
  lower: number;
  chanceAtEntry: number;
  /** Bucketed, e.g. "$5–10" (§11.2 feed privacy). */
  stakeBucket: string;
  /** Truncated, e.g. "7xKX…9fQ2". */
  wallet: string;
  status: string;
  isCanary: boolean;
  /** Local seed data (dev only, BEFORE_SHOW_DEMO=1). Never a real bet: label it if present. */
  isDemo?: boolean;
  openedAt: string;
}

export interface FeedResponse {
  items: FeedItem[];
  /** Feed is delayed by this many seconds (§11.2). */
  delaySeconds: number;
  updatedAt: string;
}

export interface ProofBet {
  code: string;
  symbol: MarketSymbol;
  direction: BetDirection;
  upper: number;
  lower: number;
  stake: number;
  status: string;
  isCanary: boolean;
  wallet: string;
  openSig: string | null;
  closeSig: string | null;
  /** Solscan links for the open / close transactions. */
  openUrl: string | null;
  closeUrl: string | null;
  returned: number | null;
  openedAt: string | null;
  settledAt: string | null;
  /** Chance at entry (0..1), from the quote the bet was placed on. */
  chanceAtEntry?: number | null;
  /** Local seed data (dev only, BEFORE_SHOW_DEMO=1). Never a real bet: label it if present. */
  isDemo?: boolean;
}

export interface ProofResponse {
  bets: ProofBet[];
  counts: {
    total: number;
    open: number;
    won: number;
    lostStop: number;
    cashedOut: number;
    liquidated: number;
    canary: number;
    distinctWallets: number;
    /** North star: distinct wallets with ≥ 1 settled (WON, LOST_STOP, CASHED_OUT) bet. */
    distinctSettledWallets: number;
  };
  updatedAt: string;
}

// ------------------------------------------------- bet lifecycle (POST /api/bets …)

/** §4.9 settlement states (same list as packages/db `BET_STATUSES`). */
export type BetLifecycleStatus =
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

export interface BetBuildRequestBody {
  quoteId: string;
  wallet: string;
}

/** Plain-language summary of what the user is about to sign (§1.5 ticket copy; both amounts always). */
export interface BetDescribe {
  question: string;
  symbol: MarketSymbol;
  direction: BetDirection;
  target: number;
  stop: number;
  chance: number;
  /** "33.6% chance (from price distance)". */
  chanceLabel: string;
  stakeUsd: number;
  getBackIfTarget: number;
  getBackIfTargetAtLeast: number;
  getBackIfStop: number;
  worstCase: 0;
  feesAndFunding: number;
  medianDays: number;
  /** "If $70 first: get back $21.79 · If $58 first: get back $3.58". */
  summary: string;
  /** Ticket lines in display order (stake, both amounts, worst case, fees, network, deposit, withdrawal). */
  lines: string[];
  network: {
    feeLamports: number;
    feeSol: number;
    priorityMicroLamportsPerCu: number;
    computeUnitLimit: number;
    firstBetSetupSol: number | null;
    setupRefundable: boolean | null;
  };
  deposit: { needed: boolean; usd: number };
  withdrawFeeUsd: number;
  tx: {
    bytes: number;
    programs: string[];
    memo: string;
    lastValidBlockHeight: number;
    simulatedUnits: number | null;
  };
  canary: boolean;
}

export interface BetBuildResponse {
  betId: string;
  code: string;
  /** Unsigned v0 transaction, base64. The user's wallet is fee payer and sole signer. */
  tx: string;
  /** Same as `tx` (PLAN §5.2 F6 name). */
  txBase64: string;
  /** Phantom: signAndSendTransaction then POST {signature}; others: signTransaction then POST {signedTx}. */
  submit: { path: string; modes: ("signature" | "signedTx")[] };
  describe: BetDescribe;
  /** The re-quote this transaction was built from. */
  quote: QuoteResponse;
}

export interface BetSubmitRequestBody {
  /** Phantom signAndSendTransaction result (base58). */
  signature?: string;
  /** Wallet-signed transaction (base64); the server sends and rebroadcasts it. */
  signedTx?: string;
  /** "open" (default) or "close" (cash-out tx from POST /api/bets/:id/close). */
  kind?: "open" | "close";
}

export interface BetSubmitResponse {
  betId: string;
  kind: "open" | "close";
  status: BetLifecycleStatus;
  signature: string | null;
  /** confirmed | failed | expired | pending (still unknown; poll GET /api/me/bets). */
  outcome: "confirmed" | "failed" | "expired" | "pending";
  solscanUrl: string | null;
  message: string;
  bet: MyBetView | null;
}

export interface BetCloseRequestBody {
  wallet: string;
}

export interface BetCloseResponse {
  betId: string;
  /** Unsigned cash-out transaction (cancel triggers + reduce-only close + memo), base64. */
  tx: string;
  txBase64: string;
  /** "collect" when the target was reached but the trigger did not fire (TRIGGER_STUCK). */
  mode: "cashout" | "collect";
  /** Live cash-out value V (§4.7) and expected value if held. */
  cashOutValue: number;
  holdValue: number | null;
  liveChance: number;
  mark: number;
  lines: string[];
  submit: { path: string; modes: ("signature" | "signedTx")[] };
  txInfo: { bytes: number; programs: string[]; memo: string; lastValidBlockHeight: number; simulatedUnits: number | null };
}

/**
 * One bet in GET /api/me/bets. `direction` uses the UI's "up" | "down" (src/lib/api/types.ts BetView);
 * `directionCode` is the server enum.
 */
export interface MyBetView {
  id: string;
  code: string;
  symbol: MarketSymbol;
  direction: "up" | "down";
  directionCode: BetDirection;
  question: string;
  upper: number;
  lower: number;
  target: number;
  stop: number;
  stake: number;
  entryPrice: number | null;
  chanceAtEntry: number;
  status: BetLifecycleStatus;
  statusLine: string;
  settled: boolean;
  openedAt: string;
  createdAt: string;
  settledAt: string | null;
  getBackIfTarget: number;
  getBackIfTargetAtLeast: number | null;
  getBackIfStop: number;
  /** "If $70 first: get back $21.79 · If $58 first: get back $3.58". */
  summary: string;
  /** Live, while open. */
  mark?: number;
  liveChance?: number;
  /** 0 at the lower level, 1 at the upper level (tug-of-war bar). */
  progress?: number;
  cashOutValue?: number;
  holdValue?: number;
  fundingSoFar?: number;
  canCashOut: boolean;
  canCollect: boolean;
  /** Settled. */
  returned?: number;
  result?: number;
  whereIsMyMoney?: string;
  openSig: string | null;
  closeSig: string | null;
  openUrl: string | null;
  closeUrl: string | null;
  isCanary: boolean;
}

export interface MyBetsServerResponse {
  wallet: string;
  bets: MyBetView[];
  /** Before balance (cross account, USD) when known. */
  balance?: number;
  /** True when Phoenix or the RPC could not be reached: statuses may be a little behind. */
  stale: boolean;
  updatedAt: string;
}

export interface BalanceResponse {
  wallet: string;
  registered: boolean;
  /** Before balance = Phoenix cross account (subaccount 0), USD. */
  balance: number;
  withdrawable: number | null;
  /** Collateral left in isolated accounts without a position ("Collect"). */
  idle: { subaccountIndex: number; amount: number }[];
  idleTotal: number;
  withdrawFeeUsd: number;
  whereIsMyMoney: string;
  stale: boolean;
  updatedAt: string;
}

export interface OnboardRequestBody {
  wallet: string;
  /** API onboarding step 2: the register tx signed by the wallet (base64). */
  signedTx?: string;
}

export interface OnboardResponse {
  wallet: string;
  status: "registered" | "needs_signature" | "submitted";
  via: "flight" | "api" | "preexisting" | null;
  /** API onboarding: unsigned register tx for the wallet to sign (Phoenix co-signs as onboarder). */
  tx?: string;
  signature?: string;
  message: string;
}

export interface AttestChallengeResponse {
  wallet: string;
  attested: boolean;
  version: string;
  /** Message to sign with signMessage (UTF-8). */
  message: string;
  statements: readonly string[];
  issuedAt: string;
}

export interface AttestResponse {
  wallet: string;
  attested: true;
  version: string;
  attestedAt: string;
}

export interface StatsResponse {
  /** Excluding canary (§12 targets). */
  realBets: number;
  distinctWallets: number;
  /** WON + LOST_STOP + CASHED_OUT, canary included (labelled separately). */
  settled: number;
  settledCanary: number;
  /** North star: distinct non-canary wallets with ≥ 1 settled bet. */
  distinctSettledWallets: number;
  liquidations: number;
  open: number;
  notionalVolumeUsd: number;
  builderFeesEstUsd: number;
  byStatus: Partial<Record<BetLifecycleStatus, number>>;
  medianSecondsVisitToConfirmed: number | null;
  /** Bets confirmed on chain per UTC day (oldest first, last 14 days, gaps filled with 0). */
  daily?: StatsDay[];
  updatedAt: string;
}

export interface StatsDay {
  /** UTC day, "YYYY-MM-DD". */
  day: string;
  /** Bets confirmed that day, canary included. */
  bets: number;
  canary: number;
  /** Bets that settled that day (WON, LOST_STOP, CASHED_OUT). */
  settled: number;
}

// ------------------------------------------------------------ /api/share/:code

/** Public view of one bet for /b/:code and its OG card (PLAN §5.2 F10/F11). Wallet truncated. */
export interface ShareResponse {
  code: string;
  symbol: MarketSymbol;
  direction: "up" | "down";
  directionCode: BetDirection;
  question: string;
  upper: number;
  lower: number;
  target: number;
  stop: number;
  /** Tick size in USD (price display precision). */
  tick: number;
  stake: number;
  /** Truncated, e.g. "7xKX…9fQ2". */
  wallet: string;
  chanceAtEntry: number | null;
  /** Fill price, or the mark implied by the entry chance; null when unknown. */
  entryMark: number | null;
  status: BetLifecycleStatus;
  statusLabel: string;
  live: boolean;
  settled: boolean;
  /** Live mark now (null when Phoenix is unreachable). */
  mark: number | null;
  liveChance: number | null;
  /** 0 at the lower level, 1 at the upper level. */
  progress: number | null;
  getBackIfTarget: number | null;
  getBackIfStop: number | null;
  /** "If $70 first: get back $21.79 · If $58 first: get back $3.58". */
  summary: string | null;
  returned: number | null;
  /** returned − stake once settled. */
  result: number | null;
  openedAt: string | null;
  settledAt: string | null;
  openUrl: string | null;
  closeUrl: string | null;
  isCanary: boolean;
  /**
   * F11 "Take this bet": `same` = the same absolute levels (still between them, nothing touched);
   * `shape` = the same distances applied to the current mark; `unavailable` = no live mark.
   */
  take: {
    mode: "same" | "shape" | "unavailable";
    upper: number | null;
    lower: number | null;
    direction: "up" | "down";
    stake: number;
    /** Distances from the mark as fractions (shape: from the mark at entry). */
    upPct: number | null;
    downPct: number | null;
  };
  updatedAt: string;
}
