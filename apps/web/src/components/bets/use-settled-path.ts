"use client";

import { useMemo } from "react";
import type { BetView } from "@/lib/api/types";
import { outcomeOfHit, storedWalk } from "@/lib/demo/fast-forward";
import { isDemoId, type DemoBet } from "@/lib/demo/model";
import { useDemoState } from "@/lib/demo/use-demo";
import { price } from "@/lib/format";
import { downsamplePoints, MAX_PATH_POINTS, recordedPath, type PricePoint } from "@/lib/price-path";
import { floorOf, settledKind, targetOf } from "./bet-math";
import type { PathChartState, PathMarker } from "./PathChart";
import { settledEnd } from "./settled-path";
import { useBetPricePath } from "./use-price-path";

const two = (n: number) => String(n).padStart(2, "0");
const hms = (ms: number) => {
  const d = new Date(ms);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
};
const hoursText = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h < 10 ? h.toFixed(1) : Math.round(h)} h` : `${(h / 24).toFixed(1)} days`);

export interface SettledPathView {
  readonly points: readonly PricePoint[];
  readonly state: PathChartState;
  readonly target: number;
  readonly floor: number;
  readonly targetLabel: string;
  readonly floorLabel: string;
  readonly entry: PathMarker;
  readonly exit: PathMarker;
  readonly exitTone: "up" | "down" | "ink";
  readonly caption: string;
  readonly ariaLabel: string;
}

/** The demo record behind a demo bet on this device, or null. */
export function useDemoRecord(id: string): DemoBet | null {
  const state = useDemoState();
  return isDemoId(id) ? (state?.bets.find((b) => b.id === id) ?? null) : null;
}

/**
 * What the settled page's chart and Summary card draw (user items 1 and 2):
 *  - a demo bet a Fast-forward settled: exactly the walk that was shown, re-made from the stored seed,
 *    on simulated time, labelled "Simulated · demo";
 *  - every other settled bet (real, or demo settled by the live price or cashed out): the recorded
 *    Phoenix mark from entry to close (1m candles up to ~25 h, coarser past that), entry and exit marked.
 */
export function useSettledPath(bet: BetView, tick: number): SettledPathView | null {
  const demo = useDemoRecord(bet.id);
  const kind = settledKind(bet);
  const sim = demo?.settledBy === "simulation" ? (demo.simulation ?? null) : null;
  const opened = Date.parse(bet.openedAt);
  const closed = bet.settledAt ? Date.parse(bet.settledAt) : Number.NaN;
  const rec = useBetPricePath(bet.symbol, opened, closed, { enabled: !sim && kind !== "void" });

  return useMemo(() => {
    const end = settledEnd(bet, demo?.exitPrice ?? null);
    if (!end) return null;
    const t = targetOf(bet);
    const f = floorOf(bet);
    const base = {
      target: t,
      floor: f,
      targetLabel: `${price(t, tick)}  target`,
      floorLabel: `${price(f, tick)}  floor`,
      exitTone: end.at === "target" ? ("up" as const) : end.at === "floor" ? ("down" as const) : ("ink" as const),
    };

    if (sim) {
      const walk = storedWalk(bet, sim);
      const same = walk !== null && outcomeOfHit({ target: t, upper: bet.upper }, walk.hit) === (end.at === "target" ? "target" : "stop");
      const daySec = 86_400;
      const lastSec = (walk ? (walk.prices.length - 1) * walk.dtDays : sim.simDays) * daySec;
      const entry: PathMarker = { time: 0, price: sim.start, label: `Simulated from ${price(sim.start, tick)} · live price` };
      const exit: PathMarker = { time: lastSec, price: end.price, label: `Touched ${price(end.price, tick)} · +${hoursText(lastSec / 3600)} simulated` };
      const points = same && walk ? downsamplePoints(walk.prices.map((p, i) => ({ time: i * walk.dtDays * daySec, price: p })), MAX_PATH_POINTS) : [];
      return {
        ...base,
        points,
        state: same ? ("simulated" as const) : ("unavailable" as const),
        entry,
        exit,
        caption: same
          ? `Simulated · demo · not the recorded ${bet.symbol} price`
          : "Simulated path unavailable · straight line, start to touch",
        ariaLabel: `Simulated ${bet.symbol} path (demo) from ${price(sim.start, tick)} to ${price(end.price, tick)}`,
      };
    }

    const openSec = opened / 1000;
    const closeSec = Number.isFinite(closed) ? closed / 1000 : openSec;
    const entryPrice = bet.entryPrice ?? rec.points[0]?.price ?? (t + f) / 2;
    const exitWord = end.at === "cash" ? `Cashed out ≈${price(end.price, tick)}` : bet.status === "LOST_LIQUIDATED" ? `Closed by Phoenix near ${price(end.price, tick)}` : `Touched ${price(end.price, tick)}`;
    const entry: PathMarker = { time: openSec, price: entryPrice, label: `Placed at ${price(entryPrice, tick)} · ${hms(opened).slice(0, 5)} UTC` };
    const exit: PathMarker = { time: closeSec, price: end.price, label: `${exitWord} · ${hms(closeSec * 1000)} UTC` };
    const path = rec.points.length ? recordedPath(entry, exit, rec.points) : null;
    const state: PathChartState = rec.loading ? "loading" : path ? "recorded" : "unavailable";
    const inside = path ? path.length - 2 : 0;
    const caption =
      state === "loading"
        ? `Loading the recorded ${bet.symbol} price…`
        : state === "unavailable"
          ? "Price history unavailable · straight line, entry to exit"
          : `Phoenix ${bet.symbol} mark price · ${rec.timeframe ?? "1m"} candles${inside === 0 ? " · no full candle in between" : ""}`;
    return {
      ...base,
      points: path ?? [],
      state,
      entry,
      exit,
      caption,
      ariaLabel: `${state === "recorded" ? "Recorded" : "Straight line for the"} ${bet.symbol} price from entry ${price(entryPrice, tick)} to ${exitWord.toLowerCase()}`,
    };
  }, [bet, demo?.exitPrice, sim, tick, opened, closed, rec.points, rec.loading, rec.timeframe]);
}
