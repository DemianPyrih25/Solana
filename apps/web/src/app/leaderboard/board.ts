/**
 * Leaderboard read model (screen 10, VHh9f): callers ranked by realised P&L from settled and
 * cashed-out bets in a window. Real bets only — confirmed on chain, never canary or demo rows.
 * Wallets are shown truncated, like /proof.
 */
import type { BetRecord } from "@/server/bets/model";
import { priceOf, usdFromNative } from "@/server/bets/model";
import { truncateWallet } from "@/server/bets/views";
import { CASHED_OUT_STATUSES, STOPPED_STATUSES, WON_STATUSES, winRateOf } from "@/lib/win-rate";

export const PERIODS = [
  { id: "24h", label: "24h", eyebrow: "24 hours", ms: 86_400_000 },
  { id: "7d", label: "7d", eyebrow: "7 days", ms: 7 * 86_400_000 },
  { id: "30d", label: "30d", eyebrow: "30 days", ms: 30 * 86_400_000 },
  { id: "all", label: "All time", eyebrow: "All time", ms: null },
] as const;
export type PeriodId = (typeof PERIODS)[number]["id"];

export const isPeriod = (v: unknown): v is PeriodId => PERIODS.some((p) => p.id === v);

/** A call as the mockup prints it: target first ("$46k before $43k?"). */
export interface Call {
  readonly symbol: string;
  readonly target: number;
  readonly stop: number;
  readonly result: number;
}

export interface Caller {
  readonly rank: number;
  readonly wallet: string;
  /** Display name ("@meridian"). Only the dev sample has one; real players show their wallet. */
  readonly handle?: string | null;
  /** Avatar letters for the sample handles ("@ridgeline" → "RL"); real rows use the wallet's. */
  readonly initials?: string | null;
  readonly pnl: number;
  /** Bets opened in the window. */
  readonly bets: number;
  /** Settled with a result in the window (won + stopped + cashed out): P&L is over these. */
  readonly settled: number;
  readonly won: number;
  /** Settled at the floor (incl. gapped through it). */
  readonly stopped: number;
  /** Cashed out before either level: not a loss, not in the win rate. */
  readonly cashedOut: number;
  /** won / (won + stopped): only bets settled at a level count (lib/win-rate). */
  readonly winRate: number | null;
  readonly best: Call | null;
  /** Places moved since the previous window: positive = up; "new" = not ranked before; null = n/a. */
  readonly move: number | "new" | null;
}

export interface Board {
  readonly period: PeriodId;
  /** ISO bounds of the window (from = null for all time). */
  readonly from: string | null;
  readonly to: string;
  readonly callers: readonly Caller[];
  /** True when the rows are the labelled example (no real players yet, or the dev ?sample=1 preview). */
  readonly sample: boolean;
}

/** Settled with a result (losses by liquidation count too: the stake was lost). */
const RESULT_STATUSES = new Set(["WON", "LOST_STOP", "CASHED_OUT", "LOST_LIQUIDATED"]);

function resultOf(b: BetRecord): number | null {
  const returned = usdFromNative(b.returnedNative);
  if (returned === null) return b.status === "LOST_LIQUIDATED" ? -Number(b.stakeNative) / 1e6 : null;
  return returned - Number(b.stakeNative) / 1e6;
}

function callOf(b: BetRecord, result: number): Call {
  const upper = priceOf(b.upperTicks, b.tickUsd);
  const lower = priceOf(b.lowerTicks, b.tickUsd);
  const up = b.direction === "up_first";
  return { symbol: b.symbol, target: up ? upper : lower, stop: up ? lower : upper, result };
}

function rank(bets: readonly BetRecord[], from: number | null, to: number): Omit<Caller, "rank" | "move">[] {
  const by = new Map<string, { pnl: number; bets: number; settled: number; won: number; stopped: number; cashedOut: number; best: Call | null }>();
  const row = (w: string) => {
    let r = by.get(w);
    if (!r) by.set(w, (r = { pnl: 0, bets: 0, settled: 0, won: 0, stopped: 0, cashedOut: 0, best: null }));
    return r;
  };
  const inWindow = (d: Date | null) => d !== null && d.getTime() <= to && (from === null || d.getTime() > from);
  for (const b of bets) {
    if (inWindow(b.openedAt)) row(b.wallet).bets += 1;
    if (!RESULT_STATUSES.has(b.status) || !inWindow(b.settledAt)) continue;
    const res = resultOf(b);
    if (res === null) continue;
    const r = row(b.wallet);
    r.pnl += res;
    r.settled += 1;
    if (WON_STATUSES.has(b.status)) r.won += 1;
    else if (STOPPED_STATUSES.has(b.status)) r.stopped += 1;
    else if (CASHED_OUT_STATUSES.has(b.status)) r.cashedOut += 1;
    if (!r.best || res > r.best.result) r.best = callOf(b, res);
  }
  return [...by.entries()]
    .filter(([, r]) => r.settled > 0)
    .map(([w, r]) => ({
      wallet: truncateWallet(w),
      pnl: r.pnl,
      bets: r.bets,
      settled: r.settled,
      won: r.won,
      stopped: r.stopped,
      cashedOut: r.cashedOut,
      winRate: winRateOf(r.won, r.stopped),
      best: r.best,
    }))
    .sort((a, b) => b.pnl - a.pnl || b.settled - a.settled);
}

