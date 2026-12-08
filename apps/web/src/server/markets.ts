/**
 * Market data for the MVP markets (D7): Phoenix config → bet parameters (§4.1), plus live
 * σ (30 d of 1h mark closes), funding φ, 7-day max |φ| and stressed φ_s.
 *
 * Caches (PLAN §7.4, §7.6): exchange config 60 s; σ and funding history 15 min; mark 2 s.
 */
import { setBounded, TtlCache } from "./cache";
import {
  BET_PARAMS,
  BUILDER_FEE,
  CANDLE_FRAME_SEC,
  CANDLE_LIMIT_MAX,
  CANDLE_LIMIT_STEP,
  FUNDING_HISTORY_LIMIT,
  GUARDS,
  MVP_SYMBOLS,
  NICE_STEP_USD,
  SIGMA_CANDLES,
  TTL,
  type MvpSymbol,
} from "./config";
import { ApiError } from "./http";
import type { PhoenixReader } from "./phoenix/reader";
import type { ApiCandle, ExchangeMarketConfig, ExchangeStatusView, FundingRatePoint } from "./phoenix/types";

/** Static per-market parameters derived from `ExchangeMarketConfig`. */
export interface MarketParams {
  symbol: MvpSymbol;
  status: ExchangeMarketConfig["marketStatus"];
  /** Raw Phoenix tick size (quote lots per base lot per tick). */
  tickSize: number;
  baseLotsDecimals: number;
  /** Tick in USD. */
  tickUsd: number;
  /** Base lot in base units. */
  lot: number;
  /** Tier-1 max leverage Lmax. */
  maxLeverage: number;
  /** m = (maintenance/100)/Lmax. */
  maintenance: number;
  takerFee: number;
  builderFee: number;
  /** f = taker + builder. */
  feePerSide: number;
  tier1MaxLots: number;
  oiCapLots: number;
  openInterestLots: number | null;
  isolatedOnly: boolean;
  fundingIntervalSeconds: number;
  /** Funding cap per interval, percent (e.g. 0.2139 %/h on SOL). */
  maxFundingRatePerIntervalPct: number | null;
  niceStepUsd: number;
}

/** σ and funding, refreshed every 15 min. */
export interface MarketStats {
  sigmaDay: number;
  sigmaPoints: number;
  /** Latest funding, percent per interval (as Phoenix reports it). */
  fundingRatePct: number;
  /** φ: per day, fraction (positive = longs pay). */
  fundingDay: number;
  /** max |φ| over the last 7 days, per day. */
  funding7dMaxDay: number;
  /** φ_s = max(|φ|, 7d max, floor). */
  fundingStressDay: number;
  /** Last ~25 hourly mark closes (oldest first), for the 24 h change; ≤ 15 min stale. */
  closes24h: number[];
  /** Last ~49 hourly mark closes (oldest first) for the 48 h sparklines; ≤ 15 min stale. */
  closes48h: number[];
  /** High / low of the last 24 hourly mark candles, or null when history is short. */
  range24h: { high: number; low: number } | null;
  statsAt: number;
}

export interface MarkQuote {
  price: number;
  slot: number;
}

export interface MarketSnapshot {
  params: MarketParams;
  stats: MarketStats;
  mark: MarkQuote;
  exchange: ExchangeStatusView;
  /** True when both the exchange and this market accept orders. */
  tradable: boolean;
}

// ---------------------------------------------------------------------------
// Pure derivations (unit-tested)
// ---------------------------------------------------------------------------

/** Phoenix `takerFee` is documented as percent but served as a fraction; accept both. */
export function normalizeFee(raw: number): number {
  return raw > 0.01 ? raw / 100 : raw;
}

/** tickUsd = tickSize · 10^(baseLotsDecimals − 6): USDC quote lot = 1e-6, base lot = 10^−decimals. */
export function tickUsdFrom(tickSize: number, baseLotsDecimals: number): number {
  return Number((tickSize * 10 ** (baseLotsDecimals - 6)).toPrecision(12));
}

export function lotFrom(baseLotsDecimals: number): number {
  return Number((10 ** -baseLotsDecimals).toPrecision(12));
}

