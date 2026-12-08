"use client";

import type { ReactNode } from "react";
import { GeoProvider } from "@/lib/geo/GeoProvider";
import { SessionProvider } from "@/lib/session/SessionProvider";
import { WalletProvider } from "@/lib/wallet/WalletProvider";
import { BetGateHost } from "../session/BetGateModal";
import { FastForwardHost } from "../bets/FastForward";
import { BackForwardScroll } from "./BackForwardScroll";

/**
 * Client-side context for every page: geo (simulation mode), the wallet (wallet-standard
 * discovery) and the session (none / wallet / demo, lib/session). The bet gate modal is mounted
 * here once; any page opens it through useSession().openGate / connectWallet or useBetAction().
 */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GeoProvider>
      <BackForwardScroll />
      <WalletProvider>
        <SessionProvider>
          {children}
          <BetGateHost />
          {/* Demo-only "Fast-forward" dialog (one per app, survives the bet row settling). */}
          <FastForwardHost />
        </SessionProvider>
      </WalletProvider>
    </GeoProvider>
  );
}
