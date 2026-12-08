import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "./client";
import { BetNotFoundError, EVENT_NAMES, FUNNEL, createRepository, newBetCode, type NewBetInput, type Repository } from "./repo";
import { DEMO_WALLETS, clearDemoData, seedDemoData } from "./seed";

let handle: Database;
let repo: Repository;

beforeAll(async () => {
  handle = await openDatabase({ kind: "pglite", dataDir: null });
  repo = createRepository(handle.db);
}, 30_000);
afterAll(() => handle.close());
beforeEach(async () => {
  await handle.db.execute(
    sql`truncate table alerts_sent, bet_events, shares, ops_incidents, bets, quotes, events, builder_fees, trader_accounts, users, markets`,
  );
});

const W1 = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const W2 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const T0 = new Date("2026-12-07T12:00:00.000Z");
const at = (sec: number) => new Date(T0.getTime() + sec * 1000);

/** PLAN §4.8 example A: SOL $70 before $58, up first, $10. */
const exampleA = (o: Partial<NewBetInput> = {}): NewBetInput => ({
  wallet: W1,
  symbol: "SOL",
  direction: "up_first",
  upperTicks: 7000n,
  lowerTicks: 5800n,
  tickUsd: 0.01,
  stakeNative: 10_000_000n,
  lots: 152n,
  pEntry: 0.336,
  notional: 94.29,
  builderFeeEst: 0.094,
  quoteId: "q_test",
  ...o,
});

const quoteRow = (o: { id?: string; expiresAt: Date; wallet?: string | null; canary?: boolean }) => ({
  ...(o.id ? { id: o.id } : {}),
  wallet: o.wallet ?? null,
  symbol: "SOL",
  direction: "up_first" as const,
  upperTicks: 7000n,
  lowerTicks: 5800n,
  stakeNative: 10_000_000n,
  mark: 62.03,
  p: 0.336,
  lots: 152n,
  notional: 94.29,
  rWin: 21.79,
  rWinMin: 21.27,
  rLose: 3.58,
  cost: 0.3,
  liqEst: 56.83,
  liqStress: 57.35,
  slExecTicks: 5631n,
  params: { quoteId: null, outcomes: { getBackIfTarget: 21.79 } },
  canary: o.canary ?? false,
  expiresAt: o.expiresAt,
});

describe("quotes with TTL", () => {
  it("round-trips bigint columns and expires at expires_at", async () => {
    const q = await repo.createQuote(quoteRow({ expiresAt: at(15) }));
    expect(q.id).toMatch(/^q_[0-9a-f-]{36}$/);
    const got = await repo.getQuote(q.id, at(14.999));
    expect(got).toMatchObject({ upperTicks: 7000n, stakeNative: 10_000_000n, slExecTicks: 5631n, rWin: 21.79, canary: false });
    expect(got?.params).toEqual({ quoteId: null, outcomes: { getBackIfTarget: 21.79 } });
    expect(await repo.getQuote(q.id, at(15))).toBeNull();
    expect(await repo.getQuote("q_missing", at(0))).toBeNull();
  });

  it("takeQuote is single use and respects the TTL", async () => {
    const q = await repo.createQuote(quoteRow({ expiresAt: at(15), wallet: W1, canary: true }));
    expect(await repo.takeQuote(q.id, at(16))).toBeNull();
    expect((await repo.takeQuote(q.id, at(1)))?.canary).toBe(true);
    expect(await repo.takeQuote(q.id, at(1))).toBeNull();
  });

  it("purges expired quotes only", async () => {
    await repo.createQuote(quoteRow({ expiresAt: at(-60) }));
    const live = await repo.createQuote(quoteRow({ expiresAt: at(60) }));
    expect(await repo.purgeExpiredQuotes(at(0))).toBe(1);
    expect(await repo.getQuote(live.id, at(0))).not.toBeNull();
  });
});

