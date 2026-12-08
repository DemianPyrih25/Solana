"use client";

import { getWallets } from "@wallet-standard/app";
import type { Wallet } from "@wallet-standard/base";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { sendEvent } from "../support";
import { isSolanaBettingWallet, sortConnectors, toConnector } from "./standard";
import type { WalletAccount, WalletConnector, WalletState } from "./types";

interface WalletContextValue extends WalletState {
  /** Wallets detected in this browser (wallet-standard), Solflare first. */
  readonly connectors: readonly WalletConnector[];
  /** True until the first wallet-standard scan and the silent reconnect have run. */
  readonly restoring: boolean;
  connect(connector: WalletConnector): Promise<void>;
  disconnect(): Promise<void>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

const IDLE: WalletState = { status: "disconnected", account: null, connector: null, error: null };
const LAST_WALLET_KEY = "before.wallet";

// ------------------------------------------------------------ wallet-standard discovery

let cache: { wallets: readonly Wallet[] | null; connectors: readonly WalletConnector[] } = { wallets: null, connectors: [] };
/** One connector per wallet object, so the connected account survives re-renders and re-scans. */
const wrapped = new WeakMap<Wallet, WalletConnector>();
const EMPTY: readonly WalletConnector[] = [];

function snapshot(): readonly WalletConnector[] {
  const wallets = getWallets().get();
  if (wallets === cache.wallets) return cache.connectors;
  const list = wallets.filter(isSolanaBettingWallet).map((w) => {
    let c = wrapped.get(w);
    if (!c) wrapped.set(w, (c = toConnector(w)));
    return c;
  });
  // De-duplicate by id (a wallet can register twice, e.g. extension + legacy shim).
  const seen = new Set<string>();
  const connectors = sortConnectors(list).filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  cache = { wallets, connectors };
  return connectors;
}

function subscribe(onChange: () => void): () => void {
  const api = getWallets();
  const offs = [api.on("register", onChange), api.on("unregister", onChange)];
  return () => offs.forEach((off) => off());
}

function useStandardConnectors(enabled: boolean): readonly WalletConnector[] {
  return useSyncExternalStore(enabled ? subscribe : noopSubscribe, enabled ? snapshot : () => EMPTY, () => EMPTY);
}

const noopSubscribe = () => () => undefined;

function rememberWallet(id: string | null) {
  try {
    if (id) window.localStorage.setItem(LAST_WALLET_KEY, id);
    else window.localStorage.removeItem(LAST_WALLET_KEY);
  } catch {
    /* private mode */
  }
}

function lastWallet(): string | null {
  try {
    return window.localStorage.getItem(LAST_WALLET_KEY);
  } catch {
    return null;
  }
}

/** F1 errors: a rejection reads "Not connected"; Solflare -32002 means a wallet window is already open. */
export function connectErrorMessage(err: unknown): string {
  const code = (err as { code?: number } | null)?.code;
  if (code === -32002) return "Close the open wallet window, then try again.";
  if (code === 4001 || /reject|denied|declin|cancel/i.test(String((err as Error | null)?.message ?? ""))) return "Not connected: you declined in your wallet.";
  return "Not connected. Unlock your wallet and try again.";
}

/**
 * Holds the connected wallet. Connectors come from wallet-standard (every installed Solana wallet,
 * Solflare first); pass `connectors` to override (tests, previews). Reconnects silently to the last
 * wallet used on this device, and follows account switches and disconnects made in the wallet.
 */
export function WalletProvider({ connectors: override, children }: { connectors?: readonly WalletConnector[]; children: ReactNode }) {
  const discovered = useStandardConnectors(override === undefined);
  const connectors = override ?? discovered;
  const [state, setState] = useState<WalletState>(IDLE);
  const [restoreDone, setRestoreDone] = useState(false);
  const tried = useRef(false);

  const connect = useCallback(async (connector: WalletConnector) => {
    setState({ status: "connecting", account: null, connector, error: null });
    try {
      const account = await connector.connect();
      setState({ status: "connected", account, connector, error: null });
      rememberWallet(connector.id);
      sendEvent("connect", { wallet: connector.id }); // §12 funnel; the wallet name, not the address
    } catch (err) {
      setState({ status: "error", account: null, connector, error: connectErrorMessage(err) });
    }
  }, []);

  const disconnect = useCallback(async () => {
    const c = state.connector;
    setState(IDLE);
    rememberWallet(null);
    await c?.disconnect().catch(() => undefined);
  }, [state.connector]);

  // Silent reconnect to the wallet used last time (no popup; wallets answer only if already trusted).
  useEffect(() => {
    if (tried.current) return;
    const id = lastWallet();
    const c = id ? connectors.find((x) => x.id === id) : undefined;
    if (!c) {
      // Nothing to restore, or the extension registers a moment after load: give it a short window.
      const t = window.setTimeout(
        () => {
          tried.current = true;
          setRestoreDone(true);
        },
        id ? 1500 : 0,
      );
      return () => window.clearTimeout(t);
    }
    tried.current = true;
    let cancelled = false;
    c.connect({ silent: true }).then(
      (account) => {
        if (!cancelled) setState((s) => (s.status === "disconnected" ? { status: "connected", account, connector: c, error: null } : s));
      },
      () => undefined,
    ).finally(() => {
      if (!cancelled) setRestoreDone(true);
    });
    return () => {
      cancelled = true;
    };
  }, [connectors]);

  // Account switched or disconnected inside the wallet.
  const connector = state.connector;
  useEffect(() => {
    if (!connector?.onChange || state.status !== "connected") return;
    return connector.onChange((account: WalletAccount | null) => {
      if (!account) {
        setState(IDLE);
        rememberWallet(null);
      } else setState((s) => (s.connector === connector ? { ...s, account } : s));
    });
  }, [connector, state.status]);

  const value = useMemo(
    () => ({ ...state, connectors, restoring: !restoreDone, connect, disconnect }),
    [state, connectors, restoreDone, connect, disconnect],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside <WalletProvider>");
  return ctx;
}
