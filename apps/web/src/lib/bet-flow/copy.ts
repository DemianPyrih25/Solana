/**
 * Review-sheet and success-card copy for the bet flow, generated from the server's describe helper
 * (PLAN §1.5, §4.5, §7.3). Vocabulary per §5.3: no leverage / long / short / margin / perp words.
 */
import type { BetDescribe } from "../api-types";
import { level, pct, usd } from "../format";

/** What the bet transaction does, in order, in plain words. */
export function txSteps(d: BetDescribe): string[] {
  const steps: string[] = [];
  if (d.deposit.needed) steps.push(`Moves ${usd(d.deposit.usd)} USDC from your wallet into your Before balance on Phoenix.`);
  steps.push(`Puts your ${usd(d.stakeUsd)} stake in a separate Phoenix account just for this bet, so the most you can lose is the stake.`);
  steps.push(`Opens the bet on Phoenix's order book and attaches both exits: one at ${level(d.target)}, one at ${level(d.stop)}. Whichever price comes first settles it.`);
  steps.push(`Tags the transaction "${d.tx.memo}" so Before can find it.`);
  return steps;
}

/** Both outcomes, always together: "If $70 first: get back ~$21.79 · If $58 first: get back $3.58". */
export function bothOutcomes(d: Pick<BetDescribe, "target" | "stop" | "getBackIfTarget" | "getBackIfStop">): string {
  return `If ${level(d.target)} first: get back ~${usd(d.getBackIfTarget)} · If ${level(d.stop)} first: get back ${usd(d.getBackIfStop)}`;
}

/** Share text for the success card (the link goes to /b/{code}). */
export function shareText(d: Pick<BetDescribe, "symbol" | "target" | "stop" | "chance">): string {
  return `I bet ${d.symbol} hits ${level(d.target)} before ${level(d.stop)} (${pct(d.chance)} chance) on Before.`;
}
