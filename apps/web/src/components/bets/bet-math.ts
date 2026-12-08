import type { BetView } from "@/lib/api/types";
import { isSettled } from "@/lib/bet-status";

/**
 * Display math for My Bets (08/09/M7/M8). Numbers always come from the API (live chance, cash-out
 * value, get-back amounts); these helpers only place them (target vs floor, distances) and
 * interpolate the "what if" rows between the two settlement amounts the engine returned.
 */

const TICK: Readonly<Record<string, number>> = { SOL: 0.01, ETH: 0.1, BTC: 1, SUI: 0.0001, HYPE: 0.001, JUP: 0.0001, DOGE: 0.00001, XRP: 0.001 };
export const tickOf = (symbol: string, fromMarket?: number) => fromMarket ?? TICK[symbol] ?? 0.01;

export const targetOf = (b: Pick<BetView, "direction" | "upper" | "lower">) => (b.direction === "up" ? b.upper : b.lower);
export const floorOf = (b: Pick<BetView, "direction" | "upper" | "lower">) => (b.direction === "up" ? b.lower : b.upper);

/** Share of the way from the floor to the target at `p` (the driftless "chance from price distance"). */
export function chanceAt(b: Pick<BetView, "direction" | "upper" | "lower">, p: number): number {
  const t = targetOf(b);
  const f = floorOf(b);
  if (t === f) return 0;
  return Math.min(1, Math.max(0, (p - f) / (t - f)));
}

/**
 * What the bet is worth if closed at `p`: the position is linear in price, so between the floor
 * (get back `getBackIfStop`) and the target (get back `getBackIfTarget`) it interpolates.
 */
export function worthAt(b: Pick<BetView, "direction" | "upper" | "lower" | "getBackIfTarget" | "getBackIfStop">, p: number): number {
  const c = chanceAt(b, p);
  return b.getBackIfStop + c * (b.getBackIfTarget - b.getBackIfStop);
}

/**
 * What holding is worth on average at `chance`: back if wrong + chance × (back if right − back if
 * wrong). An average of the two quoted outcomes, not the cash-out value (that closes the position at
 * the live mark, fees in, core cashOut()), so the screens show it as "≈" or "hold, avg", never "=".
 */
export function holdAverage(b: Pick<BetView, "getBackIfTarget" | "getBackIfStop">, chance: number): number {
  return b.getBackIfStop + chance * (b.getBackIfTarget - b.getBackIfStop);
}

/** The live chance the API sent, else the price-distance chance at the mark, else the entry chance. */
export function liveChanceOf(b: BetView): number | null {
  if (b.liveChance != null) return b.liveChance;
  if (b.mark != null) return chanceAt(b, b.mark);
  return null;
}

/** Distances from the mark to each level, in USD and as a fraction of the mark. */
export function distancesOf(b: BetView): { target: number; floor: number; targetFrac: number; floorFrac: number } | null {
  if (b.mark == null || !(b.mark > 0)) return null;
  const t = Math.abs(targetOf(b) - b.mark);
  const f = Math.abs(b.mark - floorOf(b));
  return { target: t, floor: f, targetFrac: t / b.mark, floorFrac: f / b.mark };
}

/** Smallest distance (fraction of mark) to either level: for "closest to a level" sorting and filters. */
export function nearestFrac(b: BetView): number {
  const d = distancesOf(b);
  return d ? Math.min(d.targetFrac, d.floorFrac) : Number.POSITIVE_INFINITY;
}

/**
 * Position size estimated from the two settlement amounts: the value moves by
 * (getBackIfTarget − getBackIfStop) across the |target − floor| price span (fees roughly cancel).
 */
export function sizeEstimate(b: BetView): { size: number; notional: number; leverage: number } | null {
  const span = Math.abs(targetOf(b) - floorOf(b));
  const entry = b.entryPrice;
  if (!(span > 0) || entry == null) return null;
  const size = (b.getBackIfTarget - b.getBackIfStop) / span;
  if (!(size > 0)) return null;
  const notional = size * entry;
  return { size, notional, leverage: b.stake > 0 ? notional / b.stake : 0 };
}