describe("bets and status history (§4.9)", () => {
  it("createBet assigns a share code and records a 'created' event", async () => {
    const bet = await repo.createBet(exampleA());
    expect(bet.code).toMatch(/^[23456789a-hjkmnp-z]{8}$/);
    expect(bet).toMatchObject({ status: "QUOTED", isDemo: false, isCanary: false, tickUsd: "0.01", stakeNative: 10_000_000n });
    const ev = await repo.listBetEvents(bet.id);
    expect(ev.map((e) => e.type)).toEqual(["created"]);
    expect(await repo.getBetByCode(bet.code)).toMatchObject({ id: bet.id });
  });

  it("retries a colliding generated code; an explicit duplicate code throws", async () => {
    await repo.createBet(exampleA({ code: "dupcode2" }));
    await expect(repo.createBet(exampleA({ code: "dupcode2" }))).rejects.toThrow();
    expect(newBetCode()).not.toBe(newBetCode());
  });

  it("walks PENDING → OPEN → WON with events, stamps, and settlement numbers", async () => {
    const bet = await repo.createBet(exampleA({ status: "PENDING", openSig: "sigOpen", createdAt: at(0) }));
    const open = await repo.updateBetStatus(bet.id, {
      status: "OPEN",
      at: at(1),
      patch: { entryPrice: 62.05, subaccountIndex: 1, phoenixPositionId: "pos1" },
    });
    expect(open.changed).toBe(true);
    expect(open.bet).toMatchObject({ status: "OPEN", entryPrice: "62.05", subaccountIndex: 1 });
    expect(open.bet.openedAt?.toISOString()).toBe(at(1).toISOString());
    expect(open.event).toMatchObject({ type: "status", sig: null, payload: { from: "PENDING", to: "OPEN" } });

    const won = await repo.updateBetStatus(bet.id, {
      status: "WON",
      at: at(3600),
      patch: { closeReason: "takeProfit", closeSig: "sigClose", returnedNative: 21_790_000n, netPnl: 11.79, fees: "0.17", funding: "0.14" },
    });
    expect(won.bet).toMatchObject({ status: "WON", closeSig: "sigClose", returnedNative: 21_790_000n, netPnl: "11.79" });
    expect(won.bet.settledAt?.toISOString()).toBe(at(3600).toISOString());
    expect(won.bet.openedAt?.toISOString()).toBe(at(1).toISOString());
    const history = await repo.listBetEvents(bet.id);
    expect(history.map((e) => [e.type, e.sig])).toEqual([
      ["created", "sigOpen"],
      ["status", null],
      ["status", "sigClose"],
    ]);
  });

  it("is idempotent on (bet, close_sig): the cron seeing the same settlement twice writes nothing", async () => {
    const bet = await repo.createBet(exampleA({ status: "OPEN", openedAt: at(0) }));
    const u = { status: "LOST_STOP" as const, patch: { closeSig: "sigStop", returnedNative: 3_580_000n, closeReason: "stopLoss" } };
    expect((await repo.updateBetStatus(bet.id, u)).changed).toBe(true);
    const again = await repo.updateBetStatus(bet.id, u);
    expect(again).toMatchObject({ changed: false, reason: "duplicate", event: null });
    expect(await repo.listBetEvents(bet.id)).toHaveLength(2);
  });

  it("terminal states are sticky unless forced; `from` is compare-and-set", async () => {
    const bet = await repo.createBet(exampleA({ status: "PENDING" }));
    expect(await repo.updateBetStatus(bet.id, { status: "OPEN", from: ["QUOTED"] })).toMatchObject({ changed: false, reason: "from_mismatch" });
    await repo.updateBetStatus(bet.id, { status: "OPEN", from: ["PENDING", "PENDING_UNKNOWN"] });
    await repo.updateBetStatus(bet.id, { status: "CASHED_OUT", patch: { closeSig: "sigCash" } });
    expect(await repo.updateBetStatus(bet.id, { status: "OPEN" })).toMatchObject({ changed: false, reason: "terminal" });
    const forced = await repo.updateBetStatus(bet.id, { status: "ERROR_REVERSED", force: true, eventType: "ops_correction" });
    expect(forced).toMatchObject({ changed: true, bet: { status: "ERROR_REVERSED" }, event: { type: "ops_correction" } });
  });

  it("FAILED_OPEN does not stamp opened_at; unknown bets throw", async () => {
    const bet = await repo.createBet(exampleA({ status: "PENDING_UNKNOWN" }));
    const r = await repo.updateBetStatus(bet.id, { status: "FAILED_OPEN" });
    expect(r.bet.openedAt).toBeNull();
    expect(r.bet.settledAt).toBeNull();
    await expect(repo.updateBetStatus("00000000-0000-0000-0000-000000000000", { status: "OPEN" })).rejects.toBeInstanceOf(BetNotFoundError);
  });

  it("addBetEvent dedupes on (bet, type, sig) but not on unsigned events", async () => {
    const bet = await repo.createBet(exampleA());
    expect(await repo.addBetEvent({ betId: bet.id, type: "near_target", sig: "s1" })).toBe(true);
    expect(await repo.addBetEvent({ betId: bet.id, type: "near_target", sig: "s1" })).toBe(false);
    expect(await repo.addBetEvent({ betId: bet.id, type: "near_target" })).toBe(true);
    expect(await repo.addBetEvent({ betId: bet.id, type: "near_target" })).toBe(true);
  });

  it("lists by wallet (scopes, newest first), active bets/wallets, and the one-bet-per-asset check", async () => {
    const a = await repo.createBet(exampleA({ status: "OPEN", openedAt: at(10) }));
    const b = await repo.createBet(exampleA({ symbol: "ETH", status: "WON", openedAt: at(20) }));
    await repo.createBet(exampleA({ wallet: W2, status: "PENDING" }));
    await repo.createBet(exampleA({ status: "OPEN", openedAt: at(30), isDemo: true, symbol: "BTC" }));
    expect((await repo.listBetsByWallet(W1)).map((x) => x.id)).toEqual([b.id, a.id]);
    expect((await repo.listBetsByWallet(W1, { scope: "live" })).map((x) => x.id)).toEqual([a.id]);
    expect((await repo.listBetsByWallet(W1, { scope: "settled" })).map((x) => x.id)).toEqual([b.id]);
    expect(await repo.listBetsByWallet(W1, { includeDemo: true })).toHaveLength(3);
    expect((await repo.listActiveWallets()).sort()).toEqual([W1, W2].sort());
    expect((await repo.listActiveBets()).map((x) => x.wallet).sort()).toEqual([W1, W2].sort());
    expect((await repo.findActiveBet(W1, "SOL"))?.id).toBe(a.id);
    expect(await repo.findActiveBet(W1, "ETH")).toBeNull();
  });
});

