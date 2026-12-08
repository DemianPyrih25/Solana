"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { walletApi, type WalletApi } from "../wallet/api";
import { refreshBalance } from "../wallet/use-balance";
import { useWallet } from "../wallet/WalletProvider";
import { BetFlowController, type FlowState } from "./controller";

const IDLE: FlowState = { step: "idle" };
const noop = () => () => undefined;
const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const now = () => Date.now();

/**
 * One {@link BetFlowController} per connected wallet. Returns null while no wallet is connected
 * (the ticket shows "Connect wallet" instead). A new wallet or account starts a fresh flow.
 */
export function useBetFlow(api: WalletApi = walletApi): { controller: BetFlowController | null; state: FlowState } {
  const { connector, account, status } = useWallet();
  const address = status === "connected" ? (account?.address ?? null) : null;
  const controller = useMemo(
    () => (connector && address ? new BetFlowController({ api, connector, wallet: address, now, sleep }) : null),
    [api, connector, address],
  );
  const state = useSyncExternalStore(
    controller?.subscribe ?? noop,
    controller?.getState ?? (() => IDLE),
    () => IDLE,
  );

  // Balance and the bets list change once a bet is live.
  useEffect(() => {
    if (state.step === "success") refreshBalance();
  }, [state.step]);

  // Switching wallet mid-flow abandons the old one.
  useEffect(() => () => controller?.close(), [controller]);

  return { controller, state };
}
