"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { FlowState } from "../bet-flow/controller";
import { walletApi } from "../wallet/api";
import { DemoBetFlowController } from "./flow";
import { demoStore } from "./store";

const IDLE: FlowState = { step: "idle" };
const idle = () => IDLE;
const noop = () => () => undefined;
const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const now = () => Date.now();

/**
 * One {@link DemoBetFlowController} while `enabled` (demo mode on), else null. Quotes come from
 * the real POST /api/quote (no wallet); placed bets go to the local demo store only.
 */
export function useDemoBetFlow(enabled: boolean): { controller: DemoBetFlowController | null; state: FlowState } {
  const controller = useMemo(
    () => (enabled ? new DemoBetFlowController({ quote: (body) => walletApi.quote(body), store: demoStore, now, sleep }) : null),
    [enabled],
  );
  const state = useSyncExternalStore(controller?.subscribe ?? noop, controller?.getState ?? idle, idle);
  useEffect(() => () => controller?.close(), [controller]);
  return { controller, state };
}
