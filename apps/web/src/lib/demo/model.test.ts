import { outcomes } from "@before/core";
import { describe, expect, it } from "vitest";
import { demoQuote, FEE, MARK, SIZE } from "./fixtures";
import {
  applyCandles,
  applyMark,
  cashOutDemoBet,
  catchUpWindow,
  DEMO_START_BALANCE,
  demoBetView,
  DemoError,
  demoSummary,
  demoValuation,
  isDemoId,
  liveDemoView,
  newDemoState,
  parseDemoState,
  placeDemoBet,
  returnAt,
  touched,
  type DemoState,
} from "./model";

const T0 = 1_765_000_000_000;
const HOUR = 3_600_000;
let seed = 1;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

function placed(over: Parameters<typeof demoQuote>[0] = {}, state: DemoState = newDemoState(T0)) {
  return placeDemoBet(state, demoQuote(over), { now: T0, random });
}

describe("placeDemoBet", () => {
  it("starts at $100, takes the stake and records the real quote with a demo signature", () => {
    const { state, bet } = placed();
    expect(newDemoState(T0).balance).toBe(DEMO_START_BALANCE);
    expect(state.balance).toBe(90);
    expect(state.bets).toHaveLength(1);
    expect(isDemoId(bet.id)).toBe(true);
    expect(bet.signature.startsWith("demo-")).toBe(true);
    expect(bet).toMatchObject({ symbol: "SOL", direction: "up", target: 70, stop: 58, stake: 10, entryPrice: MARK, size: SIZE, status: "OPEN" });
    expect(bet.fee).toBeCloseTo(FEE, 10);
    expect(bet.quoted.getBackIfTarget).toBe(21.79);
  });

  it("refuses a stake above the demo balance and a blocked quote", () => {
    const poor: DemoState = { ...newDemoState(T0), balance: 5 };
    expect(() => placed({}, poor)).toThrow(DemoError);
    try {
      placed({}, poor);
    } catch (e) {
      expect((e as DemoError).code).toBe("INSUFFICIENT_DEMO_BALANCE");
    }
    const blocked = { bettable: false, guards: { status: "blocked" as const, issues: [{ code: "COST_BLOCK" as const, severity: "block" as const, message: "Too costly", bypassed: false }] } };
    expect(() => placed(blocked)).toThrow("Too costly");
  });

  it("maps a down-first quote to target below / floor above", () => {
    const { bet } = placed({ direction: "down_first" });
    expect(bet).toMatchObject({ direction: "down", target: 58, stop: 70 });
  });
});

describe("settlement by first touch", () => {
  it("returns what the engine's §4.5 formula gives at the level (no funding at t0)", () => {
    const { bet } = placed();
    const o = outcomes({
      direction: "up",
      upper: 70,
      lower: 58,
      stake: 10,
      size: SIZE,
      fillPrice: MARK,
      fee: FEE,
      fundingPerDay: 0,
      meanIfUp: 0,
      meanIfDown: 0,
      chance: 0.336,
    });
    expect(returnAt(bet, 70 * (1 - 0.0002), T0)).toBeCloseTo(o.getBackIfTarget, 2);
    expect(returnAt(bet, 58 * (1 - 0.0005), T0)).toBeCloseTo(o.getBackIfStop, 2);
  });

  it("a live mark at the target wins and credits the balance", () => {
    const { state } = placed();
    const after = applyMark(state, "SOL", 70.01, T0 + HOUR);
    const b = after.bets[0]!;
    expect(b.status).toBe("WON");
    expect(b.settledBy).toBe("live");
    expect(b.returned).toBeGreaterThan(20);
    expect(after.balance).toBeCloseTo(90 + b.returned!, 2);
  });

  it("a live mark at the floor loses (loss capped at the stake) and credits what is left", () => {
    const { state } = placed();
    const after = applyMark(state, "SOL", 57.9, T0 + HOUR);
    const b = after.bets[0]!;
    expect(b.status).toBe("LOST_STOP");
    expect(b.returned).toBeGreaterThanOrEqual(0);
    expect(b.returned).toBeLessThan(10);
    expect(after.balance).toBeCloseTo(90 + b.returned!, 2);
  });

  it("never returns less than $0 or loses more than the stake", () => {
    const { bet } = placed();
    expect(returnAt(bet, 1, T0)).toBe(0);
  });

  it("funding accrues with time: a slow win returns less than a fast one (longs pay positive funding)", () => {
    const { bet } = placed();
    expect(returnAt(bet, 70, T0 + 10 * 24 * HOUR)).toBeLessThan(returnAt(bet, 70, T0 + HOUR));
  });

  it("a mark between the levels keeps the bet open and moves its check time; other markets are ignored", () => {
    const { state } = placed();
    const after = applyMark(state, "SOL", 63, T0 + 5_000);
    expect(after.bets[0]).toMatchObject({ status: "OPEN", checkedAt: T0 + 5_000 });
    expect(applyMark(state, "ETH", 1, T0 + 5_000)).toBe(state);
  });

  it("touched() reads target/stop for both directions", () => {
    expect(touched({ upper: 70, lower: 58, target: 70 }, 70, 65)).toBe("target");
    expect(touched({ upper: 70, lower: 58, target: 70 }, 65, 58)).toBe("stop");
    expect(touched({ upper: 70, lower: 58, target: 58 }, 65, 58)).toBe("target");
    expect(touched({ upper: 70, lower: 58, target: 58 }, 71, 57)).toBe("both");
    expect(touched({ upper: 70, lower: 58, target: 58 }, 65, 60)).toBeNull();
  });
});