describe("feed, proof and stats", () => {
  async function fixture() {
    const open = await repo.createBet(exampleA({ status: "OPEN", openedAt: at(-60), stakeNative: 7_500_000n }));
    const won = await repo.createBet(exampleA({ wallet: W2, symbol: "ETH", tickUsd: "0.1", upperTicks: 15087n, lowerTicks: 13651n, status: "OPEN", openedAt: at(-3600) }));
    await repo.updateBetStatus(won.id, { status: "WON", at: at(-30), patch: { closeSig: "sigW", returnedNative: 21_790_000n } });
    const canary = await repo.createBet(exampleA({ wallet: W2, status: "OPEN", isCanary: true, openedAt: at(-120), symbol: "BTC", tickUsd: 1, upperTicks: 46864n, lowerTicks: 45936n }));
    await repo.updateBetStatus(canary.id, { status: "LOST_STOP", at: at(-100) });
    const recent = await repo.createBet(exampleA({ wallet: "Recent1111111111111111111111111111111111111", status: "OPEN", openedAt: at(-5) }));
    await repo.createBet(exampleA({ status: "PENDING" }));
    await repo.createBet(exampleA({ status: "FAILED_OPEN" }));
    await repo.createBet(exampleA({ wallet: DEMO_WALLETS[0], status: "OPEN", openedAt: at(-50), isDemo: true }));
    await repo.createBet(exampleA({ wallet: "Liquidated11111111111111111111111111111111", status: "LOST_LIQUIDATED", openedAt: at(-500) }));
    return { open, won, canary, recent };
  }

  it("feed: delayed, privacy-bucketed, prices from ticks, no pending/failed/demo rows, opt-out honoured", async () => {
    const { open, won } = await fixture();
    const feed = await repo.listFeed({ now: T0, delaySeconds: 10 });
    expect(feed.map((f) => f.code)).not.toContain((await repo.listBetsByWallet("Recent1111111111111111111111111111111111111"))[0]!.code);
    expect(feed.every((f) => !f.isDemo)).toBe(true);
    const first = feed.find((f) => f.code === open.code)!;
    expect(first).toMatchObject({ symbol: "SOL", upper: 70, lower: 58, chanceAtEntry: 0.336, stakeBucket: "$5–10", wallet: "7xKX…gAsU", status: "OPEN" });
    expect(JSON.stringify(first)).not.toContain(W1);
    expect(feed.find((f) => f.code === won.code)).toMatchObject({ upper: 1508.7, lower: 1365.1, status: "WON" });
    expect(feed).toHaveLength(4);

    await repo.setHideFromFeed(W1, true);
    expect((await repo.listFeed({ now: T0 })).map((f) => f.code)).not.toContain(open.code);
    const withDemo = await repo.listFeed({ now: T0, includeDemo: true });
    expect(withDemo.filter((f) => f.isDemo)).toHaveLength(1);
  });

  it("proof: confirmed bets only, canary flagged, demo excluded unless asked", async () => {
    const { won, canary } = await fixture();
    const proof = await repo.listProof();
    expect(proof).toHaveLength(5);
    expect(proof.every((p) => !p.isDemo)).toBe(true);
    expect(proof.find((p) => p.code === won.code)).toMatchObject({ stake: 10, returned: 21.79, closeSig: "sigW", wallet: "9WzD…AWWM" });
    expect(proof.find((p) => p.code === canary.code)).toMatchObject({ isCanary: true, upper: 46864, lower: 45936 });
    expect((await repo.listProof({ includeDemo: true })).filter((p) => p.isDemo)).toHaveLength(1);

    expect(await repo.proofCounts()).toEqual({
      total: 5,
      open: 2,
      won: 1,
      lostStop: 1,
      cashedOut: 0,
      liquidated: 1,
      canary: 1,
      distinctWallets: 4,
      distinctSettledWallets: 1,
    });
  });

  it("stats: §12 metrics, builder fees and funnel", async () => {
    await fixture();
    await repo.upsertBuilderFeeDay({ day: "2026-12-07", directUsdc: 0.5, pendingUsdc: "0.25" });
    await repo.upsertBuilderFeeDay({ day: "2026-12-07", claimedSig: "sigClaim" });
    for (const name of ["visit", "visit", "connect", "bet_confirmed", "not_a_funnel_event"]) await repo.recordEvent({ name, session: "s1" });
    const s = await repo.stats();
    expect(s).toMatchObject({ total: 5, realBets: 4, settledBets: 2, liquidated: 1, includesDemo: false });
    expect(s.notionalUsd).toBeCloseTo(94.29 * 5, 6);
    expect(s.builderFeesEstUsd).toBeCloseTo(0.094 * 5, 6);
    expect(s.builderFeesDirectUsd).toBe(0.5);
    expect(s.builderFeesPendingUsd).toBe(0.25);
    expect(s.funnel).toEqual({ visit: 2, connect: 1, attest_signed: 0, onboard_done: 0, quote: 0, bet_signed: 0, bet_confirmed: 1, settled: 0 });
    expect(s.byStatus.PENDING).toBe(1);
    expect(FUNNEL.every((n) => (EVENT_NAMES as readonly string[]).includes(n))).toBe(true);
  });
});

