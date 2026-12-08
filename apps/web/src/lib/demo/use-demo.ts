"use client";

/**
 * React side of the demo engine: the stored state, the background settler (live marks + candle
 * catch-up) and views / actions for the screens. The settler runs once, inside <SessionProvider>,
 * and only while demo mode is on with open bets. Prices come from the same routes the app already
 * uses (GET /api/markets every 5 s, GET /api/markets/:s/candles); mock data never settles a bet.
 */
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { MyBetView } from "../api-types";
import { api } from "../api/client";
import { useResource } from "../hooks/use-resource";
import { applyCandles, applyMark, catchUpWindow, cashOutDemoBet, demoBetView, demoSummary, DemoError, type DemoState, type DemoSummary } from "./model";
import { demoStore, type DemoStore } from "./store";

/** The stored demo state (null before a demo was ever started on this device, and on the server). */
export function useDemoState(store: DemoStore = demoStore): DemoState | null {
  return useSyncExternalStore(store.subscribe, store.get, () => null);
}

/** Last live marks the settler saw (memory only). */
export function useDemoMarks(store: DemoStore = demoStore): ReadonlyMap<string, { readonly mark: number; readonly at: number }> {
  return useSyncExternalStore(store.subscribe, store.marks, store.marks);
}

/** A check older than this before a live mark is applied → candle catch-up first (a touch may hide in the gap). */
export const CATCH_UP_AFTER_MS = 20_000;

/**
 * Settles demo bets on live prices while `active`. Mount once (SessionProvider does).
 * Polls GET /api/markets every 5 s only when there are open demo bets.
 */
export function useDemoSettler(active: boolean, store: DemoStore = demoStore): void {
  const state = useDemoState(store);
  const openSymbols = useMemo(() => {
    if (!active || !state) return "";
    return [...new Set(state.bets.filter((b) => b.status === "OPEN").map((b) => b.symbol))].sort().join(",");
  }, [active, state]);
  const markets = useResource(openSymbols ? `demo-settle:${openSymbols}` : null, (signal) => api.markets({ signal }), { refreshMs: 5_000 });
  const inflight = useRef(new Set<string>());

  useEffect(() => {
    if (!openSymbols || !markets.data || markets.source !== "api") return;
    const at = Date.parse(markets.data.asOf) || Date.now();
    const now = Date.now();
    for (const symbol of openSymbols.split(",")) {
      const m = markets.data.markets.find((x) => x.symbol === symbol);
      if (!m || !(m.mark > 0)) continue;
      store.setMark(symbol, m.mark, at);
      const s = store.get();
      const oldest = Math.min(...(s?.bets.filter((b) => b.status === "OPEN" && b.symbol === symbol).map((b) => b.checkedAt) ?? [now]));
      if (now - oldest > CATCH_UP_AFTER_MS) {
        if (inflight.current.has(symbol)) continue;
        inflight.current.add(symbol);
        const w = catchUpWindow(oldest, now);
        api
          .candles(symbol, w.timeframe, w.limit)
          .then((r) => {
            if (r.source !== "api") return;
            store.update((st) => applyMark(applyCandles(st, symbol, r.data.candles, w.frameSec, Date.now()), symbol, m.mark, at));
          })
          .catch(() => undefined)
          .finally(() => inflight.current.delete(symbol));
        continue;
      }
      store.update((st) => applyMark(st, symbol, m.mark, at));
    }
  }, [markets.data, markets.source, openSymbols, store]);
}

export interface DemoBetsState {
  /** Demo bets in the GET /api/me/bets shape, newest first, live fields filled from the last marks. */
  readonly bets: readonly MyBetView[];
  readonly balance: number;
  readonly summary: DemoSummary | null;
  /** True until a live mark arrived for every open bet's market. */
  readonly pricing: boolean;
}

/** Demo bets for My bets / bet detail / profile (pure read; the settler keeps them current). */
export function useDemoBets(store: DemoStore = demoStore): DemoBetsState {
  const state = useDemoState(store);
  const marks = useDemoMarks(store);
  return useMemo(() => {
    if (!state) return { bets: [], balance: 0, summary: null, pricing: false };
    // Valued as of the newest price seen (render stays pure; the 5 s poll moves it forward).
    const now = Math.max(state.startedAt, ...[...marks.values()].map((m) => m.at), ...state.bets.map((b) => b.checkedAt));
    const bets = state.bets.map((b) => demoBetView(b, marks.get(b.symbol)?.mark, now));
    const pricing = state.bets.some((b) => b.status === "OPEN" && !marks.has(b.symbol));
    return { bets, balance: state.balance, summary: demoSummary(state), pricing };
  }, [state, marks]);
}

/** One demo bet by id (undefined while unknown / not found). */
export function useDemoBet(id: string | null, store: DemoStore = demoStore): MyBetView | undefined {
  const { bets } = useDemoBets(store);
  return id ? bets.find((b) => b.id === id) : undefined;
}

/**
 * Cash out a demo bet at the live price. Uses a mark ≤ 10 s old, else fetches /api/markets first.
 * Resolves to the amount credited to the demo balance; rejects with {@link DemoError}.
 */
export function useDemoCashOut(store: DemoStore = demoStore): (id: string, atMark?: number) => Promise<number> {
  return useCallback(
    async (id: string, atMark?: number) => {
      const bet = store.get()?.bets.find((b) => b.id === id);
      if (!bet) throw new DemoError("NOT_FOUND", "This demo bet doesn't exist anymore.");
      // `atMark`: the mark of the review the user just confirmed (held for a few seconds), so the
      // amount paid is the amount shown. A touch since then has already settled the bet (NOT_OPEN).
      let mark = atMark && atMark > 0 ? { mark: atMark, at: Date.now() } : store.marks().get(bet.symbol);
      if (!mark || Date.now() - mark.at > 10_000) {
        const r = await api.markets();
        const m = r.source === "api" ? r.data.markets.find((x) => x.symbol === bet.symbol) : undefined;
        if (!m) throw new DemoError("NO_PRICE", "Live prices are unavailable right now. Try again shortly.");
        mark = { mark: m.mark, at: Date.now() };
        store.setMark(bet.symbol, m.mark, mark.at);
        // A touch may have happened before this price: settle that first (it wins over a cash-out).
        store.update((st) => applyMark(st, bet.symbol, m.mark, mark!.at));
        const after = store.get()?.bets.find((b) => b.id === id);
        if (after && after.status !== "OPEN") throw new DemoError("NOT_OPEN", "This bet settled before the cash-out.");
      }
      let value = 0;
      store.update((st) => {
        const r = cashOutDemoBet(st, id, mark!.mark, Date.now());
        value = r.value;
        return r.state;
      });
      return value;
    },
    [store],
  );
}

/** Subscribe-free helper for non-React callers (tests, the flow): current demo balance or 0. */
export const demoBalance = (store: DemoStore = demoStore): number => store.get()?.balance ?? 0;
