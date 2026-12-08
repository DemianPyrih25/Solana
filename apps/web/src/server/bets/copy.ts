/**
 * User-facing copy for bet build / views (PLAN §1.5, §4.5, §4.9, §5.3). Rules: always show BOTH
 * get-back amounts; the chance is labelled "from price distance"; fees/funding and network costs
 * are separate lines; never "leverage", "long/short", "liquidation", "PnL" on main lines.
 */
import { OFF_STAKE_COSTS } from "../config";
import type { BetDirection } from "@/lib/api-types";
import type { BetStatus } from "./model";

export const money = (x: number): string => `$${(Math.round(x * 100) / 100).toFixed(2)}`;

/** Prices as PLAN writes them: "$70", "$62.03", "$1,436.9". */
export function price(x: number): string {
  const r = Math.round(x * 1e6) / 1e6;
  const s = Number.isInteger(r)
    ? r.toLocaleString("en-US")
    : r.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  return `$${s}`;
}

export const pct1 = (x: number): string => `${(x * 100).toFixed(1)}%`;

export function levelsOf(direction: BetDirection, upper: number, lower: number) {
  const up = direction === "up_first";
  return { target: up ? upper : lower, stop: up ? lower : upper };
}

export function question(symbol: string, direction: BetDirection, upper: number, lower: number): string {
  const { target, stop } = levelsOf(direction, upper, lower);
  return `Will ${symbol} hit ${price(target)} before ${price(stop)}?`;
}

export function chanceLabel(chance: number): string {
  return `${pct1(chance)} chance (from price distance)`;
}

/** "If $70 first: get back $21.79 · If $58 first: get back $3.58" (both amounts, always). */
export function bothAmounts(direction: BetDirection, upper: number, lower: number, ifTarget: number, ifStop: number): string {
  const { target, stop } = levelsOf(direction, upper, lower);
  return `If ${price(target)} first: get back ${money(ifTarget)} · If ${price(stop)} first: get back ${money(ifStop)}`;
}

export function medianLine(days: number): string {
  if (!(days > 0)) return "";
  if (days < 1) return `Half of bets like this settle within ~${Math.max(1, Math.round(days * 24))} h`;
  return `Half of bets like this settle within ~${Math.round(days * 10) / 10} days`;
}

export const WHERE_IS_MY_MONEY = `Proceeds go to your Before balance (your Phoenix account), not straight to your wallet. Withdrawing to your wallet costs ${money(OFF_STAKE_COSTS.withdrawFeeUsd)} (Phoenix fee) and may be queued.`;

/** One-line status copy for a bet card (§4.9 "User sees"). */
export function statusLine(i: {
  status: BetStatus;
  direction: BetDirection;
  upper: number;
  lower: number;
  stake: number;
  returned: number | null;
  openDays?: number | null;
  fundingSoFar?: number | null;
}): string {
  const { target, stop } = levelsOf(i.direction, i.upper, i.lower);
  const r = i.returned ?? 0;
  switch (i.status) {
    case "QUOTED":
    case "PENDING":
      return "Placing…";
    case "PENDING_UNKNOWN":
      return "Checking your bet…";
    case "FAILED_OPEN":
      return "Not placed. Nothing was charged.";
    case "OPEN":
      return `Live: ${price(target)} or ${price(stop)}, whichever comes first.`;
    case "NEAR_TARGET":
      return `Close to ${price(target)}.`;
    case "NEAR_STOP":
      return `Close to ${price(stop)}.`;
    case "TRIGGER_STUCK":
      return "Target reached, tap to collect.";
    case "LIQ_RISK":
      return "Cash out recommended.";
    case "LONG_OPEN":
      return `Still open after ${Math.floor(i.openDays ?? 0)} days · funding so far ${money(i.fundingSoFar ?? 0)} · Cash out or keep.`;
    case "MARKET_HALTED":
      return "Market paused by the exchange. Your bet waits.";
    case "WON":
      return `Won · your ${money(r)} is in your Before balance · Withdraw`;
    case "LOST_STOP":
      return `Stopped at ${price(stop)} · ${money(r)} returned to your Before balance`;
    case "LOST_LIQUIDATED":
      // Phoenix can leave collateral after a liquidation: never say "lost your stake" when
      // money came back (the card shows the returned amount next to this line).
      return r >= 0.005
        ? `Price gapped past your stop · ${money(r)} returned to your Before balance. Never more than your ${money(i.stake)} stake at risk.`
        : `Price gapped past your stop. You lost your ${money(i.stake)} stake, nothing more.`;
    case "CASHED_OUT":
      return `Cashed out ${money(r)}`;
    case "CLOSED_EXTERNALLY":
      return "Closed outside Before";
    case "CLOSED_BY_EXCHANGE":
      return "Closed by exchange";
    case "ERROR_REVERSED":
      return "Something unexpected happened to this bet. We are looking into it.";
  }
}