describe("shares, alerts, users, ops", () => {
  it("one share per bet with open/take counters", async () => {
    const bet = await repo.createBet(exampleA());
    const s1 = await repo.createShare(bet.id);
    const s2 = await repo.createShare(bet.id);
    expect(s1.code).toBe(bet.code);
    expect(s2).toEqual(s1);
    expect((await repo.recordShareOpen(bet.code))?.opens).toBe(1);
    expect((await repo.recordShareOpen(bet.code))?.opens).toBe(2);
    expect((await repo.recordShareTake(bet.code))?.takes).toBe(1);
    expect(await repo.recordShareOpen("nope")).toBeNull();
    expect((await repo.getShare(bet.code))?.bet.id).toBe(bet.id);
  });

  it("alerts dedupe: only the first claim of (bet, kind) wins", async () => {
    const bet = await repo.createBet(exampleA());
    expect(await repo.wasAlertSent(bet.id, "LIQ_RISK")).toBe(false);
    const claims = await Promise.all([repo.markAlertSent(bet.id, "LIQ_RISK"), repo.markAlertSent(bet.id, "LIQ_RISK")]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await repo.markAlertSent(bet.id, "NEAR_STOP")).toBe(true);
    expect(await repo.wasAlertSent(bet.id, "LIQ_RISK")).toBe(true);
  });

  it("users: attestation upsert keeps other fields; trader accounts; markets cache", async () => {
    await repo.setHideFromFeed(W1, true);
    const u = await repo.recordAttestation({ wallet: W1, version: "v1", sig: "attSig", ipCountry: "DE", at: at(0) });
    expect(u).toMatchObject({ hideFromFeed: true, attestVersion: "v1", ipCountry: "DE" });
    const ta = await repo.upsertTraderAccount({ wallet: W2, registeredVia: "flight", rentPaidLamports: 38_000_000n });
    expect(ta).toMatchObject({ registeredVia: "flight", rentPaidLamports: 38_000_000n });
    expect(await repo.getUser(W2)).not.toBeNull();
    await repo.upsertMarket({ symbol: "SOL", tickUsd: 0.01, lotSize: 0.01, maxLev: 25, maintFactor: 0.02, takerFee: 0.00035, tier1MaxLots: 1n, oiCapLots: 2n, status: "active" });
    const m = await repo.upsertMarket({ symbol: "SOL", tickUsd: "0.01", lotSize: 0.01, maxLev: 25, maintFactor: 0.02, takerFee: 0.00035, tier1MaxLots: 1n, oiCapLots: 2n, status: "paused" });
    expect(m).toMatchObject({ status: "paused", tickUsd: "0.01" });
    expect((await repo.getMarket("SOL"))?.status).toBe("paused");
  });

  it("ops incidents", async () => {
    const bet = await repo.createBet(exampleA());
    await repo.recordIncident({ kind: "LIQ_RISK", betId: bet.id, detail: { liq: 57.5 }, at: at(0) });
    await repo.recordIncident({ kind: "fee_payer_low", detail: { sol: 0.4 }, at: at(1) });
    expect((await repo.listIncidents()).map((i) => i.kind)).toEqual(["fee_payer_low", "LIQ_RISK"]);
    expect(await repo.listIncidents({ kind: "LIQ_RISK" })).toHaveLength(1);
  });
});