describe("candle catch-up (page was closed)", () => {
  const sec = (ms: number) => Math.floor(ms / 1000);

  it("settles at the first candle that reached a level after entry", () => {
    const { state } = placed();
    const candles = [
      { time: sec(T0 + 60_000), open: 62, high: 63, low: 61, close: 62 },
      { time: sec(T0 + 120_000), open: 62, high: 62.5, low: 57.5, close: 58 }, // floor first
      { time: sec(T0 + 180_000), open: 58, high: 71, low: 58, close: 70 },
    ];
    const after = applyCandles(state, "SOL", candles, 60, T0 + 10 * 60_000);
    expect(after.bets[0]).toMatchObject({ status: "LOST_STOP", settledBy: "candles", settledAt: T0 + 120_000 });
    expect(after.balance).toBeCloseTo(90 + after.bets[0]!.returned!, 2);
  });

  it("ignores candles already covered by live checks, and coarse candles that hold pre-entry prices", () => {
    const { state } = placed();
    const covered = applyMark(state, "SOL", 62, T0 + 10 * 60_000);
    const old = [{ time: sec(T0 + 60_000), open: 62, high: 75, low: 61, close: 62 }];
    expect(applyCandles(covered, "SOL", old, 60, T0 + 11 * 60_000).bets[0]!.status).toBe("OPEN");
    const hourly = [{ time: sec(T0 - 30 * 60_000), open: 62, high: 75, low: 61, close: 62 }];
    expect(applyCandles(state, "SOL", hourly, 3600, T0 + 2 * HOUR).bets[0]!.status).toBe("OPEN");
  });

  it("one candle through both levels: the level closer to its open is taken as first, flagged ambiguous", () => {
    const { state } = placed();
    const both = [{ time: sec(T0 + 60_000), open: 59, high: 71, low: 57, close: 70 }];
    const after = applyCandles(state, "SOL", both, 60, T0 + 5 * 60_000);
    expect(after.bets[0]).toMatchObject({ status: "LOST_STOP", ambiguous: true });
  });

  it("advances the check time when nothing was touched", () => {
    const { state } = placed();
    const quiet = [{ time: sec(T0 + 60_000), open: 62, high: 63, low: 61, close: 62 }];
    expect(applyCandles(state, "SOL", quiet, 60, T0 + 5 * 60_000).bets[0]!.checkedAt).toBe((sec(T0 + 60_000) + 60) * 1000);
  });

  it("picks a timeframe that covers the gap within the candles API limits", () => {
    expect(catchUpWindow(T0, T0 + 30 * 60_000)).toMatchObject({ timeframe: "1m", frameSec: 60, limit: 32 });
    expect(catchUpWindow(T0, T0 + 10 * HOUR).timeframe).toBe("5m");
    expect(catchUpWindow(T0, T0 + 3 * 24 * HOUR).timeframe).toBe("1h");
    expect(catchUpWindow(T0, T0 + 20 * 24 * HOUR).timeframe).toBe("4h");
    expect(catchUpWindow(T0, T0 + 90 * 24 * HOUR).limit).toBeLessThanOrEqual(365);
  });
});

