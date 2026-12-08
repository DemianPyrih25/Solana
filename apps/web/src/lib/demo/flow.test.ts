import { describe, expect, it } from "vitest";
import type { QuoteRequestBody, QuoteResponse } from "../api-types";
import { DEMO_TIMING, DemoBetFlowController, isDemoBuilt } from "./flow";
import { demoQuote } from "./fixtures";
import { createDemoStore, type StorageLike } from "./store";

function memoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

function setup(quotes: QuoteResponse[] = [demoQuote()]) {
  const storage = memoryStorage();
  const store = createDemoStore(() => storage);
  let t = 1_765_000_000_000;
  const bodies: QuoteRequestBody[] = [];
  const ctl = new DemoBetFlowController({
    quote: async (body) => {
      bodies.push(body);
      return quotes[Math.min(bodies.length - 1, quotes.length - 1)]!;
    },
    store,
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
  });
  return { ctl, store, bodies, advance: (ms: number) => (t += ms) };
}

const REQ = { symbol: "SOL", direction: "up_first" as const, upper: 70, lower: 58, stake: 10, wallet: "WalletShouldBeDropped111111111111111111111" };

describe("DemoBetFlowController", () => {
  it("quote → review → simulated signature → success, stored locally with a demo signature", async () => {
    const { ctl, store, bodies } = setup();
    store.ensure(0);
    const steps: string[] = [];
    ctl.subscribe(() => steps.push(ctl.getState().step));
    await ctl.start(REQ);
    const review = ctl.getState();
    expect(review.step).toBe("review");
    if (review.step === "review") expect(isDemoBuilt(review.built)).toBe(true);
    expect(bodies[0]).not.toHaveProperty("wallet");
    await ctl.confirm();
    const s = ctl.getState();
    expect(s.step).toBe("success");
    if (s.step !== "success") return;
    expect(s.result.signature?.startsWith("demo-")).toBe(true);
    expect(s.result.solscanUrl).toBeNull();
    expect(s.bet?.openUrl).toBeNull();
    expect(steps).toEqual(["building", "review", "signing", "sending", "success"]);
    const saved = store.get()!;
    expect(saved.balance).toBe(90);
    expect(saved.bets[0]!.id).toBe(s.result.betId);
    expect(s.built.build.betId).toBe(saved.bets[0]!.id);
  });

  it("a blocked quote ends in an error card that closes; nothing is stored", async () => {
    const blocked = demoQuote({
      quoteId: null,
      bettable: false,
      guards: { status: "blocked", issues: [{ code: "DISTANCE_TOO_CLOSE", severity: "block", message: "Too close.", bypassed: false }] },
    });
    const { ctl, store } = setup([blocked]);
    store.ensure(0);
    await ctl.start(REQ);
    const s = ctl.getState();
    expect(s.step).toBe("error");
    if (s.step === "error") expect(s.error).toMatchObject({ kind: "not_bettable", message: "Too close.", recovery: "close" });
    expect(store.get()!.bets).toHaveLength(0);
  });

  it("refuses a stake above the demo balance", async () => {
    const { ctl, store } = setup([demoQuote({ stake: { usd: 150, native: "150000000" } })]);
    store.ensure(0);
    await ctl.start({ ...REQ, stake: 150 });
    const s = ctl.getState();
    expect(s.step).toBe("error");
    if (s.step === "error") expect(s.error.kind).toBe("needs_funding");
  });

  it("re-quotes a stale review and shows the new numbers when they moved", async () => {
    const moved = demoQuote({ chance: 0.4, outcomes: { getBackIfTarget: 20.5, getBackIfTargetAtLeast: 20, getBackIfStop: 4, worstCase: 0, feesAndFunding: 0.3 } });
    const { ctl, store, advance } = setup([demoQuote(), moved]);
    store.ensure(0);
    await ctl.start(REQ);
    advance(DEMO_TIMING.quoteTtlMs + 1);
    await ctl.confirm();
    const s = ctl.getState();
    expect(s.step).toBe("requote");
    if (s.step === "requote") expect(s.previous?.chance).toBe(0.336);
    await ctl.acceptRequote();
    expect(ctl.getState().step).toBe("review");
    await ctl.confirm();
    expect(ctl.getState().step).toBe("success");
    expect(store.get()!.bets[0]!.chanceAtEntry).toBe(0.4);
  });

  it("close() mid-flow drops late results", async () => {
    const { ctl, store } = setup();
    store.ensure(0);
    await ctl.start(REQ);
    const p = ctl.confirm();
    ctl.close();
    await p;
    expect(ctl.getState().step).toBe("idle");
    expect(store.get()!.bets).toHaveLength(0);
  });
});