describe("seed (local demo data)", () => {
  it("writes engine-priced demo bets flagged is_demo, without signatures, hidden from public queries", async () => {
    const ids = await seedDemoData(repo, { now: T0 });
    expect(ids.length).toBeGreaterThanOrEqual(5);
    expect(await repo.listProof()).toEqual([]);
    expect(await repo.listFeed({ now: T0 })).toEqual([]);
    expect((await repo.proofCounts()).total).toBe(0);
    const demo = await repo.listProof({ includeDemo: true });
    expect(demo).toHaveLength(ids.length);
    expect(demo.every((p) => p.isDemo && p.openSig === null && p.closeSig === null)).toBe(true);
    const a = demo.find((p) => p.symbol === "SOL" && p.upper === 70 && p.status === "OPEN")!;
    expect(a.chanceAtEntry).toBeCloseTo(0.336, 3);
    // Re-seeding replaces, never duplicates; clearing removes only demo rows.
    const real = await repo.createBet(exampleA({ status: "OPEN", openedAt: at(-60) }));
    await seedDemoData(repo, { now: T0 });
    expect(await repo.listProof({ includeDemo: true })).toHaveLength(ids.length + 1);
    expect(await clearDemoData(repo)).toBe(ids.length);
    expect((await repo.listProof({ includeDemo: true })).map((p) => p.code)).toEqual([real.code]);
  });
});

