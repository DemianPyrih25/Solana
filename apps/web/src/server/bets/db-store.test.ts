/**
 * BetStore contract: the same scenarios against InMemoryBetStore and DbBetStore (PGlite in memory),
 * so the Postgres-backed store can replace the in-memory one without touching routes.
 */
import { createRepository, openDatabase, type Database } from "@before/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DbBetStore } from "./db-store";
import type { BetQuoteRecord, BetRecord } from "./model";
import { InMemoryBetStore, type BetStore } from "./store";

const W1 = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const W2 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const T0 = Date.parse("2026-12-07T12:00:00.000Z");

const newBet = (o: Partial<BetRecord> = {}): Omit<BetRecord, "id" | "code" | "createdAt"> => ({
  wallet: W1,
  symbol: "SOL",
  direction: "up_first",
  upperTicks: 7000,
  lowerTicks: 5800,
  tickUsd: 0.01,
  stakeNative: 10_000_000n,
  lots: 152,
  entryPrice: null,
  notional: 94.29,
  pEntry: 0.336,
  quoteId: "q_1",
  openSig: null,
  submitMode: "wallet",
  subaccountIndex: null,
  phoenixPositionId: null,
  status: "PENDING",
  closeReason: null,
  closeSig: null,
  returnedNative: null,
  netPnl: null,
  fees: null,
  funding: null,
  builderFeeEst: 0.094,
  setupRentLamports: null,
  isCanary: false,
  isDemo: false,
  openedAt: null,
  settledAt: null,
  ...o,
});

const quote: BetQuoteRecord = {
  id: "q_1",
  wallet: W1,
  symbol: "SOL",
  direction: "up_first",
  upperTicks: 7000,
  lowerTicks: 5800,
  stakeNative: 10_000_000n,
  mark: 62.03,
  p: 0.336,
  lots: 152,
  notional: 94.29,
  rWin: 21.79,
  rWinMin: 21.27,
  rLose: 3.58,
  cost: 0.3,
  liqEst: 56.83,
  liqStress: 57.35,
  slExecTicks: 5631,
  params: { feePerSide: 0.00085 },
  canary: false,
  expiresAt: new Date(T0 + 15_000),
  createdAt: new Date(T0),
};

let handle: Database;
beforeAll(async () => {
  handle = await openDatabase({ kind: "pglite", dataDir: null });
}, 30_000);
afterAll(() => handle.close());

const stores: [string, () => BetStore][] = [
  ["InMemoryBetStore", () => new InMemoryBetStore(() => T0)],
  ["DbBetStore", () => new DbBetStore(async () => createRepository(handle.db), "pglite", () => T0)],
];