describe("cash-out and live valuation", () => {
  it("at the entry price, cash-out is the stake minus both fees and slippage", () => {
    const { state, bet } = placed();
    const v = demoValuation(bet, MARK, T0);
    const fees = FEE * SIZE * MARK * 2;
    expect(v.cashOutValue).toBeLessThan(10);
    expect(v.cashOutValue).toBeCloseTo(10 - fees - SIZE * MARK * 0.0002, 1);
    const r = cashOutDemoBet(state, bet.id, MARK, T0);
    expect(r.value).toBe(v.cashOutValue);
    expect(r.state.balance).toBeCloseTo(90 + r.value, 2);
    expect(r.state.bets[0]).toMatchObject({ status: "CASHED_OUT", settledBy: "cashout", returned: r.value });
  });

  it("is worth more when the price moved toward the target; hold uses the core hold value", () => {
    const { bet } = placed();
    const near = demoValuation(bet, 68, T0 + HOUR);
    expect(near.cashOutValue).toBeGreaterThan(demoValuation(bet, MARK, T0 + HOUR).cashOutValue);
    expect(near.liveChance).toBeCloseTo((68 - 58) / 12, 3);
    expect(near.holdValue).not.toBeNull();
  });

  it("refuses to cash out twice or an unknown bet", () => {
    const { state, bet } = placed();
    const once = cashOutDemoBet(state, bet.id, MARK, T0).state;
    expect(() => cashOutDemoBet(once, bet.id, MARK, T0)).toThrow("already settled");
    expect(() => cashOutDemoBet(state, "demo-nope", MARK, T0)).toThrow(DemoError);
  });
});

describe("views and totals", () => {
  it("renders as a My bets row with live fields and never a link", () => {
    const { bet } = placed();
    const v = demoBetView(bet, 64, T0 + HOUR);
    expect(v).toMatchObject({ id: bet.id, status: "OPEN", settled: false, canCashOut: true, openUrl: null, openSig: null, isCanary: false });
    expect(v.liveChance).toBeCloseTo(0.5, 3);
    expect(v.statusLine.startsWith("Demo")).toBe(true);
    expect(demoBetView(bet, undefined, T0).canCashOut).toBe(false);
  });

  it("summarises balance, open stake and settled results", () => {
    let { state } = placed();
    state = placeDemoBet(state, demoQuote({ stake: { usd: 20, native: "20000000" } }), { now: T0, random }).state;
    const first = state.bets[1]!;
    state = applyMark(state, "SOL", 71, T0 + HOUR); // both SOL bets win
    const s = demoSummary(state);
    expect(s).toMatchObject({ open: 0, settled: 2, won: 2, lost: 0, inBets: 0 });
    expect(s.pnl).toBeGreaterThan(0);
    expect(s.balance).toBe(state.balance);
    expect(state.bets.find((b) => b.id === first.id)!.status).toBe("WON");
  });
});

describe("parseDemoState", () => {
  it("keeps valid demo bets and drops anything else", () => {
    const { state } = placed();
    const round = parseDemoState(JSON.parse(JSON.stringify(state)));
    expect(round?.bets).toHaveLength(1);
    expect(parseDemoState({ ...state, bets: [{ ...state.bets[0], id: "real-bet" }] })?.bets).toHaveLength(0);
    expect(parseDemoState({ version: 2 })).toBeNull();
    expect(parseDemoState("x")).toBeNull();
  });
});

describe("liveDemoView (bet placed screen)", () => {
  it("values the placed bet on the mark the screen shows, not the placement snapshot", () => {
    const { state, bet } = placed();
    const marks = new Map<string, { at: number }>([[bet.symbol, { at: T0 + 30_000 }]]);
    const later = MARK * 0.995;
    const v = liveDemoView(state, bet.id, later, marks);
    // Same number My bets shows at that mark and time.
    const ref = demoBetView(state.bets[0]!, later, T0 + 30_000);
    expect(v?.cashOutValue).toBeCloseTo(ref.cashOutValue ?? NaN, 10);
    expect(v?.cashOutValue).not.toBeCloseTo(demoBetView(state.bets[0]!, MARK, T0).cashOutValue ?? NaN, 3);
  });

  it("is null for an unknown bet or no price", () => {
    const { state, bet } = placed();
    expect(liveDemoView(state, "demo-nope", MARK, new Map())).toBeNull();
    expect(liveDemoView(state, bet.id, 0, new Map())).toBeNull();
    expect(liveDemoView(null, bet.id, MARK, new Map())).toBeNull();
  });
});
