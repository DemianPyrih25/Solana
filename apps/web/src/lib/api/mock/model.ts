/**
 * MOCK ONLY. A compact port of PLAN Appendix A (`bet.py`) so the ticket shows realistic numbers
 * while NEXT_PUBLIC_USE_MOCKS is on. The real numbers come from POST /api/quote (server math);
 * never use this module for anything a user acts on.
 */
import type { Direction, Quote } from "../types";

const TAKER = 0.00035;
const BUILDER = 0.0005;
const F = TAKER + BUILDER;
const DELTA = 0.01;
const EPS = 0.003;
const S_TP = 0.0002;
const S_SL = 0.0005;
const PHI_FLOOR = 0.001;
const SL_BAND = 0.05;
const TP_BAND = 0.005;

export interface MockMarket {
  readonly lot: number;
  readonly tick: number;
  readonly maintenance: number;
  readonly maxLeverage: number;
  readonly sigma: number;
  readonly phi: number;
  readonly phi7max: number;
}

function survival(a: number, b: number, sig: number, t: number): number {
  const w = a + b;
  let s = 0;
  for (let n = 1; n < 400; n += 2) {
    s += (4 / (n * Math.PI)) * Math.sin((n * Math.PI * b) / w) * Math.exp((-((n * Math.PI) ** 2) * sig * sig * t) / (2 * w * w));
  }
  return s;
}

function quantile(a: number, b: number, sig: number, p: number): number {
  let lo = 0;
  let hi = ((a * b) / sig ** 2) * 50;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (1 - survival(a, b, sig, mid) < p) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface MockBetInput {
  readonly mark: number;
  readonly upper: number;
  readonly lower: number;
  readonly stake: number;
  readonly direction: Direction;
  readonly market: MockMarket;
}

/** Appendix A `bet()`; returns the fields of {@link Quote} that depend on the math. */
export function mockBet(i: MockBetInput) {
  const { mark: P0, upper: U, lower: L, stake: C, direction, market } = i;
  const { lot, tick, maintenance: m, maxLeverage: Lmax, sigma: sig, phi, phi7max } = market;
  const up = direction === "up";
  const P = up ? (P0 - L) / (U - L) : (U - P0) / (U - L);
  const a = Math.log(U / P0);
  const b = Math.log(P0 / L);
  const w = a + b;
  const eup = (w * w - b * b) / (3 * sig ** 2);
  const edn = (b * (2 * w - b)) / (3 * sig ** 2);
  const H = quantile(a, b, sig, 0.9);
  const phis = Math.max(Math.abs(phi), Math.abs(phi7max), PHI_FLOOR);

  const Pin = up ? P0 * (1 + EPS) : P0 * (1 - EPS);
  const bound = up ? L * (1 - DELTA) : U * (1 + DELTA);
  const D = up
    ? 1 - bound / Pin + ((m + F) * bound) / Pin + F + phis * H
    : bound / Pin - 1 + ((m + F) * bound) / Pin + F + phis * H;
  const N = Math.min(C / D, (C * Lmax) / (1 + F * Lmax));
  const lots = Math.floor(N / (Pin * lot) + 1e-9);
  const q = lots * lot;
  const Nw = q * Pin;
  const liq0 = up ? (q * Pin - (C - F * Nw)) / (q * (1 - m)) : (q * Pin + C - F * Nw) / (q * (1 + m));
  const liqH = up
    ? (q * Pin - (C - F * Nw - phis * Nw * H)) / (q * (1 - m))
    : (q * Pin + C - F * Nw - phis * Nw * H) / (q * (1 + m));
  const bk = up
    ? (q * Pin - (C - F * Nw - phis * Nw * H)) / (q * (1 - F))
    : (q * Pin + C - F * Nw - phis * Nw * H) / (q * (1 + F));
  const sl = up
    ? Math.max(Math.floor((L * (1 - SL_BAND)) / tick), Math.ceil((bk * 1.001) / tick)) * tick
    : Math.min(Math.ceil((U * (1 + SL_BAND)) / tick), Math.floor((bk * 0.999) / tick)) * tick;

  const N0 = q * P0;
  let W: number;
  let Wmin: number;
  let Lo: number;
  let fees: { open: number; closeAtTarget: number; closeAtStop: number };
  let funding: { ifTarget: number; ifStop: number };
  if (up) {
    const xu = U * (1 - S_TP);
    const xl = L * (1 - S_SL);
    const xuMin = U * (1 - TP_BAND);
    W = q * (xu - P0) - F * N0 - F * q * xu - phi * N0 * eup;
    Wmin = q * (xuMin - P0) - F * N0 - F * q * xuMin - phi * N0 * eup;
    Lo = Math.min(C, q * (P0 - xl) + F * N0 + F * q * xl + phi * N0 * edn);
    fees = { open: F * N0, closeAtTarget: F * q * xu, closeAtStop: F * q * xl };
    funding = { ifTarget: phi * N0 * eup, ifStop: phi * N0 * edn };
  } else {
    const xl = L * (1 + S_TP);
    const xu = U * (1 + S_SL);
    const xlMin = L * (1 + TP_BAND);
    W = q * (P0 - xl) - F * N0 - F * q * xl + phi * N0 * edn;
    Wmin = q * (P0 - xlMin) - F * N0 - F * q * xlMin + phi * N0 * edn;
    Lo = Math.min(C, q * (xu - P0) + F * N0 + F * q * xu - phi * N0 * eup);
    fees = { open: F * N0, closeAtTarget: F * q * xl, closeAtStop: F * q * xu };
    funding = { ifTarget: -phi * N0 * edn, ifStop: -phi * N0 * eup };
  }
  const cost = -(P * W - (1 - P) * Lo);

  return {
    chance: P,
    distanceUp: (U - P0) / P0,
    distanceDown: (P0 - L) / P0,
    timing: {
      mean: (a * b) / sig ** 2,
      median: quantile(a, b, sig, 0.5),
      p90: H,
      within1d: 1 - survival(a, b, sig, 1),
      within7d: 1 - survival(a, b, sig, 7),
    },
    outcomes: {
      getBackIfTarget: C + W,
      getBackIfTargetMin: C + Wmin,
      getBackIfStop: C - Lo,
      worstCase: 0 as const,
      cost,
      fees,
      funding,
      win: W,
      loss: Lo,
      pi: Lo / (W + Lo),
      notional: N0,
      leverage: N0 / C,
    },
    sizing: {
      size: q,
      lots,
      liqAtEntry: liq0,
      liqAfterFunding: liqH,
      liqBound: bound,
      bankruptcy: bk,
      stopExecution: sl,
      stressedFundingPerDay: phis,
    },
    /** Overhead π − P in probability points (§4.3.4). */
    overheadPts: (Lo / (W + Lo) - P) * 100,
    ok: up ? liqH <= bound : liqH >= bound,
  } satisfies Partial<Quote> & { overheadPts: number; ok: boolean };
}
