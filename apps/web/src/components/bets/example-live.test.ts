import { describe, expect, it } from "vitest";
import type { BetView, Candle } from "@/lib/api/types";
import { chanceAt } from "./bet-math";
import { levelStep, lineAt, rebaseExampleBet, rebaseExampleBets, type ExamplePin } from "./example-live";

const HOUR = 3600;
const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);

function candles(closes: readonly number[]): Candle[] {
  const last = Math.floor(NOW / 1000 / HOUR) * HOUR;
  return closes.map((c, i) => ({ time: last - (closes.length - 1 - i) * HOUR, open: c, high: c, low: c, close: c, volume: 0 }) as Candle);
}

const base: BetView = {
  id: "mock_bet_sol1",
  code: "et_sol1",
  symbol: "SOL",
  direction: "up",
  upper: 66,
  lower: 57,
  stake: 20,
  entryPrice: 59.5,
  chanceAtEntry: 0.278,
  status: "OPEN",
  openedAt: new Date(NOW - 7 * HOUR * 1000).toISOString(),
  settledAt: null,
  mark: 61.83,
  liveChance: 0.537,
  cashOutValue: 38.68,
  holdValue: 38.64,
  getBackIfTarget: 72,
  getBackIfStop: 0,
  openSig: null,
  closeSig: null,
  isCanary: false,
};

describe("example bets on the live feed", () => {
  it("keeps the designed levels when the real history stays inside them", () => {
    const series = candles(Array.from({ length: 60 }, (_, i) => 60 + Math.sin(i / 5)));
    const b = rebaseExampleBet(base, 60.8, series);
    expect(b.upper).toBe(66);
    expect(b.lower).toBe(57);
    expect(b.mark).toBe(60.8);
    expect(b.liveChance).toBeCloseTo(chanceAt(b, 60.8), 10);
  });

  it("puts the entry on the chart line at the minute the bet opened", () => {
    const series = candles(Array.from({ length: 60 }, (_, i) => 59 + i * 0.05));
    const b = rebaseExampleBet(base, 62, series);
    const line = series.map((k) => ({ t: k.time, p: k.close }));
    line[line.length - 1] = { ...line[line.length - 1]!, p: 62 };
    expect(b.entryPrice).toBeCloseTo(lineAt(line, Date.parse(b.openedAt) / 1000)!, 8);
    expect(b.chanceAtEntry).toBeCloseTo(chanceAt(b, b.entryPrice!), 10);
  });

  it("moves a level the last 48 h already crossed, never leaving the history touching it", () => {
    const series = candles([...Array.from({ length: 50 }, () => 60), 55.2, 56, 58, 60]);
    const b = rebaseExampleBet(base, 60, series);
    expect(b.upper).toBe(66);
    expect(b.lower).toBeLessThan(55.2);
    expect(b.lower % levelStep(60)).toBeCloseTo(0, 8);
  });

  it("leaves settled bets alone", () => {
    const settled = { ...base, status: "WON" as const };
    expect(rebaseExampleBet(settled, 60, candles([60, 61]))).toBe(settled);
  });

  it("keeps a bet's levels and entry for the visit: a later feed only moves the mark", () => {
    const pins = new Map<string, ExamplePin>();
    // First placement from the markets feed's closes (crossed $57, so the floor moves)...
    const first = rebaseExampleBets([base], { marks: new Map([["SOL", 60]]), candles: new Map([["SOL", candles([...Array.from({ length: 50 }, () => 60), 55.2, 60])]]) }, pins)[0]!;
    // ...then real candles arrive with a different history and a new mark.
    const later = rebaseExampleBets([base], { marks: new Map([["SOL", 61]]), candles: new Map([["SOL", candles(Array.from({ length: 60 }, () => 58))]]) }, pins)[0]!;
    expect(later.upper).toBe(first.upper);
    expect(later.lower).toBe(first.lower);
    expect(later.entryPrice).toBe(first.entryPrice);
    expect(later.chanceAtEntry).toBe(first.chanceAtEntry);
    expect(later.getBackIfTarget).toBe(first.getBackIfTarget);
    expect(later.mark).toBe(61);
    expect(later.liveChance).toBeCloseTo(chanceAt(later, 61), 10);
  });

  it("places the bet again only when the live price reaches a pinned level", () => {
    const pins = new Map<string, ExamplePin>([["mock_bet_sol1", { upper: 66, lower: 57, entryPrice: 59.5, chanceAtEntry: 0.278, getBackIfTarget: 72, getBackIfStop: 0 }]]);
    const b = rebaseExampleBets([base], { marks: new Map([["SOL", 67]]), candles: new Map([["SOL", candles(Array.from({ length: 60 }, () => 67))]]) }, pins)[0]!;
    expect(b.upper).toBeGreaterThan(67);
    expect(pins.get("mock_bet_sol1")!.upper).toBe(b.upper);
  });
});