export function deriveParams(cfg: ExchangeMarketConfig, symbol: MvpSymbol): MarketParams {
  const tier1 = cfg.leverageTiers[0];
  if (!tier1) throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `Phoenix returned no leverage tiers for ${symbol}.`);
  const takerFee = normalizeFee(cfg.takerFee);
  const oi = cfg.statsSnapshot?.openInterestBaseLots;
  return {
    symbol,
    status: cfg.marketStatus,
    tickSize: cfg.tickSize,
    baseLotsDecimals: cfg.baseLotsDecimals,
    tickUsd: tickUsdFrom(cfg.tickSize, cfg.baseLotsDecimals),
    lot: lotFrom(cfg.baseLotsDecimals),
    maxLeverage: tier1.maxLeverage,
    maintenance: cfg.riskFactors.maintenance / 100 / tier1.maxLeverage,
    takerFee,
    builderFee: BUILDER_FEE,
    feePerSide: takerFee + BUILDER_FEE,
    tier1MaxLots: tier1.maxSizeBaseLots,
    oiCapLots: Number(cfg.openInterestCapBaseLots),
    openInterestLots: oi === undefined ? null : Number(oi),
    isolatedOnly: cfg.isolatedOnly,
    fundingIntervalSeconds: cfg.fundingIntervalSeconds,
    maxFundingRatePerIntervalPct: cfg.maxFundingRatePerIntervalPercentage ?? null,
    niceStepUsd: NICE_STEP_USD[symbol],
  };
}

/** σ per √day from 1h closes: sample stdev of log returns × √24 (PLAN §4.1). */
export function sigmaFromHourlyCloses(closes: readonly number[]): number {
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const a = closes[i - 1]!;
    const b = closes[i]!;
    if (a > 0 && b > 0) r.push(Math.log(b / a));
  }
  if (r.length < 2) return Number.NaN;
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const variance = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(variance) * Math.sqrt(24);
}

/** Mark close of a candle; falls back to the trade close if the mark is missing. */
export const markClose = (c: ApiCandle): number => c.markClose ?? c.close;

/** High / low over hourly candles (mark OHLC, falling back to trade OHLC). Null if none are usable. */
export function rangeOf(candles: readonly ApiCandle[]): { high: number; low: number } | null {
  let high = -Infinity;
  let low = Infinity;
  for (const c of candles) {
    const h = c.markHigh ?? c.high;
    const l = c.markLow ?? c.low;
    if (h > 0) high = Math.max(high, h);
    if (l > 0) low = Math.min(low, l);
  }
  return Number.isFinite(high) && Number.isFinite(low) ? { high, low } : null;
}

function fundingSeconds(p: FundingRatePoint): number {
  if (typeof p.timestamp === "number") return p.timestamp > 1e12 ? p.timestamp / 1000 : p.timestamp;
  const ms = Date.parse(p.timestamp);
  return Number.isNaN(ms) ? Number.NaN : ms / 1000;
}

/** φ, 7-day max |φ| and φ_s per day from Phoenix funding history (§4.1). */
export function fundingFrom(
  rates: readonly FundingRatePoint[],
  intervalSeconds: number,
  nowSec: number,
): Pick<MarketStats, "fundingRatePct" | "fundingDay" | "funding7dMaxDay" | "fundingStressDay"> {
  const perDay = (pct: number) => (pct / 100) * (86_400 / intervalSeconds);
  const pts = rates
    .map((p) => ({ t: fundingSeconds(p), pct: Number(p.fundingRatePercentage) }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.pct))
    .sort((a, b) => a.t - b.t);
  const latest = pts.at(-1)?.pct ?? 0;
  const weekAgo = nowSec - 7 * 86_400;
  const max7 = pts.filter((p) => p.t >= weekAgo).reduce((m, p) => Math.max(m, Math.abs(p.pct)), 0);
  const fundingDay = perDay(latest);
  const funding7dMaxDay = perDay(max7);
  return {
    fundingRatePct: latest,
    fundingDay,
    funding7dMaxDay,
    fundingStressDay: Math.max(Math.abs(fundingDay), funding7dMaxDay, BET_PARAMS.phiFloor),
  };
}

