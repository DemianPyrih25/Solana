import { usd } from "./format";

/** The two engine amounts every outcome line is built from (quote.outcomes, net of fees and funding). */
export interface OutcomeAmounts {
  /** R_win: what comes back if the target is touched first. */
  readonly getBackIfTarget: number;
  /** R_lose: what comes back if the floor is touched first. */
  readonly getBackIfStop: number;
}

/** One outcome format for every card: profit / loss first, "get back" second (as on the bet ticket). */
export interface OutcomeCopy {
  /** Profit if right, "+$12.94" (never below $0.00). */
  readonly right: string;
  /** Loss if wrong, "−$6.32" with a true minus (never below $0.00). */
  readonly wrong: string;
  /** What comes back if right, "$22.94". */
  readonly backRight: string;
  /** What comes back if wrong, "$3.68". */
  readonly backWrong: string;
  /** Secondary line: "get back $22.94 if right · $3.68 if wrong". */
  readonly back: string;
}

const cents = (v: number) => Math.round(v * 100) / 100;

/** Profit and loss for a stake from the engine's get-back amounts. */
export function outcomeCopy(stake: number, o: OutcomeAmounts): OutcomeCopy {
  const profit = Math.max(0, cents(o.getBackIfTarget - stake));
  const loss = Math.max(0, cents(stake - o.getBackIfStop));
  const backRight = usd(o.getBackIfTarget);
  const backWrong = usd(Math.max(0, o.getBackIfStop));
  return {
    right: `+${usd(profit)}`,
    wrong: `−${usd(loss)}`,
    backRight,
    backWrong,
    back: `get back ${backRight} if right · ${backWrong} if wrong`,
  };
}

/** The whole line as plain text (aria labels, titles): "If right +$12.94 · If wrong −$6.32". */
export function outcomeLine(stake: number, o: OutcomeAmounts): string {
  const c = outcomeCopy(stake, o);
  return `If right ${c.right} · If wrong ${c.wrong}`;
}

/**
 * What a stake gets back on average at the quote's own chance: p × (back if right) + (1 − p) ×
 * (back if wrong). The engine sizes both amounts so this equals the stake minus fees and funding
 * (quote.outcomes.cost): the gap to an all-or-nothing payout is the part of the stake a wrong call
 * gets back, not a house cut.
 */
export function avgBack(q: { readonly chance: number; readonly outcomes: OutcomeAmounts }): number {
  return q.chance * q.outcomes.getBackIfTarget + (1 - q.chance) * q.outcomes.getBackIfStop;
}
