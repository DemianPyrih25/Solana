"use client";

import { useSearchParams } from "next/navigation";
import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useDemoSettler, useDemoState } from "../demo/use-demo";
import { demoStore } from "../demo/store";
import type { DemoState } from "../demo/model";
import { useGeo } from "../geo/GeoProvider";
import { useBalance } from "../wallet/use-balance";
import { useWallet } from "../wallet/WalletProvider";
import { demoParamOn, modeStore, resolveKind, stripDemoParam, type SessionKind } from "./mode";

/** Why the gate opened: a bet waiting for a session, or a plain "Connect wallet" press. */
export type GatePurpose = "bet" | "connect";

/** What the gate ended with: a connected (and attested) wallet, demo mode, or nothing (closed). */
export type GateResult = "wallet" | "demo" | null;

export interface GateRequest {
  readonly id: number;
  readonly purpose: GatePurpose;
}

export interface Session {
  /** "none" until the user connects a wallet or starts the demo. Exclusive. */
  readonly kind: SessionKind;
  /** False during SSR / hydration and while the wallet's silent reconnect runs: don't flash empty states. */
  readonly ready: boolean;
  /** Connected wallet address (kind "wallet" only). */
  readonly address: string | null;
  /** Wallet: Before balance (Phoenix cross account, USD); demo: the demo balance. Null when unknown / none. */
  readonly balance: number | null;
  readonly balanceLoading: boolean;
  /** Stored demo state while kind is "demo" (balance, bets); null otherwise. */
  readonly demo: DemoState | null;
  /** Real bets are possible from here (geo allows). False → the gate offers demo only. */
  readonly realAvailable: boolean;
  /** Opens the gate in "connect" mode (18+/region box → wallet → attestation). Resolves true once connected. */
  connectWallet(): Promise<boolean>;
  /** Demo mode on (disconnects a wallet first: exclusive). Creates the $100 balance on first use. */
  startDemo(): Promise<void>;
  /** Demo mode off. Demo bets stay on this device for next time. */
  endDemo(): void;
  /** Demo balance back to $100, demo bets wiped. */
  resetDemo(): void;
  /** Opens the gate modal; resolves with what the user chose (null = closed). Used by useBetAction. */
  openGate(purpose: GatePurpose): Promise<GateResult>;
}

interface GateControl {
  readonly gate: GateRequest | null;
  /** Called by the gate modal when it finishes or closes. */
  finish(result: GateResult): void;
}

const SessionContext = createContext<Session | null>(null);
const GateContext = createContext<GateControl>({ gate: null, finish: () => undefined });

const noSubscribe = () => () => undefined;
const useHydrated = () => useSyncExternalStore(noSubscribe, () => true, () => false);

/**
 * One session for the whole app (user fixes #2, #4, #5, #6): no wallet ("none"), a connected
 * wallet ("wallet") or demo mode ("demo"), never both. Mount inside <GeoProvider> and
 * <WalletProvider>. Also runs the demo settler and the `?demo=1` switch on every page.
 *
 * Exclusivity: startDemo() disconnects the wallet; a wallet the USER connects (status passed
 * through "connecting") ends demo mode; a wallet that silently reconnects from a previous visit
 * while demo is on is disconnected instead (the explicit demo choice wins).
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const geo = useGeo();
  const hydrated = useHydrated();
  const demoOn = useSyncExternalStore(modeStore.subscribe, modeStore.demoOn, () => false);
  const demoState = useDemoState();
  const walletConnected = wallet.status === "connected" && !!wallet.account;
  const kind = resolveKind({ walletConnected, demoOn });
  const address = kind === "wallet" ? (wallet.account?.address ?? null) : null;
  const walletBalance = useBalance(address);

  // ----------------------------------------------------------------- exclusivity
  const userConnecting = useRef(false);
  useEffect(() => {
    if (wallet.status === "connecting") userConnecting.current = true;
    if (wallet.status === "disconnected" || wallet.status === "error") userConnecting.current = false;
  }, [wallet.status]);
  const { disconnect } = wallet;
  useEffect(() => {
    if (!demoOn || !walletConnected) return;
    if (userConnecting.current) modeStore.setDemoOn(false);
    else void disconnect();
  }, [demoOn, walletConnected, disconnect]);

  // ----------------------------------------------------------------- actions
  const startDemo = useCallback(async () => {
    if (wallet.status === "connected" || wallet.status === "connecting") {
      userConnecting.current = false;
      await disconnect().catch(() => undefined);
    }
    demoStore.ensure(Date.now());
    modeStore.setDemoOn(true);
  }, [wallet.status, disconnect]);

  const endDemo = useCallback(() => modeStore.setDemoOn(false), []);
  const resetDemo = useCallback(() => void demoStore.reset(Date.now()), []);

  const [gate, setGate] = useState<GateRequest | null>(null);
  const resolver = useRef<((r: GateResult) => void) | null>(null);
  const seq = useRef(0);
  const openGate = useCallback((purpose: GatePurpose) => {
    resolver.current?.(null);
    return new Promise<GateResult>((resolve) => {
      resolver.current = resolve;
      setGate({ id: ++seq.current, purpose });
    });
  }, []);
  const finish = useCallback((result: GateResult) => {
    const r = resolver.current;
    resolver.current = null;
    setGate(null);
    r?.(result);
  }, []);
  const connectWallet = useCallback(async () => (await openGate("connect")) === "wallet", [openGate]);

  // Demo bets settle on live prices while demo mode is on (any page).
  useDemoSettler(kind === "demo");

  const session = useMemo<Session>(
    () => ({
      kind,
      ready: hydrated && (kind !== "none" || !wallet.restoring),
      address,
      balance: kind === "demo" ? (demoState?.balance ?? null) : kind === "wallet" ? (walletBalance.data?.balance ?? null) : null,
      balanceLoading: kind === "wallet" ? walletBalance.loading : false,
      demo: kind === "demo" ? demoState : null,
      realAvailable: !geo.simulation,
      connectWallet,
      startDemo,
      endDemo,
      resetDemo,
      openGate,
    }),
    [kind, hydrated, wallet.restoring, address, demoState, walletBalance.data, walletBalance.loading, geo.simulation, connectWallet, startDemo, endDemo, resetDemo, openGate],
  );
  const gateControl = useMemo(() => ({ gate, finish }), [gate, finish]);

  return (
    <SessionContext.Provider value={session}>
      <GateContext.Provider value={gateControl}>
        {/* useSearchParams only inside this boundary, so pages stay prerendered. */}
        <Suspense fallback={null}>
          <DemoParam onDemo={startDemo} />
        </Suspense>
        {children}
      </GateContext.Provider>
    </SessionContext.Provider>
  );
}

/** `?demo=1` on any URL: demo on, then the param is stripped (history.replaceState). */
function DemoParam({ onDemo }: { onDemo: () => Promise<void> }) {
  const search = useSearchParams();
  const on = demoParamOn(search.toString());
  const latest = useRef(onDemo);
  useEffect(() => {
    latest.current = onDemo;
  });
  useEffect(() => {
    if (!on) return;
    void latest.current();
    const next = stripDemoParam(window.location.href);
    if (next) window.history.replaceState(window.history.state, "", next);
  }, [on]);
  return null;
}

/** The app session. Throws outside <SessionProvider>. */
export function useSession(): Session {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}

/** For the gate modal host only (components/session/BetGateModal). */
export function useGateControl(): GateControl {
  return useContext(GateContext);
}