describe.each(stores)("%s", (_name, make) => {
  it("quotes round-trip (no TTL on bet-time records)", async () => {
    const s = make();
    await s.insertQuote(quote);
    await s.insertQuote({ ...quote, rWin: 22 });
    expect(await s.getQuote("q_1")).toEqual({ ...quote, rWin: 22 });
    expect(await s.getQuote("q_none")).toBeNull();
  });

  it("bets: insert, compare-and-set update, lookups, list order and filters", async () => {
    const s = make();
    const a = await s.insertBet({ ...newBet(), createdAt: new Date(T0 + 1) });
    expect(a).toMatchObject({ ...newBet(), createdAt: new Date(T0 + 1) });
    expect(a.code).toMatch(/^[23456789a-hjkmnp-z]{8}$/);
    await expect(s.insertBet({ ...newBet(), code: a.code })).rejects.toThrow();

    expect(await s.updateBet(a.id, { status: "OPEN" }, ["QUOTED"])).toBeNull();
    const open = await s.updateBet(a.id, { status: "OPEN", entryPrice: 62.05, openedAt: new Date(T0 + 5), subaccountIndex: 1, lots: 150 }, ["PENDING"]);
    expect(open).toMatchObject({ status: "OPEN", entryPrice: 62.05, subaccountIndex: 1, lots: 150 });
    const settled = await s.updateBet(a.id, { status: "WON", returnedNative: 21_790_000n, netPnl: 11.79, closeSig: "sigC", settledAt: new Date(T0 + 9) });
    expect(settled).toMatchObject({ status: "WON", netPnl: 11.79, returnedNative: 21_790_000n });
    expect(await s.getBet(a.id)).toEqual(settled);
    expect(await s.getBetByCode(a.code)).toEqual(settled);
    expect(await s.getBet("00000000-0000-4000-8000-000000000000")).toBeNull();

    const b = await s.insertBet({ ...newBet({ wallet: W2, isCanary: true, status: "OPEN", openedAt: new Date(T0) }), createdAt: new Date(T0 + 2) });
    await s.insertBet({ ...newBet({ wallet: W2, isDemo: true, status: "OPEN" }), createdAt: new Date(T0 + 3) });
    const mine = (await s.listBets()).filter((x) => [a.id, b.id].includes(x.id));
    expect(mine.map((x) => x.id)).toEqual([b.id, a.id]);
    expect((await s.listBets({ wallet: W2 })).map((x) => x.id)).toEqual([b.id]);
    expect((await s.listBets({ wallet: W2, includeDemo: true })).length).toBe(2);
    expect(await s.listBets({ wallet: W2, includeCanary: false })).toEqual([]);
    expect((await s.listBets({ wallet: W1, statuses: ["WON"], onChainOnly: true })).map((x) => x.id)).toEqual([a.id]);
    expect(await s.walletsWithStatuses(["OPEN"])).toContain(W2);
  });

  it("events dedupe on (bet, type, sig) only for signed events; alerts fire once", async () => {
    const s = make();
    const bet = await s.insertBet(newBet());
    expect(await s.appendEvent({ betId: bet.id, type: "settled", sig: "s1", payload: { x: 1 } })).toBe(true);
    expect(await s.appendEvent({ betId: bet.id, type: "settled", sig: "s1" })).toBe(false);
    expect(await s.appendEvent({ betId: bet.id, type: "beyond_level", payload: { mark: 70.1 } })).toBe(true);
    expect(await s.appendEvent({ betId: bet.id, type: "beyond_level" })).toBe(true);
    const ev = await s.listEvents(bet.id);
    expect(ev.map((e) => [e.type, e.sig])).toEqual([
      ["settled", "s1"],
      ["beyond_level", null],
      ["beyond_level", null],
    ]);
    expect(ev[0]?.payload).toEqual({ x: 1 });
    expect(await s.markAlert(bet.id, "LIQ_RISK")).toBe(true);
    expect(await s.markAlert(bet.id, "LIQ_RISK")).toBe(false);
  });

  it("attestations, trader accounts, analytics and incidents", async () => {
    const s = make();
    const att = { wallet: W1, attestedAt: new Date(T0), attestVersion: "v1", attestSig: "sig", ipCountry: "DE", message: "I confirm…" };
    expect(await s.getAttestation(W1)).toBeNull();
    await s.upsertAttestation(att);
    expect(await s.getAttestation(W1)).toEqual(att);
    const ta = { wallet: W2, registeredVia: "flight" as const, onboardSig: null, rentPaidLamports: 38_000_000n, at: new Date(T0) };
    await s.upsertTraderAccount(ta);
    expect(await s.getTraderAccount(W2)).toEqual(ta);
    expect(await s.insertAnalytics([{ wallet: null, session: "s", name: "visit", props: null, at: new Date(T0) }])).toBe(1);
    const bet = await s.insertBet(newBet());
    await s.insertIncident({ kind: "LIQ_RISK", betId: bet.id, detail: { liq: 57.5 }, at: new Date(T0 + 10_000) });
    expect((await s.listIncidents(1))[0]).toEqual({ kind: "LIQ_RISK", betId: bet.id, detail: { liq: 57.5 }, at: new Date(T0 + 10_000) });
  });
});