export type SettledKind = "won" | "lost" | "cashed" | "void";
export function settledKind(b: BetView): SettledKind {
  switch (b.status) {
    case "WON":
      return "won";
    case "LOST_STOP":
    case "LOST_LIQUIDATED":
      return "lost";
    case "CASHED_OUT":
    case "CLOSED_EXTERNALLY":
    case "CLOSED_BY_EXCHANGE":
      return "cashed";
    default:
      return "void";
  }
}

/**
 * What a settled bet actually paid back: the returned amount (won → the target payout, stopped → the
 * floor payout, cashed out → the cash-out amount). A floor gapped through with nothing returned is $0.
 * Never the quoted "back if right" of a bet that didn't win. null while open or when unknown.
 */
export function returnedOf(b: Pick<BetView, "status" | "returned">): number | null {
  if (b.returned != null) return b.returned;
  return b.status === "LOST_LIQUIDATED" ? 0 : null;
}

/** The settled P&L: returned − stake (the API's `result` when it sent one). */
export const resultOf = (b: BetView): number | null => {
  if (b.result != null) return b.result;
  const back = returnedOf(b);
  return back != null ? back - b.stake : null;
};

/** Portfolio numbers for the summary row and the night bar. */
export function portfolio(all: readonly BetView[]) {
  const open = all.filter((b) => !isSettled(b.status));
  const settled = all.filter((b) => isSettled(b.status) && b.status !== "FAILED_OPEN" && b.status !== "ERROR_REVERSED");
  const atStake = open.reduce((s, b) => s + b.stake, 0);
  const valued = open.filter((b) => b.cashOutValue != null);
  const worth = valued.reduce((s, b) => s + (b.cashOutValue ?? 0), 0);
  const worthStake = valued.reduce((s, b) => s + b.stake, 0);
  const ifAllHit = open.reduce((s, b) => s + (b.getBackIfTarget - b.stake), 0);
  const results = settled.map(resultOf).filter((r): r is number => r !== null);
  const pnl = results.reduce((s, r) => s + r, 0);
  const settledStake = settled.reduce((s, b) => s + b.stake, 0);
  const won = settled.filter((b) => settledKind(b) === "won").length;
  return { open, settled, atStake, valued, worth, worthStake, ifAllHit, pnl, settledStake, won };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** "Dec 5" (UTC). */
export function dayUtc(iso: string): string {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
/** "Dec 5, 12:00" (UTC). */
export function dayTimeUtc(iso: string): string {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}
/** "DEC 6 · 09:09" (UTC), for the activity time column. */
export function stampUtc(iso: string | number): string {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]?.toUpperCase()} ${d.getUTCDate()} · ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}
/** "17:00:04" (local clock of the last live update). */
export function clock(ms: number): string {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}
/** "PORTFOLIO · DEC 6, 2026". */
export function longDay(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]?.toUpperCase()} ${d.getDate()}, ${d.getFullYear()}`;
}

const WORDS = ["No calls", "One call", "Two calls", "Three calls", "Four calls", "Five calls", "Six calls", "Seven calls", "Eight calls", "Nine calls"];
export const callsWord = (n: number) => WORDS[n] ?? `${n} calls`;

/** Full asset names for the detail header. */
const NAMES: Readonly<Record<string, string>> = { SOL: "Solana", BTC: "Bitcoin", ETH: "Ethereum", SUI: "Sui", HYPE: "Hyperliquid", JUP: "Jupiter", DOGE: "Dogecoin", XRP: "XRP" };
export const assetName = (symbol: string) => NAMES[symbol] ?? symbol;

/** Short signature "4hTq…x2Lw". */
export const shortSig = (sig: string) => (sig.length > 10 ? `${sig.slice(0, 4)}…${sig.slice(-4)}` : sig);
