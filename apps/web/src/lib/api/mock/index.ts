/**
 * MOCK ONLY: stand-ins for our API while the route handlers are being built (enabled with
 * NEXT_PUBLIC_USE_MOCKS). Prices are real Phoenix 1h mark closes captured on 2026-12-06
 * (see closes.json); bets, wallets and proof rows are illustrative examples and every screen
 * that shows them carries a "Mock data" label.
 */
import type {
  BetView,
  Candle,
  CandlesResponse,
  Direction,
  GeoResponse,
  MarketSummary,
  MarketsResponse,
  MyBetsResponse,
  ProofResponse,
  ProofRow,
  Quote,
  QuoteRequest,
  Timeframe,
} from "../types";
import closes from "./closes.json";
import { mockBet, type MockMarket } from "./model";

interface MockMarketDef extends MockMarket {
  readonly name: string;
  readonly niceStep: number;
  readonly closes: readonly number[];
}

const MARKETS: Record<string, MockMarketDef> = {
  SOL: { name: "Solana", lot: 0.01, tick: 0.01, maintenance: 0.02, maxLeverage: 25, sigma: 0.046, phi: 0.0003, phi7max: 0.00083, niceStep: 0.1, closes: closes.closes.SOL },
  ETH: { name: "Ethereum", lot: 0.001, tick: 0.1, maintenance: 0.02, maxLeverage: 25, sigma: 0.042, phi: 0.0003, phi7max: 0.0008, niceStep: 1, closes: closes.closes.ETH },
  BTC: { name: "Bitcoin", lot: 0.0001, tick: 1, maintenance: 0.0125, maxLeverage: 40, sigma: 0.032, phi: 0.0003, phi7max: 0.0007, niceStep: 10, closes: closes.closes.BTC },
};

export const MOCK_SYMBOLS = Object.keys(MARKETS);

const HOUR = 3600;

/** Deterministic PRNG (mulberry32) so mock charts are stable between renders. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function def(symbol: string): MockMarketDef {
  const d = MARKETS[symbol.toUpperCase()];
  if (!d) throw new MockNotFound(`Unknown market ${symbol}`);
  return d;
}

export class MockNotFound extends Error {}

/** The captured last close, with a slow ±0.15 % drift so live read-outs visibly move. */
export function mockMark(symbol: string, now = Date.now()): number {
  const d = def(symbol);
  const last = d.closes[d.closes.length - 1] ?? 0;
  const drift = 0.0015 * Math.sin(now / 47_000) + 0.0006 * Math.sin(now / 9_000);
  return Number((last * (1 + drift)).toFixed(Math.max(0, Math.round(-Math.log10(d.tick)))));
}

export function mockGeo(): GeoResponse {
  const country = process.env.NEXT_PUBLIC_MOCK_COUNTRY ?? "DE";
  const restricted = ["US", "CA", "GB", "UK"].includes(country.toUpperCase());
  return { country, allowed: !restricted, ...(restricted ? { reason: "Restricted region" } : {}) };
}

export function mockMarkets(now = Date.now()): MarketsResponse {
  const markets: MarketSummary[] = Object.entries(MARKETS).map(([symbol, d]) => {
    const recent = d.closes.slice(-48);
    const mark = mockMark(symbol, now);
    const dayAgo = recent[recent.length - 25] ?? recent[0] ?? mark;
    const last24 = recent.slice(-25);
    return {
      symbol,
      name: d.name,
      mark,
      change24h: mark / dayAgo - 1,
      status: "active",
      tick: d.tick,
      lot: d.lot,
      niceStep: d.niceStep,
      closes: recent,
      high24h: Math.max(...last24, mark),
      low24h: Math.min(...last24, mark),
    };
  });
  return { markets, asOf: new Date(now).toISOString() };
}

const TF_SECONDS: Record<Timeframe, number> = { "1m": 60, "5m": 300, "1h": HOUR, "4h": 4 * HOUR, "1d": 86_400 };

/** Hourly closes → OHLC ending at the current hour; finer timeframes are a seeded walk. */
export function mockCandles(symbol: string, timeframe: Timeframe, limit: number, now = Date.now()): CandlesResponse {
  const d = def(symbol);
  const step = TF_SECONDS[timeframe];
  const end = Math.floor(now / 1000 / step) * step;
  const rand = rng(seedOf(symbol + timeframe));
  let series: number[];
  if (step >= HOUR) {
    const per = step / HOUR;
    series = [];
    for (let i = d.closes.length - 1; i >= 0; i -= per) series.unshift(d.closes[i] ?? 0);
  } else {
    const n = Math.min(limit, 600);
    const last = d.closes[d.closes.length - 1] ?? 1;
    const vol = d.sigma * Math.sqrt(step / 86_400);
    series = [last];
    for (let i = 1; i < n; i++) series.unshift((series[0] ?? last) * Math.exp(-(rand() - 0.5) * 2 * vol));
  }
  series = series.slice(-limit);
  const tickDigits = Math.max(0, Math.round(-Math.log10(d.tick)));
  const r = (x: number) => Number(x.toFixed(tickDigits));
  const candles: Candle[] = series.map((close, i) => {
    const open = i === 0 ? close : (series[i - 1] ?? close);
    const wiggle = Math.abs(close - open) * 0.6 + close * d.sigma * 0.02 * rand();
    return {
      time: end - (series.length - 1 - i) * step,
      open: r(open),
      high: r(Math.max(open, close) + wiggle * rand()),
      low: r(Math.min(open, close) - wiggle * rand()),
      close: r(close),
    };
  });
  return { symbol: symbol.toUpperCase(), timeframe, candles };
}

