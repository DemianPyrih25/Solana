/**
 * Fixture-backed PhoenixReader for tests: real read-only responses captured from
 * https://perp-api.phoenix.trade on 2026-12-06 (trimmed: SOL/ETH/BTC/DOGE configs, no metadata).
 * No network access in tests.
 */
import type { PhoenixReader } from "../phoenix/reader";
import { PhoenixHttpError } from "../phoenix/reader";
import type {
  ApiCandle,
  ExchangeMarketConfig,
  ExchangeStatusView,
  FundingRateHistoryResponse,
  MarkPriceResponse,
} from "../phoenix/types";
import candlesBTC from "./phoenix/candles-BTC.json";
import candlesETH from "./phoenix/candles-ETH.json";
import candlesSOL from "./phoenix/candles-SOL.json";
import fundingBTC from "./phoenix/funding-BTC.json";
import fundingETH from "./phoenix/funding-ETH.json";
import fundingSOL from "./phoenix/funding-SOL.json";
import markBTC from "./phoenix/mark-BTC.json";
import markETH from "./phoenix/mark-ETH.json";
import markSOL from "./phoenix/mark-SOL.json";
import markets from "./phoenix/markets.json";
import status from "./phoenix/status.json";

/** Fixture capture time: just after the last funding point (1796598000 s). */
export const FIXTURE_NOW_MS = 1_796_598_600_000;

const MARKS: Record<string, MarkPriceResponse> = { SOL: markSOL, ETH: markETH, BTC: markBTC };
const CANDLES: Record<string, ApiCandle[]> = { SOL: candlesSOL, ETH: candlesETH, BTC: candlesBTC };
const FUNDING: Record<string, FundingRateHistoryResponse> = {
  SOL: fundingSOL,
  ETH: fundingETH,
  BTC: fundingBTC,
};

export interface FixtureOptions {
  /** Override the mark price per symbol. */
  marks?: Partial<Record<string, number>>;
  /** Patch market configs (e.g. pause a market). */
  patchMarket?: (m: ExchangeMarketConfig) => ExchangeMarketConfig;
  exchange?: Partial<ExchangeStatusView>;
  /** Make every call fail like a Phoenix outage. */
  failing?: boolean;
}

export interface FixtureReader extends PhoenixReader {
  calls: string[];
}

export function createFixtureReader(opts: FixtureOptions = {}): FixtureReader {
  const calls: string[] = [];
  const guard = (name: string) => {
    calls.push(name);
    if (opts.failing) throw new PhoenixHttpError(503, name, "fixture outage");
  };
  const need = <T>(table: Record<string, T>, symbol: string, name: string): T => {
    const v = table[symbol];
    if (v === undefined) throw new PhoenixHttpError(404, name, `no fixture for ${symbol}`);
    return v;
  };
  return {
    calls,
    async markets() {
      guard("markets");
      const list = markets as unknown as ExchangeMarketConfig[];
      return opts.patchMarket ? list.map(opts.patchMarket) : list;
    },
    async exchangeStatus() {
      guard("exchangeStatus");
      return { ...(status as ExchangeStatusView), ...opts.exchange };
    },
    async markPrice(symbol) {
      guard(`markPrice:${symbol}`);
      const base = need(MARKS, symbol, "markPrice");
      const price = opts.marks?.[symbol];
      return price === undefined ? base : { ...base, markPrice: { price, slot: base.slot } };
    },
    async candles(symbol, { limit, endTime }) {
      guard(`candles:${symbol}`);
      const all = need(CANDLES, symbol, "candles");
      return (endTime === undefined ? all : all.filter((c) => c.time <= endTime)).slice(-limit);
    },
    async fundingRates(symbol, { limit }) {
      guard(`funding:${symbol}`);
      const r = need(FUNDING, symbol, "funding");
      return { ...r, rates: r.rates.slice(-limit) };
    },
  };
}
