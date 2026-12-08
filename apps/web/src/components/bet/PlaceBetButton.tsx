"use client";

import type { Source } from "@/lib/api/client";
import { toQuoteRequestBody } from "@/lib/api/adapt";
import { usdShort } from "@/lib/format";
import { useGeo } from "@/lib/geo/GeoProvider";
import type { Direction, Levels } from "@/lib/levels";
import { useBetAction } from "@/lib/session/use-bet-action";
import { Question } from "../ui/Question";
import { BetFlowSheet } from "./BetFlowSheet";

/**
 * "Bet $10 on $70 first" (PLAN §5.2 F6). Routed through useBetAction (user fix #2): a wallet runs
 * the real flow, demo mode the demo flow, and no session opens the gate ("Connect wallet" /
 * "Try demo") first. Disabled while the quote is stale or blocked, while geo is still unknown,
 * and on mock data (no bet, real or demo, comes from example data).
 */
export function PlaceBetButton({
  symbol,
  direction,
  levels,
  stake,
  target,
  canBet,
  quoteSource,
  describedBy,
}: {
  symbol: string;
  direction: Direction;
  levels: Levels;
  stake: number;
  target: string;
  canBet: boolean;
  quoteSource: Source | undefined;
  describedBy?: string;
}) {
  const action = useBetAction();
  const geo = useGeo();
  const mock = quoteSource === "mock";
  const disabled = !canBet || mock || geo.loading || action.busy;

  return (
    <>
      <button
        type="button"
        className="btn btn-primary h-12 w-full text-[15px]"
        disabled={disabled}
        aria-describedby={describedBy}
        onClick={() => void action.bet(toQuoteRequestBody({ symbol, direction, upper: levels.upper, lower: levels.lower, stake }))}
      >
        Bet {usdShort(stake)} on {target} first
      </button>
      {action.driver ? (
        <BetFlowSheet
          controller={action.driver}
          state={action.state}
          question={
            <>
              Will {symbol} hit <Question upper={levels.upper} lower={levels.lower} direction={direction} tinted />
            </>
          }
        />
      ) : null}
    </>
  );
}

/** Footnote under the bet button. */
export function placeBetNote(quoteSource: Source | undefined): string {
  return quoteSource === "mock"
    ? "Example data: real bets need the live API."
    : "One signature. You review every amount before your wallet asks.";
}