let quoteSeq = 0;

export class MockQuoteError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function mockQuote(req: QuoteRequest, now = Date.now()): Quote {
  const d = def(req.symbol);
  const mark = mockMark(req.symbol, now);
  const snapTick = (p: number) => Math.round(p / d.tick) * d.tick;
  const upper = Number(snapTick(req.upper).toFixed(8));
  const lower = Number(snapTick(req.lower).toFixed(8));
  if (!(upper > mark) || !(lower < mark)) {
    throw new MockQuoteError("LEVELS_CROSSED", "One price must be above the current price and one below.");
  }
  if (!(req.stake >= 5) || !(req.stake <= 100)) {
    throw new MockQuoteError("INVALID_INPUT", "Stake must be between $5 and $100.");
  }
  const m = mockBet({ mark, upper, lower, stake: req.stake, direction: req.direction, market: d });
  const minDist = Math.min(m.distanceUp, m.distanceDown);
  let guard: Quote["guard"] = { level: "ok" };
  if (minDist < 0.005) guard = { level: "block", message: `Too close for ${req.symbol}: widen to at least 0.5%.` };
  else if (Math.max(m.distanceUp, m.distanceDown) > 0.5) guard = { level: "block", message: "Keep both prices within 50%." };
  else if (m.timing.p90 > 30) guard = { level: "block", message: "This could take over a month to settle. Bring the prices closer." };
  else if (!m.ok) guard = { level: "block", message: "Can't place this bet safely right now." };
  else if (m.overheadPts > 5) guard = { level: "block", message: `Too close for ${req.symbol}: widen the range.` };
  else if (m.overheadPts > 3) guard = { level: "warn", message: "Close levels cost more." };
  const { overheadPts: _o, ok: _ok, ...math } = m;
  void _o;
  void _ok;
  quoteSeq += 1;
  return {
    quoteId: `mock_q_${quoteSeq}`,
    expiresAt: new Date(now + 15_000).toISOString(),
    symbol: req.symbol.toUpperCase(),
    direction: req.direction,
    upper,
    lower,
    stake: req.stake,
    mark,
    tick: d.tick,
    ...math,
    network: { firstBetSetupSol: 0.031, setupRefundable: null, txFeeSol: 0.00003, txFeeUsd: 0.002 },
    withdrawFeeUsd: 0.5,
    guard,
    canary: false,
  };
}

function iso(now: number, minutesAgo: number): string {
  return new Date(now - minutesAgo * 60_000).toISOString();
}

const SIG = (seed: string) => {
  const r = rng(seedOf(seed));
  const abc = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  return Array.from({ length: 88 }, () => abc[Math.floor(r() * abc.length)]).join("");
};

interface ExampleBet {
  symbol: string;
  direction: Direction;
  upper: number;
  lower: number;
  stake: number;
  entry: number;
  minutesAgo: number;
}

function liveBet(id: string, b: ExampleBet, now: number): BetView {
  const d = def(b.symbol);
  const atEntry = mockBet({ mark: b.entry, upper: b.upper, lower: b.lower, stake: b.stake, direction: b.direction, market: d });
  const mark = mockMark(b.symbol, now);
  const p = b.direction === "up" ? (mark - b.lower) / (b.upper - b.lower) : (b.upper - mark) / (b.upper - b.lower);
  const rWin = atEntry.outcomes.getBackIfTarget;
  const rLose = atEntry.outcomes.getBackIfStop;
  const hold = p * rWin + (1 - p) * rLose;
  const near = Math.min(Math.abs(b.upper - mark) / mark, Math.abs(mark - b.lower) / mark) < 0.02;
  const nearTarget = near && (b.direction === "up" ? b.upper - mark < mark - b.lower : mark - b.lower < b.upper - mark);
  return {
    id,
    code: id.slice(-6),
    symbol: b.symbol,
    direction: b.direction,
    upper: b.upper,
    lower: b.lower,
    stake: b.stake,
    entryPrice: b.entry,
    chanceAtEntry: atEntry.chance,
    status: near ? (nearTarget ? "NEAR_TARGET" : "NEAR_STOP") : "OPEN",
    openedAt: iso(now, b.minutesAgo),
    settledAt: null,
    mark,
    liveChance: p,
    cashOutValue: hold + 0.04,
    holdValue: hold,
    getBackIfTarget: rWin,
    getBackIfStop: rLose,
    fundingSoFar: 0.02,
    openSig: SIG(id),
    closeSig: null,
    isCanary: false,
  };
}

