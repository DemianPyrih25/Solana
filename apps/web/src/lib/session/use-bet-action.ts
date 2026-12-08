"use client";

import { useCallback, useEffect, useState } from "react";
import type { QuoteRequestBody } from "../api-types";
import type { FlowState } from "../bet-flow/controller";
import { useBetFlow } from "../bet-flow/use-bet-flow";
import type { BetFlowDriver } from "../demo/flow";
import { useDemoBetFlow } from "../demo/use-demo-flow";
import { REAL_BETS } from "./real-bets";
import { useSession, type GateResult } from "./SessionProvider";

export type BetRequest = Omit<QuoteRequestBody, "wallet">;

export interface BetAction {
  /** Which flow a press of "Bet" runs right now. "none" → the gate opens first. */
  readonly mode: "none" | "real" | "demo";
  /**
   * The flow to render in <BetFlowSheet controller={driver} state={state}>: the real controller
   * (wallet), the demo controller (demo), or null (no session yet; nothing to render).
   */
  readonly driver: BetFlowDriver | null;
  readonly state: FlowState;
  /** True while a flow is past "idle" (sheet open) or the gate is waiting on the user. */
  readonly busy: boolean;
  /**
   * "Bet": routes the request. Wallet session (allowed region, NEXT_PUBLIC_REAL_BETS on) → real flow. Demo → demo flow.
   * No session, or a wallet in a restricted region → the gate modal ("Connect wallet" / "Try
   * demo"); the chosen flow then starts with the same request once its session is live.
   */
  bet(request: BetRequest): Promise<void>;
}

/**
 * The one hook a "Bet" button needs (user fix #2: a wallet is asked for only on "Bet").
 *
 *   const action = useBetAction();
 *   <button onClick={() => void action.bet(toQuoteRequestBody({ symbol, direction, upper, lower, stake }))}>Bet $10</button>
 *   {action.driver ? <BetFlowSheet controller={action.driver} state={action.state} question={…} /> : null}
 */
export function useBetAction(): BetAction {
  const session = useSession();
  const real = useBetFlow();
  const demo = useDemoBetFlow(session.kind === "demo");
  const [pending, setPending] = useState<{ request: BetRequest; via: Exclude<GateResult, null> } | null>(null);
  const [gating, setGating] = useState(false);

  // Real bets off (default until after the hackathon, ./real-bets.ts): even a connected wallet goes
  // through the gate, which offers the demo only. The real controller stays wired for the flag.
  const realOk = REAL_BETS && session.kind === "wallet" && session.realAvailable && real.controller !== null;
  const mode: BetAction["mode"] = session.kind === "demo" ? "demo" : realOk ? "real" : "none";
  const driver: BetFlowDriver | null = mode === "demo" ? demo.controller : mode === "real" ? real.controller : null;
  const state = mode === "demo" ? demo.state : mode === "real" ? real.state : ({ step: "idle" } as const);

  const { openGate } = session;
  const bet = useCallback(
    async (request: BetRequest) => {
      if (mode === "demo" && demo.controller) return demo.controller.start(request);
      if (mode === "real" && real.controller) return real.controller.start(request);
      setGating(true);
      const via = await openGate("bet");
      setGating(false);
      if (via) setPending({ request, via });
    },
    [mode, demo.controller, real.controller, openGate],
  );

  // Continue the bet once the chosen session is live (the controller exists one render later).
  useEffect(() => {
    if (!pending) return;
    const id = window.setTimeout(() => {
      if (pending.via === "demo" && session.kind === "demo" && demo.controller) {
        setPending(null);
        void demo.controller.start(pending.request);
      } else if (pending.via === "wallet" && session.kind === "wallet" && real.controller) {
        setPending(null);
        void real.controller.start(pending.request);
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [pending, session.kind, demo.controller, real.controller]);

  // A pending bet the session never picked up (wallet disconnected meanwhile) is dropped after 30 s.
  useEffect(() => {
    if (!pending) return;
    const id = window.setTimeout(() => setPending(null), 30_000);
    return () => window.clearTimeout(id);
  }, [pending]);

  return { mode, driver, state, busy: gating || pending !== null || state.step !== "idle", bet };
}
