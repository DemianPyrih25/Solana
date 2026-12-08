/** Test helpers: golden-case mapping and a seeded PRNG (no runtime deps). */
import { quote, type MarketParams, type MarketState, type Quote, type QuoteInput } from "../src/index";

export interface GoldenInput {
  P0: number;
  U: number;
  L: number;
  C: number;
  direction: "up" | "down";
  lot: number;
  tick: number;
  m: number;
  Lmax: number;
  sig: number;
  phi: number;
  phi7max: number;
  symbol?: string;
}

export const TAKER = 0.00035;

export function marketOf(g: GoldenInput): MarketParams {
  return { symbol: g.symbol ?? "SOL", lot: g.lot, tick: g.tick, maintenance: g.m, maxLeverage: g.Lmax, takerFee: TAKER };
}

export function stateOf(g: GoldenInput): MarketState {
  return { mark: g.P0, sigma: g.sig, fundingPerDay: g.phi, funding7dMaxPerDay: g.phi7max };
}

export function quoteInputOf(g: GoldenInput, extra: Partial<QuoteInput> = {}): QuoteInput {
  return {
    direction: g.direction,
    upper: g.U,
    lower: g.L,
    stake: g.C,
    market: marketOf(g),
    state: stateOf(g),
    snapLevels: false,
    suggestWiden: false,
    ...extra,
  };
}

/** quote() that must not be rejected. */
export function mustQuote(i: QuoteInput): Quote {
  const r = quote(i);
  if (r.kind !== "quote") throw new Error(`unexpected rejection: ${JSON.stringify(r.issues)}`);
  return r;
}

/** Mulberry32: small deterministic PRNG for property tests. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    uniform: (lo: number, hi: number) => lo + (hi - lo) * next(),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T,
  };
}
