"use client";

import { api } from "@/lib/api/client";
import type { BetView } from "@/lib/api/types";
import { useResource } from "@/lib/hooks/use-resource";
import { useWallet } from "@/lib/wallet/WalletProvider";

/** Settled with a result (the stake is gone or returned). */
export const SETTLED_STATUSES: ReadonlySet<string> = new Set(["WON", "LOST_STOP", "CASHED_OUT", "LOST_LIQUIDATED"]);
export const LIVE_STATUSES: ReadonlySet<string> = new Set(["OPEN", "NEAR_TARGET", "NEAR_STOP", "TRIGGER_STUCK", "LIQ_RISK", "LONG_OPEN", "MARKET_HALTED"]);

/** returned − stake once settled (liquidation = the whole stake). */
export const resultOf = (b: BetView): number | null =>
  b.result ?? (b.returned !== undefined ? b.returned - b.stake : b.status === "LOST_LIQUIDATED" ? -b.stake : null);
export const targetOf = (b: Pick<BetView, "direction" | "upper" | "lower">) => (b.direction === "up" ? b.upper : b.lower);
export const stopOf = (b: Pick<BetView, "direction" | "upper" | "lower">) => (b.direction === "up" ? b.lower : b.upper);

/** The connected wallet's own bets (GET /api/me/bets, reconciled on read), refreshed every 30 s. */
export function useMyBets(refreshMs = 30_000) {
  const wallet = useWallet();
  const address = wallet.account?.address ?? null;
  const res = useResource(address ? `me-bets:${address}` : null, (signal) => api.myBets(address, { signal }), { refreshMs });
  const bets = (res.data?.bets ?? null) as readonly BetView[] | null;
  return {
    address,
    restoring: wallet.restoring,
    connector: wallet.connector,
    bets,
    balance: res.data?.balance,
    loading: res.loading,
    error: res.error,
    updatedAt: res.data?.updatedAt,
  };
}