/** Product minimum stake = max($5, lot rule) needs a range; this is the floor shown on cards. */
export const STAKE_LIMITS = { min: GUARDS.productMinStakeUsd, max: GUARDS.maxStakeUsd } as const;

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export interface MarketService {
  /** Throws ApiError 404 for symbols outside the MVP list. */
  snapshot(symbol: string): Promise<MarketSnapshot>;
  all(): Promise<MarketSnapshot[]>;
  /**
   * The latest `limit` candles, oldest first; with `before` (unix seconds), the `limit` candles
   * opening before it (older history for the chart's scroll-back). See {@link candleRequest} for how
   * `limit` and `before` are bucketed so only a few cache keys exist per market and timeframe.
   */
  candles(symbol: MvpSymbol, timeframe: string, limit: number, before?: number): Promise<ApiCandle[]>;
}

/**
 * What one candles request asks Phoenix for. `limit` is rounded up to the next CANDLE_LIMIT_STEP
 * (at most CANDLE_LIMIT_MAX; the extra candles are sliced off again), and `before` is snapped down to
 * its timeframe's boundary, so arbitrary values share a handful of cache keys per market and
 * timeframe. The chart's own `before` is a candle's open time, already on the boundary.
 */
export function candleRequest(timeframe: string, limit: number, before?: number): { limit: number; fetch: number; before?: number } {
  const n = Math.max(1, Math.min(CANDLE_LIMIT_MAX, Math.floor(Number.isFinite(limit) ? limit : CANDLE_LIMIT_MAX)));
  const fetch = Math.min(CANDLE_LIMIT_MAX, Math.ceil(n / CANDLE_LIMIT_STEP) * CANDLE_LIMIT_STEP);
  if (before === undefined) return { limit: n, fetch };
  const frame = CANDLE_FRAME_SEC[timeframe as keyof typeof CANDLE_FRAME_SEC] ?? 60;
  return { limit: n, fetch, before: Math.floor(before / frame) * frame };
}

/** The newest `n` candles, oldest first. */
function newestCandles(rows: readonly ApiCandle[], n: number): ApiCandle[] {
  if (!Array.isArray(rows)) return [];
  return [...rows].sort((a, b) => a.time - b.time).slice(-n);
}

export function assertMvpSymbol(raw: string): MvpSymbol {
  const s = raw.toUpperCase();
  if (!(MVP_SYMBOLS as readonly string[]).includes(s)) {
    // Never echo the raw input back (it may be markup); the list of offered markets is enough.
    throw new ApiError(404, "NOT_FOUND", `That market is not offered. Available: ${MVP_SYMBOLS.join(", ")}.`);
  }
  return s as MvpSymbol;
}