export function buildBoard(all: readonly BetRecord[], period: PeriodId, now: number): Board {
  const bets = all.filter((b) => !b.isCanary && !b.isDemo && b.openedAt !== null);
  const span = PERIODS.find((p) => p.id === period)!.ms;
  const from = span === null ? null : now - span;
  const current = rank(bets, from, now);
  const before = span === null ? null : rank(bets, now - 2 * span, now - span);
  const prevRank = new Map(before?.map((c, i) => [c.wallet, i + 1]) ?? []);
  return {
    period,
    from: from === null ? null : new Date(from).toISOString(),
    to: new Date(now).toISOString(),
    callers: current.map((c, i) => {
      const prev = prevRank.get(c.wallet);
      return { ...c, rank: i + 1, move: before === null ? null : prev === undefined ? "new" : prev - (i + 1) };
    }),
    sample: false,
  };
}

/**
 * The mockup's example callers. Shown, labelled "Example" / "sample data" on the page, while no real
 * bet has settled yet (any window), and in the dev preview `/leaderboard?sample=1`. Never mixed with
 * real players: as soon as one real bet settles, the board is real only.
 */
const INITIALS: Record<string, string> = {
  "@fernwood": "FW",
  "@anselm.sol": "AN",
  "@quietmoney": "QM",
  "@ridgeline": "RL",
  "@parallax": "PX",
  "@kestrel": "KS",
  "@tidewater": "TW",
};

export function sampleBoard(period: PeriodId, now: number): Board {
  const rows: [string, string, number, number, number, number, string, number, number, number, number | "new" | null][] = [
    ["@meridian", "7xQd…a1Fz", 4812.4, 64, 64, 31, "SOL", 56, 66, 1220.59, 0],
    ["@lowtide", "9fRe…Q2mT", 3105.75, 38, 38, 17, "BTC", 46_000, 43_000, 450, 0],
    ["@cartographer", "3kLm…Wv8p", 2640.1, 112, 112, 58, "ETH", 1420, 1300, 360, 0],
    ["@fernwood", "Fw8d…n2Qa", 1988.3, 27, 27, 13, "SUI", 0.59, 0.55, 210, 2],
    ["@anselm.sol", "An5s…ol9K", 1702.85, 51, 51, 22, "SOL", 62, 55, 180, -1],
    ["@quietmoney", "Qm3y…7tRe", 1455, 19, 19, 10, "XRP", 0.77, 0.7, 160, 5],
    ["@ridgeline", "Rg2l…e8Ln", 1210.6, 73, 73, 30, "HYPE", 60, 55, 140, null],
    ["@parallax", "Px4l…aX1x", 1048.2, 44, 44, 20, "BTC", 46_000, 43_000, 120, -3],
    ["@kestrel", "Ks7t…r3El", 932.75, 31, 31, 14, "SOL", 60, 54, 110, 1],
    ["@tidewater", "Tw9d…w2Tr", 887.1, 22, 22, 12, "ETH", 1420, 1300, 100, "new"],
  ];
  const span = PERIODS.find((p) => p.id === period)!.ms;
  return {
    period,
    from: span === null ? null : new Date(now - span).toISOString(),
    to: new Date(now).toISOString(),
    callers: rows.map(([handle, wallet, pnl, bets, settled, won, symbol, target, stop, result, move], i) => ({
      rank: i + 1,
      wallet,
      handle,
      initials: INITIALS[handle] ?? null,
      pnl,
      bets,
      settled,
      won,
      // The example rows have no cash-outs: every settled call hit a level.
      stopped: settled - won,
      cashedOut: 0,
      winRate: winRateOf(won, settled - won),
      best: { symbol, target, stop, result },
      move,
    })),
    sample: true,
  };
}