describe("low-level store primitives (BetStore parity)", () => {
  it("patchBet is a compare-and-set without events", async () => {
    const bet = await repo.createBet(exampleA({ status: "PENDING", recordCreatedEvent: false, id: "11111111-1111-4111-8111-111111111111" }));
    expect(bet.id).toBe("11111111-1111-4111-8111-111111111111");
    expect(await repo.listBetEvents(bet.id)).toEqual([]);
    expect(await repo.patchBet(bet.id, { status: "OPEN" }, ["QUOTED"])).toBeNull();
    const upd = await repo.patchBet(bet.id, { status: "OPEN", entryPrice: "62.04", openedAt: at(1) }, ["PENDING"]);
    expect(upd).toMatchObject({ status: "OPEN", entryPrice: "62.04" });
    expect(await repo.patchBet(bet.id, {}, ["OPEN"])).toMatchObject({ id: bet.id });
    expect(await repo.patchBet("00000000-0000-0000-0000-000000000000", { status: "OPEN" })).toBeNull();
    expect(await repo.listBetEvents(bet.id)).toEqual([]);
  });

  it("listBets filters and walletsWithStatuses skips demo rows", async () => {
    await repo.createBet(exampleA({ status: "OPEN", openedAt: at(0), createdAt: at(0) }));
    await repo.createBet(exampleA({ status: "PENDING", isCanary: true, createdAt: at(1) }));
    await repo.createBet(exampleA({ wallet: W2, symbol: "ETH", status: "OPEN", openedAt: at(2), createdAt: at(2) }));
    await repo.createBet(exampleA({ wallet: DEMO_WALLETS[0], status: "OPEN", isDemo: true, createdAt: at(3) }));
    expect((await repo.listBets()).map((b) => b.createdAt.toISOString())).toEqual([at(2), at(1), at(0)].map((d) => d.toISOString()));
    expect(await repo.listBets({ includeCanary: false })).toHaveLength(2);
    expect(await repo.listBets({ onChainOnly: true })).toHaveLength(2);
    expect(await repo.listBets({ wallet: W1, symbol: "SOL", statuses: ["OPEN"] })).toHaveLength(1);
    expect(await repo.listBets({ includeDemo: true, limit: 1 })).toHaveLength(1);
    expect((await repo.walletsWithStatuses(["OPEN"])).sort()).toEqual([W1, W2].sort());
    expect(await repo.walletsWithStatuses([])).toEqual([]);
  });

  it("quote records: upsert by id, read regardless of TTL, kept by purge while a bet points at them", async () => {
    await repo.upsertQuote({ ...quoteRow({ expiresAt: at(15) }), id: "q_bet" });
    await repo.upsertQuote({ ...quoteRow({ expiresAt: at(15) }), id: "q_bet", rWin: 22 });
    expect((await repo.getQuoteRecord("q_bet"))?.rWin).toBe(22);
    await repo.createBet(exampleA({ quoteId: "q_bet" }));
    await repo.createQuote(quoteRow({ expiresAt: at(15), id: "q_orphan" }));
    expect(await repo.purgeExpiredQuotes(at(3600))).toBe(1);
    expect(await repo.getQuoteRecord("q_bet")).not.toBeNull();
    expect(await repo.getQuote("q_bet", at(3600))).toBeNull();
  });

  it("bulk analytics events and attestation message", async () => {
    expect(await repo.recordEvents([])).toBe(0);
    expect(await repo.recordEvents([{ name: "visit" }, { name: "quote", wallet: W1, props: { symbol: "SOL" } }])).toBe(2);
    expect(await repo.countEvents()).toEqual({ visit: 1, quote: 1 });
    const u = await repo.recordAttestation({ wallet: W1, version: "v1", sig: "s", message: "I am 18+", ipCountry: null });
    expect(u.attestMessage).toBe("I am 18+");
  });
});