function settledBet(id: string, b: ExampleBet, status: BetView["status"], returned: number, now: number, settledMinutesAgo: number): BetView {
  const d = def(b.symbol);
  const atEntry = mockBet({ mark: b.entry, upper: b.upper, lower: b.lower, stake: b.stake, direction: b.direction, market: d });
  return {
    id,
    code: id.slice(-6),
    symbol: b.symbol,
    direction: b.direction,
    upper: b.upper,
    lower: b.lower,
    stake: b.stake,
    entryPrice: b.entry,
    chanceAtEntry: atEntry.chance,
    status,
    openedAt: iso(now, b.minutesAgo),
    settledAt: iso(now, settledMinutesAgo),
    getBackIfTarget: atEntry.outcomes.getBackIfTarget,
    getBackIfStop: atEntry.outcomes.getBackIfStop,
    returned,
    openSig: SIG(id),
    closeSig: SIG(`${id}:close`),
    isCanary: false,
  };
}

/**
 * Get-back amounts of an example bet on other levels or another entry (the /bets preview places the
 * example bets on the live feed: components/bets/example-live.ts). Example data only.
 */
export function mockExampleOutcomes(b: { symbol: string; direction: Direction; upper: number; lower: number; stake: number; entry: number }) {
  const m = mockBet({ mark: b.entry, upper: b.upper, lower: b.lower, stake: b.stake, direction: b.direction, market: def(b.symbol) });
  return { getBackIfTarget: m.outcomes.getBackIfTarget, getBackIfStop: m.outcomes.getBackIfStop };
}

export function mockMyBets(now = Date.now()): MyBetsResponse {
  const open = [
    liveBet("mock_bet_btc1", { symbol: "BTC", direction: "up", upper: 47_500, lower: 44_000, stake: 10, entry: 45_200, minutesAgo: 1460 }, now),
    liveBet("mock_bet_eth1", { symbol: "ETH", direction: "up", upper: 1_600, lower: 1_350, stake: 50, entry: 1_480, minutesAgo: 1300 }, now),
    liveBet("mock_bet_sol1", { symbol: "SOL", direction: "up", upper: 66, lower: 57, stake: 20, entry: 59.5, minutesAgo: 420 }, now),
  ];
  const sol2 = { symbol: "SOL", direction: "up" as const, upper: 60, lower: 54, stake: 20, entry: 57.58, minutesAgo: 3000 };
  const eth2 = { symbol: "ETH", direction: "up" as const, upper: 1_700, lower: 1_500, stake: 15, entry: 1_560, minutesAgo: 5000 };
  const sol3 = { symbol: "SOL", direction: "down" as const, upper: 75, lower: 66, stake: 10, entry: 71.72, minutesAgo: 5600 };
  const settled = [
    settledBet("mock_bet_sol2", sol2, "WON", mockBet({ ...sol2, mark: sol2.entry, market: def("SOL") }).outcomes.getBackIfTarget, now, 1800),
    settledBet("mock_bet_eth2", eth2, "LOST_STOP", mockBet({ ...eth2, mark: eth2.entry, market: def("ETH") }).outcomes.getBackIfStop, now, 4300),
    settledBet("mock_bet_sol3", sol3, "CASHED_OUT", 8.12, now, 4400),
  ];
  return { bets: [...open, ...settled], balance: 248.6 };
}

export function mockProof(now = Date.now()): ProofResponse {
  const bets = mockMyBets(now).bets;
  const wallets = ["8xQ2Lm7vRk4TnPf2Ka", "Dm4hY2bWq8sNc91Lp", "3FzKd9eRt2Ux7kQ7w", "Hn2aP5wLs8Gv77Ra", "9VbXr3Tq1Zm8Pq3e", "7xKpQ4mN2vB8c3fA9"];
  const rows: ProofRow[] = bets.map((b, i) => ({
    id: b.id,
    symbol: b.symbol,
    direction: b.direction,
    upper: b.upper,
    lower: b.lower,
    stake: b.stake,
    wallet: wallets[i % wallets.length] ?? "unknown",
    status: b.status,
    openedAt: b.openedAt,
    settledAt: b.settledAt,
    result: b.returned === undefined ? null : b.returned - b.stake,
    openSig: b.openSig ?? "",
    closeSig: b.closeSig,
    isCanary: i === 2,
  }));
  return {
    rows,
    counts: {
      bets: rows.length,
      wallets: new Set(rows.map((r) => r.wallet)).size,
      settled: rows.filter((r) => r.settledAt).length,
      liquidations: rows.filter((r) => r.status === "LOST_LIQUIDATED").length,
      canary: rows.filter((r) => r.isCanary).length,
    },
    asOf: new Date(now).toISOString(),
  };
}
