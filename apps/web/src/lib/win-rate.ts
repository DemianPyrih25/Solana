/**
 * Win rate (user item 11): only bets that settled AT A LEVEL count. A bet is a call on which level
 * comes first, so
 *
 *     winRate = won / (won + stopped)
 *
 * where won = settled at the target (WON) and stopped = settled at the floor (LOST_STOP, and
 * LOST_LIQUIDATED: the floor was gapped through). Cash-outs are the user's own exit before either
 * level, not losses, so they are left out and counted on their own (`cashedOut`). Everything else
 * (open, failed, reversed, closed outside Before / by the exchange) is ignored.
 *
 * One rule for every surface and data path: My bets, Profile, Leaderboard (server board + "You" row),
 * marks, and the demo summary.
 */

export const WON_STATUSES: ReadonlySet<string> = new Set(["WON"]);
export const STOPPED_STATUSES: ReadonlySet<string> = new Set(["LOST_STOP", "LOST_LIQUIDATED"]);
export const CASHED_OUT_STATUSES: ReadonlySet<string> = new Set(["CASHED_OUT"]);

export interface WinRate {
  readonly won: number;
  readonly stopped: number;
  /** Shown separately; never in the rate. */
  readonly cashedOut: number;
  /** won + stopped: the bets the rate is over. */
  readonly decided: number;
  /** won / decided, null with no decided bet. */
  readonly rate: number | null;
}

/** won / (won + stopped), or null when neither happened. */
export function winRateOf(won: number, stopped: number): number | null {
  const decided = won + stopped;
  return decided > 0 ? won / decided : null;
}

/** Tally of bets (anything with a `status`) under the rule above. */
export function winStats(bets: Iterable<{ readonly status: string }>): WinRate {
  let won = 0;
  let stopped = 0;
  let cashedOut = 0;
  for (const b of bets) {
    if (WON_STATUSES.has(b.status)) won++;
    else if (STOPPED_STATUSES.has(b.status)) stopped++;
    else if (CASHED_OUT_STATUSES.has(b.status)) cashedOut++;
  }
  return { won, stopped, cashedOut, decided: won + stopped, rate: winRateOf(won, stopped) };
}

/** "3 won · 1 stopped · 2 cashed out" (cash-outs only when there are some). */
export function winStatsLine(w: Pick<WinRate, "won" | "stopped" | "cashedOut">): string {
  return `${w.won} won · ${w.stopped} stopped${w.cashedOut ? ` · ${w.cashedOut} cashed out` : ""}`;
}
