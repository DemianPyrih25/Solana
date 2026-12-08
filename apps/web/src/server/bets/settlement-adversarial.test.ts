/**
 * Adversarial settlement and money-display fixtures (PLAN §4.5, §4.7, §4.9, §4.10, D6). Each case
 * is a crafted chain/Phoenix state that used to produce a wrong state or a wrong amount. Mocked
 * Phoenix + mocked RPC + throwaway in-memory wallets; nothing touches the network.
 */
import type { KeyPairSigner } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as attestPOST, GET as attestGET } from "@/app/api/attest/route";
import { POST as closePOST } from "@/app/api/bets/[id]/close/route";
import { POST as submitPOST } from "@/app/api/bets/[id]/submit/route";
import { POST as betsPOST } from "@/app/api/bets/route";
import { GET as cronGET } from "@/app/api/cron/reconcile/route";
import { GET as meBetsGET } from "@/app/api/me/bets/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import type { AttestChallengeResponse, BetBuildResponse, BetCloseResponse, BetSubmitResponse, MyBetsServerResponse, QuoteResponse } from "@/lib/api-types";
import { outcomes } from "@before/core";
import type { PositionSummary } from "@before/phoenix";
import { BUILDER, FakeDeposits, FakeRpc, FakeTrading, newWallet, position, sigOf, signMessage, signWireTx, traderState } from "../__fixtures__/chain";
import { createFixtureReader, FIXTURE_NOW_MS, type FixtureOptions } from "../__fixtures__/reader";
import { getDeps, resetDeps, setDepsForTesting } from "../deps";
import { readServerEnv } from "../env";
import { RateLimiter } from "../rate-limit";
import { statusLine } from "./copy";
import type { BetRecord } from "./model";
import { WalletContext } from "./reconcile";
import { livePositionFacts, matchPosition, unprotectedReason, watchdogStatus } from "./settlement";
import { InMemoryBetStore } from "./store";
import { fundingPaidSoFar, liveValuation } from "./views";

const BASE = "http://localhost/api";
const DE = { "x-vercel-ip-country": "DE" };
const CENT = 0.01;

let now = FIXTURE_NOW_MS;
let rpc: FakeRpc;
let trading: FakeTrading;
let store: InMemoryBetStore;
let fx: FixtureOptions & { marks: Record<string, number>; exchange: Record<string, unknown> };
let wallet: KeyPairSigner;

beforeEach(async () => {
  now = FIXTURE_NOW_MS;
  rpc = new FakeRpc();
  trading = new FakeTrading();
  store = new InMemoryBetStore(() => now);
  fx = { marks: {}, exchange: {} };
  setDepsForTesting({
    phoenix: createFixtureReader(fx),
    now: () => now,
    env: readServerEnv({ NODE_ENV: "test", NEXT_PUBLIC_REAL_BETS: "1", CRON_SECRET: "s3cret", FLIGHT_BUILDER_AUTHORITY: BUILDER }),
    store,
    rpc,
    trading,
    deposits: new FakeDeposits(),
    sleep: async () => {},
    actionLimiter: new RateLimiter(10_000, 60_000, () => now),
  });
  wallet = await newWallet();
});
afterEach(() => resetDeps());

const post = (path: string, body: unknown) =>
  new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...DE }, body: JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = {}) => new Request(`${BASE}${path}`, { headers });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function read<T>(res: Response, status: number): Promise<T> {
  const body = (await res.json()) as T;
  expect(res.status, JSON.stringify(body)).toBe(status);
  return body;
}

async function attest() {
  const c = await read<AttestChallengeResponse>(await attestGET(get(`/attest?wallet=${wallet.address}`)), 200);
  const signature = await signMessage(wallet, c.message);
  await read(await attestPOST(post("/attest", { wallet: wallet.address, message: c.message, signature })), 200);
}

async function quote(): Promise<QuoteResponse> {
  return read<QuoteResponse>(
    await quotePOST(post("/quote", { symbol: "SOL", direction: "up_first", upper: 64.11, lower: 58.01, stake: 10, wallet: wallet.address })),
    200,
  );
}

