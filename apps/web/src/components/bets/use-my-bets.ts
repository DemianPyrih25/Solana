"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api/client";
import type { Candle, MyBetsResponse } from "@/lib/api/types";
import { CANDLE_LIMIT } from "@/lib/hooks/use-markets";
import { useDemoBets } from "@/lib/demo/use-demo";
import { useResource, type ResourceState } from "@/lib/hooks/use-resource";
import { useSession } from "@/lib/session/SessionProvider";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { rebaseExampleBets, type ExamplePin } from "./example-live";
import { candlesFromCloses } from "./use-bet-candles";

/** Symbols of the example bets (lib/api/mock): their live feed is fetched only in the preview. */
const EXAMPLE_SYMBOLS = ["BTC", "ETH", "SOL"] as const;

/**
 * Each example bet's first placement on the live feed, kept for the whole visit (and across reloads in
 * this tab), so its levels and entry never change while the page is open: only the live mark moves.
 */
const PIN_KEY = "before-example-pins";
let pins: Map<string, ExamplePin> | null = null;
function examplePins(): Map<string, ExamplePin> {
  if (pins) return pins;
  pins = new Map();
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(PIN_KEY) ?? "{}") as Record<string, ExamplePin>;
    for (const [id, pin] of Object.entries(saved)) if (pin && pin.upper > pin.lower) pins.set(id, pin);
  } catch {
    /* no storage: pinned for this page only */
  }
  return pins;
}
function savePins(map: Map<string, ExamplePin>) {
  try {
    window.sessionStorage.setItem(PIN_KEY, JSON.stringify(Object.fromEntries(map)));
  } catch {
    /* ignore */
  }
}

const noop = () => undefined;

/**
 * GET /api/me/bets for the connected wallet, polled every 5 s (reconciled on read). Demo mode
 * (user fix #5): the device's demo bets in the same shape, valued on live Phoenix marks by the
 * session's settler; `demo` is true and nothing is fetched for them. In development,
 * `?mock=1` serves the labelled example bets so the screens can be reviewed without a wallet; those
 * are placed on the live Phoenix feed (example-live.ts) so every number on the page agrees.
 */
export function useMyBets() {
  const wallet = useWallet();
  const search = useSearchParams();
  const preview = process.env.NODE_ENV !== "production" && search.get("mock") === "1";
  const session = useSession();
  const demo = session.kind === "demo" && !preview;
  const demoBets = useDemoBets();
  const address = demo ? null : (wallet.account?.address ?? null);
  const raw = useResource(
    `bets:${preview ? "mock" : (address ?? "-")}`,
    (signal) => api.myBets(address, { signal, ...(preview ? { mode: "always" as const } : {}) }),
    { refreshMs: 5_000 },
  );
  const mock = raw.source === "mock";

  const markets = useResource(mock ? "example-live:markets" : null, (signal) => api.markets({ signal }), { refreshMs: 5_000 });
  const btc = useExampleCandles(mock ? EXAMPLE_SYMBOLS[0] : null);
  const eth = useExampleCandles(mock ? EXAMPLE_SYMBOLS[1] : null);
  const sol = useExampleCandles(mock ? EXAMPLE_SYMBOLS[2] : null);

  const data = useMemo<MyBetsResponse | undefined>(() => {
    if (!mock || !raw.data) return raw.data;
    const list = markets.data?.markets ?? [];
    const marks = new Map(list.map((m) => [m.symbol, m.mark] as const));
    // Candles unavailable for a symbol (Phoenix rate limits): the markets feed's hourly closes stand in.
    const fromCloses = (symbol: string): readonly Candle[] | undefined => {
      const series = candlesFromCloses(list.find((m) => m.symbol === symbol)?.closes ?? [], markets.data?.asOf);
      return series.length ? series : undefined;
    };
    const candles = new Map(
      (
        [
          ["BTC", btc.data?.candles],
          ["ETH", eth.data?.candles],
          ["SOL", sol.data?.candles],
        ] as const
      ).flatMap(([s, c]) => {
        const series = c?.length ? c : fromCloses(s);
        return series ? [[s, series] as const] : [];
      }),
    );
    const map = examplePins();
    const before = JSON.stringify(Object.fromEntries(map));
    const placed = rebaseExampleBets(raw.data.bets, { marks, candles }, map);
    if (JSON.stringify(Object.fromEntries(map)) !== before) savePins(map);
    return { ...raw.data, bets: [...placed] };
  }, [mock, raw.data, markets.data, btc.data, eth.data, sol.data]);

  // The example feed's 1h candles, shared with the bet page's chart (one request per symbol, not two).
  const feedCandles = useMemo(
    () =>
      new Map<string, readonly Candle[]>(
        (
          [
            ["BTC", btc.data?.candles],
            ["ETH", eth.data?.candles],
            ["SOL", sol.data?.candles],
          ] as const
        ).flatMap(([s, c]) => (c?.length ? [[s, c] as const] : [])),
      ),
    [btc.data, eth.data, sol.data],
  );

  // Example bets wait for the live feed, so their numbers never jump: while Phoenix refuses the
  // markets feed (rate limits) the preview keeps its skeleton for up to 10 s before showing the
  // examples as designed.
  const [gaveUp, setGaveUp] = useState(false);
  const waiting = mock && !markets.data;
  useEffect(() => {
    if (!waiting || gaveUp) return;
    const id = window.setTimeout(() => setGaveUp(true), 10_000);
    return () => window.clearTimeout(id);
  }, [waiting, gaveUp]);
  const feedLoading = mock && (markets.loading || (waiting && !gaveUp) || btc.loading || eth.loading || sol.loading);
  const real = { ...raw, data, loading: raw.loading || feedLoading || (!session.ready && !preview) };
  const demoRes = useMemo<ResourceState<MyBetsResponse>>(
    () => ({ data: { bets: demoBets.bets, balance: demoBets.balance }, source: "api", error: undefined, loading: !session.ready, reload: noop }),
    [demoBets.bets, demoBets.balance, session.ready],
  );
  const bets = demo ? demoRes : real;
  return {
    wallet,
    address,
    bets,
    mock,
    demo,
    /** No wallet and no demo (and session settled): the screens show "Connect wallet" / "Try demo". */
    signedOut: !preview && session.ready && session.kind === "none",
    usable: mock || demo || wallet.status === "connected",
    feedCandles,
    feedMarkets: markets.data,
  };
}

/** The chart's 1h candles; retried every 5 s while Phoenix refuses, then every minute. */
function useExampleCandles(symbol: string | null) {
  const [failed, setFailed] = useState(false);
  const res = useResource(symbol ? `example-live:${symbol}:1h` : null, (signal) => api.candles(symbol ?? "", "1h", CANDLE_LIMIT["1h"], { signal }), {
    refreshMs: failed ? 5_000 : 60_000,
  });
  const nowFailed = res.error !== undefined && !res.data;
  if (nowFailed !== failed) setFailed(nowFailed);
  return res;
}