export function createMarketService(phoenix: PhoenixReader, now: () => number = Date.now): MarketService {
  const configCache = new TtlCache<{ markets: ExchangeMarketConfig[]; exchange: ExchangeStatusView }>(now);
  const statsCache = new TtlCache<MarketStats>(now);
  const markCache = new TtlCache<MarkQuote>(now);
  const candleCache = new TtlCache<ApiCandle[]>(now);
  /** Older pages (`before`), apart so paging back can't push the live candles out. Bounded (500). */
  const historyCache = new TtlCache<ApiCandle[]>(now);
  /** Last good candles per key: served when Phoenix rate-limits or fails (stale-on-error, ≤ 1 h). */
  const lastCandles = new Map<string, { value: ApiCandle[]; at: number }>();

  /**
   * Stale-on-error: when Phoenix hiccups, serve the last good value for a short, bounded time
   * instead of failing the whole page (config ≤ 10 min, σ/funding ≤ 1 h, mark ≤ 10 s).
   */
  function lastGood<V>(store: Map<string, { value: V; at: number }>, key: string, maxStaleMs: number, p: Promise<V>): Promise<V> {
    return p.then(
      (value) => {
        store.set(key, { value, at: now() });
        return value;
      },
      (err: unknown) => {
        const last = store.get(key);
        if (last && now() - last.at < maxStaleMs) return last.value;
        throw err;
      },
    );
  }
  const lastConfig = new Map<string, { value: { markets: ExchangeMarketConfig[]; exchange: ExchangeStatusView }; at: number }>();
  const lastStats = new Map<string, { value: MarketStats; at: number }>();
  const lastMark = new Map<string, { value: MarkQuote; at: number }>();

  const config = () =>
    lastGood(
      lastConfig,
      "config",
      10 * 60_000,
      configCache.getOrLoad("config", TTL.marketParamsMs, async () => {
        const [markets, exchange] = await Promise.all([phoenix.markets(), phoenix.exchangeStatus()]);
        if (!Array.isArray(markets)) throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "Phoenix sent an unexpected markets list.");
        return { markets, exchange };
      }),
    );

  const stats = (params: MarketParams) =>
    lastGood(lastStats, params.symbol, 60 * 60_000, loadStats(params));

  const loadStats = (params: MarketParams) =>
    statsCache.getOrLoad(params.symbol, TTL.marketStatsMs, async () => {
      const [candles, funding] = await Promise.all([
        phoenix.candles(params.symbol, { timeframe: SIGMA_CANDLES.timeframe, limit: SIGMA_CANDLES.limit }),
        phoenix.fundingRates(params.symbol, { limit: FUNDING_HISTORY_LIMIT }),
      ]);
      if (!Array.isArray(candles) || !Array.isArray(funding?.rates)) {
        throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `Phoenix sent unexpected history for ${params.symbol}.`);
      }
      const sorted = [...candles].sort((a, b) => a.time - b.time);
      const closes = sorted.map(markClose).filter((x) => x > 0);
      if (closes.length < SIGMA_CANDLES.minPoints) {
        throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `Not enough price history for ${params.symbol} yet.`);
      }
      return {
        sigmaDay: sigmaFromHourlyCloses(closes),
        sigmaPoints: closes.length,
        ...fundingFrom(funding.rates, params.fundingIntervalSeconds, now() / 1000),
        closes24h: closes.slice(-25),
        closes48h: closes.slice(-49),
        range24h: rangeOf(sorted.slice(-24)),
        statsAt: now(),
      };
    });

  const mark = (symbol: MvpSymbol) => lastGood(lastMark, symbol, 10_000, loadMark(symbol));

  const loadMark = (symbol: MvpSymbol) =>
    markCache.getOrLoad(symbol, TTL.markMs, async () => {
      const r = await phoenix.markPrice(symbol);
      const price = r.markPrice?.price;
      if (price === undefined || !(price > 0)) {
        throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `No mark price for ${symbol} right now.`);
      }
      return { price, slot: r.markPrice?.slot ?? r.slot };
    });

  async function snapshot(raw: string): Promise<MarketSnapshot> {
    const symbol = assertMvpSymbol(raw);
    const { markets, exchange } = await config();
    const cfg = markets.find((m) => m.symbol === symbol);
    if (!cfg) throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `Phoenix did not list ${symbol}.`);
    const params = deriveParams(cfg, symbol);
    const [s, m] = await Promise.all([stats(params), mark(symbol)]);
    return { params, stats: s, mark: m, exchange, tradable: exchange.active && params.status === "active" };
  }

  return {
    snapshot,
    all: () => Promise.all(MVP_SYMBOLS.map((s) => snapshot(s))),
    candles: (symbol, timeframe, limit, before) => {
      const r = candleRequest(timeframe, limit, before);
      if (r.before !== undefined) {
        if (r.before <= 0) return Promise.resolve([]);
        // History before a moment that has passed never changes: keep it long. A `before` in the
        // future still ends on the live candle, so it gets the live TTL.
        const final = r.before * 1000 <= now();
        const key = `${symbol}:${timeframe}:${r.fetch}:b${r.before}`;
        return historyCache
          .getOrLoad(key, final ? TTL.candleHistoryMs : TTL.candlesMs, () => phoenix.candles(symbol, { timeframe, limit: r.fetch, endTime: r.before! * 1000 - 1 }))
          .then((rows) => newestCandles(rows, r.limit));
      }
      const key = `${symbol}:${timeframe}:${r.fetch}`;
      return candleCache
        .getOrLoad(key, TTL.candlesMs, () => phoenix.candles(symbol, { timeframe, limit: r.fetch }))
        .then(
          (value) => {
            setBounded(lastCandles, key, { value, at: now() });
            return value;
          },
          (err: unknown) => {
            const last = lastCandles.get(key);
            if (last && now() - last.at < 3_600_000) return last.value;
            throw err;
          },
        )
        .then((rows) => newestCandles(rows, r.limit));
    },
  };
}