async function build(): Promise<BetBuildResponse> {
  return read<BetBuildResponse>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 200);
}

const isolated = (o: Partial<{ lots: number; collateral: number; tp: number; sl: number; liq: number }> = {}) =>
  traderState(wallet.address, { isolated: [{ sub: 1, symbol: "SOL", lots: 152, collateral: 9.92, entryTicks: 6107, tp: 6411, sl: 5801, ...o }] });

/** Opens a bet. By default the fixture position holds 1.52 SOL (152 lots) whatever was built. */
async function placeAndConfirm(
  pos: Partial<PositionSummary> | ((b: BetBuildResponse) => Partial<PositionSummary>) = {},
): Promise<{ built: BetBuildResponse; res: BetSubmitResponse }> {
  const built = await build();
  const signed = await signWireTx(wallet, built.tx);
  rpc.confirm(sigOf(signed));
  const p = position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString(), ...(typeof pos === "function" ? pos(built) : pos) });
  trading.allPositions = [p];
  trading.state = isolated({ lots: Math.round(Number(p.peakSize) / 0.01) });
  const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed }), params(built.betId)), 200);
  return { built, res };
}

async function cron() {
  return read<{ ok: boolean; errors: string[] }>(await cronGET(get("/cron/reconcile", { authorization: "Bearer s3cret" })), 200);
}

async function myBets() {
  now += 5_000;
  return read<MyBetsServerResponse>(await meBetsGET(get(`/me/bets?wallet=${wallet.address}`)), 200);
}

async function buildClose(betId: string) {
  return read<BetCloseResponse>(await closePOST(post(`/bets/${betId}/close`, { wallet: wallet.address }), params(betId)), 200);
}

const closedPos = (o: Partial<PositionSummary>) =>
  position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString(), status: "closed", closedAt: new Date(now).toISOString(), closeKey: { slot: 99, slotIndex: 0, eventIndex: 0 }, ...o });

beforeEach(async () => {
  await attest();
});

// ---------------------------------------------------------------------------

describe("position matching never hands one bet another bet's position", () => {
  it("a bet that knows its position id waits instead of falling back to a fuzzy match", () => {
    const bet = { id: "b", symbol: "SOL", direction: "up_first", subaccountIndex: 1, phoenixPositionId: "pos-mine", createdAt: new Date(now) } as BetRecord;
    const other = position({ userPubkey: "w", positionId: "pos-other", openedAt: new Date(now + 1_000).toISOString() });
    expect(matchPosition(bet, [other])).toBeNull();
  });

  it("a quick canary settled < 2 min before the next bet on the same coin: the new bet gets its own position", async () => {
    const a = await placeAndConfirm({ positionId: "pos-A" });
    trading.allPositions = [closedPos({ positionId: "pos-A", closeReason: "takeProfit", netPnl: "5" })];
    now += 30_000;
    await cron();
    expect((await store.getBet(a.built.betId))!.status).toBe("WON");

    // Second SOL bet 35 s later; Phoenix still lists A's (closed) position, opened < 2 min ago.
    trading.state = traderState(wallet.address);
    now += 5_000;
    const b = await build();
    const signed = await signWireTx(wallet, b.tx);
    rpc.confirm(sigOf(signed));
    trading.allPositions = [
      closedPos({ positionId: "pos-A", closeReason: "takeProfit", netPnl: "5", openedAt: new Date(now - 35_000).toISOString() }),
      position({ userPubkey: wallet.address, positionId: "pos-B", openedAt: new Date(now + 1_000).toISOString(), avgEntryPrice: "61.1" }),
    ];
    trading.state = isolated();
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${b.betId}/submit`, { signedTx: signed }), params(b.betId)), 200);
    expect(res.status).toBe("OPEN");
    const bet = (await store.getBet(b.betId))!;
    expect(bet.phoenixPositionId).toBe("pos-B");
    expect(bet.entryPrice).toBe(61.1);
    expect(bet.returnedNative).toBeNull();
  });
});

describe("PENDING_UNKNOWN (§4.9)", () => {
  it("a tx seen only as 'processed' is never failed on blockhash expiry; it opens once confirmed", async () => {
    const built = await build();
    const sig = sigOf(await signWireTx(wallet, built.tx));
    // The wallet's tx is visible by memo (fee payer = wallet) but its status is only "processed".
    rpc.land(sig, wallet.address, `before:v1:${built.betId}`);
    rpc.statuses.set(sig, { slot: 5, err: null, confirmationStatus: "processed" });

    rpc.blockHeight = rpc.lastValid + 500;
    now += 120_000;
    await cron();
    const waiting = (await store.getBet(built.betId))!;
    expect(waiting.status).toBe("PENDING"); // still being checked, never "Nothing was charged"
    expect(waiting.openSig).toBe(sig);

    rpc.confirm(sig);
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
    await cron();
    expect((await store.getBet(built.betId))!.status).toBe("OPEN");
  });

  it("re-sending a signed tx that already landed (preflight: already processed) does not mark it FAILED_OPEN", async () => {
    const built = await build();
    const signed = await signWireTx(wallet, built.tx);
    rpc.confirm(sigOf(signed));
    rpc.sendError = FakeRpc.preflightError();
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed }), params(built.betId)), 200);
    expect(res).toMatchObject({ outcome: "confirmed", status: "OPEN" });
    expect(res.message).not.toMatch(/Nothing was charged/);
  });
});

describe("cash-out race (§4.9 CASHED_OUT vs CLOSED_EXTERNALLY vs trigger)", () => {
  it("position closed while our close signature is still unconfirmed: waits, then CASHED_OUT", async () => {
    const { built } = await placeAndConfirm();
    now += 5_000;
    const c = await buildClose(built.betId);
    const signedClose = await signWireTx(wallet, c.tx);
    const sig = sigOf(signedClose);
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signedClose, kind: "close" }), params(built.betId)), 200);
    expect(res.outcome).toBe("pending");

    trading.allPositions = [closedPos({ closeReason: "closed", netPnl: "-0.3" })];
    now += 10_000;
    await cron();
    expect((await store.getBet(built.betId))!.status).toBe("OPEN"); // not CLOSED_EXTERNALLY

    rpc.confirm(sig);
    now += 10_000;
    await cron();
    const bet = (await store.getBet(built.betId))!;
    expect(bet.status).toBe("CASHED_OUT");
    expect(Number(bet.returnedNative) / 1e6).toBeCloseTo(9.7, 6);
  });

  it("a freshly built close the wallet may still be sending also defers a plain close", async () => {
    const { built } = await placeAndConfirm();
    now += 5_000;
    await buildClose(built.betId);
    trading.allPositions = [closedPos({ closeReason: "closed", netPnl: "-0.3" })];
    await cron();
    expect((await store.getBet(built.betId))!.status).toBe("OPEN");
    rpc.blockHeight = rpc.lastValid + 1; // that close can no longer land
    now += 10_000;
    await cron();
    expect((await store.getBet(built.betId))!.status).toBe("CLOSED_EXTERNALLY");
  });

  it("our close that never lands is released after its blockhash expires (cash-out possible again)", async () => {
    const { built } = await placeAndConfirm();
    now += 5_000;
    const c = await buildClose(built.betId);
    const signedClose = await signWireTx(wallet, c.tx);
    const sig = sigOf(signedClose);
    await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signedClose, kind: "close" }), params(built.betId)), 200);
    expect((await store.getBet(built.betId))!.closeSig).toBe(sig);

    rpc.blockHeight = rpc.lastValid + 1;
    now += 10_000;
    await cron();
    const bet = (await store.getBet(built.betId))!;
    expect(bet.closeSig).toBeNull();
    expect((await store.listEvents(bet.id)).map((e) => e.type)).toContain("close_expired");
    const me = await myBets();
    expect(me.bets[0]).toMatchObject({ status: "OPEN", canCashOut: true });
  });

  it("the target trigger wins the race against a confirmed cash-out: WON, and the message says so", async () => {
    const { built } = await placeAndConfirm();
    now += 5_000;
    const c = await buildClose(built.betId);
    const signed = await signWireTx(wallet, c.tx);
    rpc.confirm(sigOf(signed));
    trading.allPositions = [closedPos({ closeReason: "takeProfit", netPnl: "4.9" })];
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed }), params(built.betId)), 200);
    expect(res.status).toBe("WON");
    expect(res.message).toMatch(/target was reached first/);
    expect(res.bet).toMatchObject({ returned: 14.9, statusLine: "Won · your $14.90 is in your Before balance · Withdraw" });
  });
});

describe("liquidation and lost protection (§4.9 LIQ_RISK / LOST_LIQUIDATED, §4.10)", () => {
  it("liquidation that leaves collateral says what came back, never 'you lost your stake'", async () => {
    const { built } = await placeAndConfirm();
    trading.allPositions = [closedPos({ closeReason: "liquidated", netPnl: "-9.2" })];
    now += 10_000;
    await cron();
    const me = await myBets();
    expect(me.bets[0]).toMatchObject({ status: "LOST_LIQUIDATED", returned: 0.8, result: -9.2 });
    expect(me.bets[0]!.statusLine).toContain("$0.80 returned");
    expect(me.bets[0]!.statusLine).not.toContain("You lost your");
    expect(store.incidents.map((i) => i.kind)).toContain("liquidated");
    expect(built.betId).toBe(me.bets[0]!.id);
    expect(statusLine({ status: "LOST_LIQUIDATED", direction: "up_first", upper: 70, lower: 58, stake: 10, returned: 0 })).toBe(
      "Price gapped past your stop. You lost your $10.00 stake, nothing more.",
    );
  });

  it.each([
    ["both legs gone", { tp: 0, sl: 0 }, "triggers_missing"],
    ["stop leg gone", { sl: 0 }, "triggers_missing"],
    ["size shrank (partial liquidation)", { lots: 100 }, "position_reduced"],
  ])("%s → LIQ_RISK ('Cash out recommended') + one ops alert", async (_n, o, kind) => {
    const { built } = await placeAndConfirm();
    trading.state = isolated(o);
    now += 5_000;
    await cron();
    await cron();
    const bet = (await store.getBet(built.betId))!;
    expect(bet.status).toBe("LIQ_RISK");
    expect(store.incidents.filter((i) => i.kind === kind)).toHaveLength(1);
    expect((await myBets()).bets[0]!.statusLine).toBe("Cash out recommended.");
  });

  it("past the STOP for > 60 s with the position open: 'Cash out recommended', never 'Target reached, tap to collect'", async () => {
    const { built } = await placeAndConfirm();
    fx.marks["SOL"] = 57.9;
    now += 5_000;
    await cron();
    now += 61_000;
    await cron();
    const bet = (await store.getBet(built.betId))!;
    expect(bet.status).toBe("LIQ_RISK");
    expect(store.incidents.map((i) => i.kind)).toContain("stop_stuck");
    const me = await myBets();
    expect(me.bets[0]).toMatchObject({ canCollect: false, canCashOut: true, statusLine: "Cash out recommended." });
  });

  it("an intact bracket stays OPEN; the watchdog ignores lost legs while the mark is past a level", async () => {
    const { built } = await placeAndConfirm();
    now += 5_000;
    await cron();
    expect((await store.getBet(built.betId))!.status).toBe("OPEN");
    const live = livePositionFacts(isolated({ tp: 0, sl: 0 }), 1, "SOL");
    const bet = (await store.getBet(built.betId))!;
    expect(unprotectedReason(live, bet)).toBe("legs_missing");
    expect(
      watchdogStatus({ bet, mark: 64.2, now, marketActive: true, beyondSince: now - 1_000, liquidationPrice: null, p90Days: null, unprotected: true }),
    ).toBe("NEAR_TARGET");
  });
});

describe("money shown vs engine (§4.5 recompute at the actual fill, §4.7 V and Hold)", () => {
  const fullFill = (b: BetBuildResponse, fill: number): Partial<PositionSummary> => {
    const size = String(Math.round(b.quote.underTheHood.lots) / 100);
    return { avgEntryPrice: String(fill), peakSize: size, entrySize: size };
  };

  it("after a fill 0.3 % worse than the quote, both get-back amounts move by the real cost (no stale ticket numbers)", async () => {
    const q = await quote();
    const mark = q.mark;
    const fill = Math.round(mark * 1.003 * 100) / 100;
    const { built, res } = await placeAndConfirm((b) => fullFill(b, fill));
    const size = built.quote.underTheHood.lots * 0.01;
    const f = 0.00085;
    expect(built.quote.underTheHood.fees.open).toBeCloseTo(f * size * mark, 3);
    const shift = -size * (fill - mark) * (1 + f);
    expect(Math.abs(shift)).toBeGreaterThan(0.2); // the stale ticket numbers would be off by this much
    for (const view of [res.bet!, (await myBets()).bets[0]!]) {
      expect(Math.abs(view.getBackIfTarget - (built.describe.getBackIfTarget + shift))).toBeLessThan(CENT);
      expect(Math.abs(view.getBackIfStop - (built.describe.getBackIfStop + shift))).toBeLessThan(CENT);
      expect(view.getBackIfTargetAtLeast).not.toBeNull();
      expect(Math.abs(view.getBackIfTargetAtLeast! - (built.describe.getBackIfTargetAtLeast + shift))).toBeLessThan(CENT);
      expect(view.summary).toBe(`If $64.11 first: get back $${view.getBackIfTarget.toFixed(2)} · If $58.01 first: get back $${view.getBackIfStop.toFixed(2)}`);
    }
  });

  it("a full fill at the quoted mark reproduces the ticket amounts to the cent", async () => {
    const q = await quote();
    const { built, res } = await placeAndConfirm((b) => fullFill(b, q.mark));
    for (const view of [res.bet!, (await myBets()).bets[0]!]) {
      expect(Math.abs(view.getBackIfTarget - built.describe.getBackIfTarget)).toBeLessThan(CENT);
      expect(Math.abs(view.getBackIfTargetAtLeast! - built.describe.getBackIfTargetAtLeast)).toBeLessThan(CENT);
      expect(Math.abs(view.getBackIfStop - built.describe.getBackIfStop)).toBeLessThan(CENT);
    }
  });

  it("a smaller position than built (partial fill): amounts are the engine's for the size actually held", async () => {
    const q = await quote();
    const { built, res } = await placeAndConfirm({ avgEntryPrice: String(q.mark), peakSize: "1.52", entrySize: "1.52" });
    expect(built.quote.underTheHood.lots).toBeGreaterThan(152);
    const exp = outcomes({
      direction: "up",
      upper: 64.11,
      lower: 58.01,
      stake: 10,
      size: 1.52,
      fillPrice: q.mark,
      fee: 0.00085,
      fundingPerDay: built.quote.underTheHood.fundingPerDay,
      meanIfUp: built.quote.timing.meanIfUpDays,
      meanIfDown: built.quote.timing.meanIfDownDays,
      chance: built.quote.chance,
      tick: 0.01,
    });
    expect(Math.abs(res.bet!.getBackIfTarget - exp.getBackIfTarget)).toBeLessThan(CENT);
    expect(Math.abs(res.bet!.getBackIfStop - exp.getBackIfStop)).toBeLessThan(CENT);
    expect(res.bet!.getBackIfTarget).toBeLessThan(built.describe.getBackIfTarget - 0.5);
  });

  it("funding moving from 'unsettled' into the collateral changes neither V nor Hold", async () => {
    const { built } = await placeAndConfirm();
    const bet = (await store.getBet(built.betId))!;
    const quoteRec = await store.getQuote(bet.quoteId!);
    const withFunding = (collateral: number, owed: number) => {
      const s = isolated({ collateral });
      const m = s.snapshot.subaccounts[1]!.margin as unknown as { unsettledFundingOwed: { value: number; decimals: number; ui: string } };
      // Phoenix sign: positive = the trader receives; owed by the trader = negative.
      m.unsettledFundingOwed = { value: Math.round(-owed * 1e6), decimals: 6, ui: (-owed).toFixed(6) };
      return s;
    };
    trading.state = withFunding(9.92, 0.3);
    const before = (await liveValuation(new WalletContext(getDeps(), wallet.address), bet, quoteRec))!;
    trading.state = withFunding(9.62, 0);
    const after = (await liveValuation(new WalletContext(getDeps(), wallet.address), bet, quoteRec))!;
    expect(before.cashOutValue).not.toBeNull();
    expect(Math.abs(before.cashOutValue! - after.cashOutValue!)).toBeLessThan(CENT);
    expect(Math.abs(before.holdValue! - after.holdValue!)).toBeLessThan(CENT);
    expect(Math.abs(before.fundingSoFar! - after.fundingSoFar!)).toBeLessThan(CENT);
    expect(after.fundingSoFar!).toBeGreaterThan(0.29);
  });

  it("fundingPaidSoFar: 0 at t0 with collateral = C − open fee; unsettled only when the size changed", () => {
    const base = { stake: 10, size: 1.52, fillPrice: 61.07, fee: 0.00085 };
    const k0 = 10 - 0.00085 * 1.52 * 61.07;
    expect(fundingPaidSoFar({ ...base, collateral: k0, unsettledOwed: 0, sizeIntact: true })!).toBeCloseTo(0, 9);
    expect(fundingPaidSoFar({ ...base, collateral: k0 - 0.2, unsettledOwed: 0.05, sizeIntact: true })!).toBeCloseTo(0.25, 9);
    expect(fundingPaidSoFar({ ...base, collateral: k0 - 3, unsettledOwed: 0.05, sizeIntact: false })).toBe(0.05);
    expect(fundingPaidSoFar({ ...base, collateral: null, unsettledOwed: null, sizeIntact: true })).toBeNull();
  });

  it("after a partial liquidation the cash-out value uses the size Phoenix still holds", async () => {
    const { built } = await placeAndConfirm();
    const bet = (await store.getBet(built.betId))!;
    const quoteRec = await store.getQuote(bet.quoteId!);
    trading.state = isolated();
    const full = (await liveValuation(new WalletContext(getDeps(), wallet.address), bet, quoteRec))!;
    trading.state = isolated({ lots: 76, collateral: 9.92 });
    const half = (await liveValuation(new WalletContext(getDeps(), wallet.address), bet, quoteRec))!;
    // Same collateral, half the size: the exit fee (and any PnL) is on 76 lots, not 152.
    expect(half.cashOutValue!).toBeGreaterThan(full.cashOutValue!);
  });
});

describe("D6: one open bet per coin", () => {
  /** Both builds pass the D6 check before either inserts its bet (the worst interleaving). */
  async function racedBuilds(createdAtOffsets: [number, number]) {
    const [q1, q2] = await Promise.all([quote(), quote()]);
    const insert = store.insertBet.bind(store);
    let arrived = 0;
    let release!: () => void;
    const barrier = new Promise<void>((r) => (release = r));
    store.insertBet = async (b) => {
      const order = arrived++;
      if (arrived === 2) release();
      await barrier;
      return insert({ ...b, createdAt: new Date(now + createdAtOffsets[order]!) });
    };
    const results = await Promise.all([
      betsPOST(post("/bets", { quoteId: q1.quoteId, wallet: wallet.address })),
      betsPOST(post("/bets", { quoteId: q2.quoteId, wallet: wallet.address })),
    ]);
    expect(arrived).toBe(2);
    return results.map((r) => r.status);
  }

  it("a same-millisecond tie retires both builds rather than letting both through", async () => {
    expect(await racedBuilds([0, 0])).toEqual([409, 409]);
    expect((await store.listBets({ wallet: wallet.address, includeCanary: true })).every((b) => b.status === "FAILED_OPEN")).toBe(true);
  });

  it("two concurrent builds for the same coin never both hand out a transaction", async () => {
    const statuses = await racedBuilds([0, 40]);
    expect(statuses).toEqual([200, 409]);
    const all = await store.listBets({ wallet: wallet.address, includeCanary: true });
    expect(all.map((b) => b.status).sort()).toEqual(["FAILED_OPEN", "PENDING"]);
    const retired = all.find((b) => b.status === "FAILED_OPEN")!;
    expect(retired.openSig).toBeNull(); // hidden from My Bets, never had a tx to sign
    expect((await store.listEvents(retired.id)).map((e) => e.type)).toContain("d6_rejected");
  });
});
