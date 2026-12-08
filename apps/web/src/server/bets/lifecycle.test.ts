/**
 * Bet lifecycle through the real route handlers with a mocked Phoenix (fixtures + FakeTrading),
 * a mocked Solana RPC (FakeRpc) and throwaway in-memory wallets. Nothing touches the network.
 */
import type { KeyPairSigner } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as attestGET, POST as attestPOST } from "@/app/api/attest/route";
import { POST as closePOST } from "@/app/api/bets/[id]/close/route";
import { POST as submitPOST } from "@/app/api/bets/[id]/submit/route";
import { POST as betsPOST } from "@/app/api/bets/route";
import { GET as cronGET } from "@/app/api/cron/reconcile/route";
import { POST as eventsPOST } from "@/app/api/events/route";
import { GET as feedGET } from "@/app/api/feed/route";
import { GET as balanceGET } from "@/app/api/me/balance/route";
import { GET as meBetsGET } from "@/app/api/me/bets/route";
import { POST as onboardPOST } from "@/app/api/onboard/route";
import { GET as proofGET } from "@/app/api/proof/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import { GET as statsGET } from "@/app/api/stats/route";
import type {
  ApiErrorBody,
  AttestChallengeResponse,
  BalanceResponse,
  BetBuildResponse,
  BetCloseResponse,
  BetSubmitResponse,
  FeedResponse,
  MyBetsServerResponse,
  OnboardResponse,
  ProofResponse,
  QuoteResponse,
  StatsResponse,
} from "@/lib/api-types";
import { checkTransactionPrograms } from "@before/core";
import {
  BUILDER,
  FakeDeposits,
  FakeRpc,
  FakeTrading,
  newWallet,
  ONBOARDER_KEY,
  position,
  sigOf,
  signMessage,
  signWireTx,
  traderState,
} from "../__fixtures__/chain";
import { createFixtureReader, FIXTURE_NOW_MS, type FixtureOptions } from "../__fixtures__/reader";
import { decodeWireTransaction } from "../chain/tx";
import { resetDeps, setDepsForTesting } from "../deps";
import { readServerEnv } from "../env";
import { RateLimiter } from "../rate-limit";
import { InMemoryBetStore } from "./store";

const BASE = "http://localhost/api";
const DE = { "x-vercel-ip-country": "DE" };

let now = FIXTURE_NOW_MS;
let rpc: FakeRpc;
let trading: FakeTrading;
let deposits: FakeDeposits;
let store: InMemoryBetStore;
let fx: FixtureOptions & { marks: Record<string, number>; exchange: Record<string, unknown> };
let wallet: KeyPairSigner;

function setup(env: Record<string, string> = {}) {
  rpc = new FakeRpc();
  trading = new FakeTrading();
  deposits = new FakeDeposits();
  store = new InMemoryBetStore(() => now);
  fx = { marks: {}, exchange: {} };
  setDepsForTesting({
    phoenix: createFixtureReader(fx),
    now: () => now,
    env: readServerEnv({ NODE_ENV: "test", NEXT_PUBLIC_REAL_BETS: "1", CRON_SECRET: "s3cret", FLIGHT_BUILDER_AUTHORITY: BUILDER, ...env }),
    store,
    rpc,
    trading,
    deposits,
    sleep: async () => {},
    actionLimiter: new RateLimiter(10_000, 60_000, () => now),
  });
}

beforeEach(async () => {
  now = FIXTURE_NOW_MS;
  setup();
  wallet = await newWallet();
});
afterEach(() => resetDeps());

const post = (path: string, body: unknown, headers: Record<string, string> = DE) =>
  new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = {}) => new Request(`${BASE}${path}`, { headers });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function read<T>(res: Response, status: number): Promise<T> {
  const body = (await res.json()) as T;
  expect(res.status, JSON.stringify(body)).toBe(status);
  return body;
}

async function attest(w: KeyPairSigner = wallet) {
  const c = await read<AttestChallengeResponse>(await attestGET(get(`/attest?wallet=${w.address}`)), 200);
  const signature = await signMessage(w, c.message);
  return read(await attestPOST(post("/attest", { wallet: w.address, message: c.message, signature })), 200);
}

async function quote(o: Record<string, unknown> = {}, w: KeyPairSigner = wallet): Promise<QuoteResponse> {
  const q = await read<QuoteResponse>(
    await quotePOST(post("/quote", { symbol: "SOL", direction: "up_first", upper: 64.11, lower: 58.01, stake: 10, wallet: w.address, ...o })),
    200,
  );
  expect(q.quoteId).not.toBeNull();
  return q;
}

async function build(q: QuoteResponse, w: KeyPairSigner = wallet): Promise<BetBuildResponse> {
  return read<BetBuildResponse>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: w.address })), 200);
}

async function placed(): Promise<BetBuildResponse> {
  await attest();
  return build(await quote());
}

/** Signs and submits the open tx with the position appearing on Phoenix. */
async function placeAndConfirm(): Promise<{ built: BetBuildResponse; res: BetSubmitResponse }> {
  const built = await placed();
  const signed = await signWireTx(wallet, built.tx);
  rpc.confirm(sigOf(signed));
  trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
  trading.state = traderState(wallet.address, { isolated: [{ sub: 1, symbol: "SOL", lots: 152, collateral: 9.92, entryTicks: 6107, tp: 6411, sl: 5801 }] });
  const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed }), params(built.betId)), 200);
  return { built, res };
}

async function cron() {
  return read<{ ok: boolean; changes: { to: string }[]; errors: string[] }>(await cronGET(get("/cron/reconcile", { authorization: "Bearer s3cret" })), 200);
}

async function myBets(w: KeyPairSigner = wallet) {
  now += 5_000; // past the reconcile-on-read throttle
  return read<MyBetsServerResponse>(await meBetsGET(get(`/me/bets?wallet=${w.address}`)), 200);
}

// ---------------------------------------------------------------------------

describe("POST /api/attest", () => {
  it("verifies the ed25519 signature over the exact message and stores it", async () => {
    const c = await read<AttestChallengeResponse>(await attestGET(get(`/attest?wallet=${wallet.address}`)), 200);
    expect(c.attested).toBe(false);
    expect(c.message).toContain("I am 18 or older.");
    expect(c.message).toContain(wallet.address);
    await attest();
    const a = await store.getAttestation(wallet.address);
    expect(a).toMatchObject({ wallet: wallet.address, ipCountry: "DE", attestVersion: "before-attest-v1" });
    expect((await read<AttestChallengeResponse>(await attestGET(get(`/attest?wallet=${wallet.address}`)), 200)).attested).toBe(true);
  });

  it("rejects a signature from another wallet, a tampered message and a stale one", async () => {
    const other = await newWallet();
    const c = await read<AttestChallengeResponse>(await attestGET(get(`/attest?wallet=${wallet.address}`)), 200);
    const bad = await signMessage(other, c.message);
    expect((await read<ApiErrorBody>(await attestPOST(post("/attest", { wallet: wallet.address, message: c.message, signature: bad })), 401)).error.code).toBe("BAD_SIGNATURE");
    const tampered = c.message.replace("18 or older", "16 or older");
    const sig = await signMessage(wallet, tampered);
    await read(await attestPOST(post("/attest", { wallet: wallet.address, message: tampered, signature: sig })), 400);
    now += 20 * 60_000;
    const good = await signMessage(wallet, c.message);
    await read(await attestPOST(post("/attest", { wallet: wallet.address, message: c.message, signature: good })), 400);
  });
});

describe("POST /api/bets (build)", () => {
  it("requires a current attestation", async () => {
    const q = await quote();
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: wallet.address })), 403);
    expect(e.error.code).toBe("ATTESTATION_REQUIRED");
  });

  it("re-quotes, composes an unsigned user-only tx with deposit + open + memo, simulates and stores PENDING", async () => {
    const q = await quote();
    await attest();
    const b = await build(q);
    // One signer: the user (fee payer). Allow-listed programs only. Memo carries the bet id.
    const d = decodeWireTransaction(b.tx);
    expect(d.feePayer).toBe(wallet.address);
    expect(d.signatures.map((s) => s.signer)).toEqual([wallet.address]);
    expect(d.signatures[0]!.signature?.every((x) => x === 0) ?? true).toBe(true);
    expect(checkTransactionPrograms(b.tx).ok).toBe(true);
    expect(d.memos).toEqual([`before:v1:${b.betId}`]);
    expect(b.txBase64).toBe(b.tx);
    // Simulated once at the 1.4M CU probe limit; the returned tx carries the measured limit
    // (280k consumed → ×1.15 + 20k = 342k) and is otherwise byte-identical.
    expect(rpc.simulated).toHaveLength(1);
    expect(rpc.simulated[0]!.length).toBe(b.tx.length);
    expect(b.describe.network.computeUnitLimit).toBe(342_000);
    expect(b.describe.tx.simulatedUnits).toBe(280_000);
    // Deposit of the shortfall (cross balance 0 → $10).
    expect(deposits.calls).toEqual([{ authority: wallet.address, amount: 10_000_000n }]);
    // The §4.6 bracket body.
    const body = trading.openBodies[0]!;
    expect(body).toMatchObject({ authority: wallet.address, symbol: "SOL", side: "buy", transferAmount: 10_000_000, sizePercent: 100, flightBuilderAuthority: BUILDER });
    expect(body.minBaseLotsToFill).toBe(body.numBaseLots);
    expect(body).not.toHaveProperty("targetLeverage");
    expect(body).not.toHaveProperty("tpSl");
    expect(body.greaterTrigger).toMatchObject({ side: "sell", orderKind: "ioc", triggerPriceInTicks: 6411 });
    expect(body.lessTrigger).toMatchObject({ side: "sell", orderKind: "ioc", triggerPriceInTicks: 5801 });
    // Describe: both amounts, chance label, separate fee lines.
    expect(b.describe.question).toBe("Will SOL hit $64.11 before $58.01?");
    expect(b.describe.chanceLabel).toMatch(/% chance \(from price distance\)$/);
    expect(b.describe.summary).toMatch(/^If \$64\.11 first: get back \$\d+\.\d\d · If \$58\.01 first: get back \$\d+\.\d\d$/);
    expect(b.describe.lines.some((l) => l.startsWith("If $64.11 first: get back ~$"))).toBe(true);
    expect(b.describe.lines.some((l) => l.startsWith("If $58.01 first: get back $"))).toBe(true);
    expect(b.describe.lines.some((l) => l.startsWith("Fees + est. funding"))).toBe(true);
    expect(b.describe.lines.some((l) => l.startsWith("Network fee"))).toBe(true);
    expect(b.describe.getBackIfTarget).toBeCloseTo(q.outcomes.getBackIfTarget, 6);
    expect(b.describe.getBackIfStop).toBeCloseTo(q.outcomes.getBackIfStop, 6);
    expect(b.describe.deposit).toEqual({ needed: true, usd: 10 });
    expect(b.describe.network.priorityMicroLamportsPerCu).toBe(12_345);
    const bet = await store.getBet(b.betId);
    expect(bet).toMatchObject({ status: "PENDING", wallet: wallet.address, symbol: "SOL", direction: "up_first", upperTicks: 6411, lowerTicks: 5801, stakeNative: 10_000_000n, openSig: null });
  });

  it("no deposit when the Before balance covers the stake", async () => {
    trading.state = traderState(wallet.address, { cross: 25 });
    const b = await placed();
    expect(deposits.calls).toEqual([]);
    expect(b.describe.deposit).toEqual({ needed: false, usd: 0 });
  });

  it("path C asks for a funding tx instead of depositing", async () => {
    setup({ BET_PATH: "C" });
    trading.state = traderState(wallet.address, { cross: 4 });
    await attest();
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 409);
    expect(e.error.code).toBe("NEEDS_FUNDING");
  });

  it("a quote is single-use and expires", async () => {
    await attest();
    const q = await quote();
    await build(q);
    expect((await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: wallet.address })), 410)).error.code).toBe("QUOTE_EXPIRED");
  });

  it("D6: blocks when Phoenix already shows a position on the asset, or our DB has a live bet", async () => {
    await attest();
    trading.allPositions = [position({ userPubkey: wallet.address, subaccountIndex: 0 })];
    expect((await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 409)).error.code).toBe("POSITION_EXISTS");
    trading.allPositions = [];
    trading.state = traderState(wallet.address, { isolated: [{ sub: 3, symbol: "SOL", lots: -5, collateral: 1, entryTicks: 6000 }] });
    expect((await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 409)).error.code).toBe("POSITION_EXISTS");
    trading.state = null;
    await build(await quote());
    expect((await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 409)).error.code).toBe("BET_EXISTS");
    // Another asset is fine.
    await build(await quote({ symbol: "ETH", upper: 1500, lower: 1380 }));
  });

  it("needs a Phoenix account first", async () => {
    await attest();
    trading.view = { state: "uninitialized", registered: false };
    expect((await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 409)).error.code).toBe("NEEDS_ONBOARDING");
  });

  it("price drift beyond ε → 409 QUOTE_CHANGED with a fresh quote the user can confirm", async () => {
    await attest();
    const q = await quote();
    fx.marks["SOL"] = 61.06 * 1.004;
    now += 3_000;
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: wallet.address })), 409);
    expect(e.error.code).toBe("QUOTE_CHANGED");
    expect(e.error.message).toMatch(/^Chance changed to \d+\.\d%/);
    const fresh = (e.error.details as { quote: QuoteResponse }).quote;
    expect(fresh.quoteId).toBeTruthy();
    expect(fresh.mark).toBeCloseTo(61.06 * 1.004, 6);
    const b = await build(fresh);
    expect(b.quote.mark).toBeCloseTo(61.06 * 1.004, 6);
  });

  it("§4.4 check 2: Phoenix's liquidation estimate outside the bound shrinks N by 3 % and rebuilds", async () => {
    await attest();
    trading.liqEstimates = [57.9, 50];
    const b = await build(await quote());
    expect(trading.openBodies).toHaveLength(2);
    const [a, c] = trading.openBodies;
    expect(c!.numBaseLots).toBe(Math.floor(a!.numBaseLots! * 0.97));
    expect(c!.minBaseLotsToFill).toBe(c!.numBaseLots);
    // Smaller size → smaller amounts both ways, still recomputed by core.
    expect(b.describe.getBackIfTarget).toBeLessThan(b.quote.outcomes.getBackIfTarget);
    expect(b.describe.getBackIfStop).toBeGreaterThan(b.quote.outcomes.getBackIfStop);
    expect((await store.getBet(b.betId))!.lots).toBe(c!.numBaseLots);
  });

  it("refuses after 3 shrinks: 'Can't place this bet safely right now.'", async () => {
    await attest();
    trading.liqEstimates = [57.9, 57.9, 57.9, 57.9, 57.9];
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 422);
    expect(e.error).toMatchObject({ code: "UNSAFE_BET", message: "Can't place this bet safely right now." });
    expect(trading.openBodies).toHaveLength(4);
    expect(await store.listBets()).toEqual([]);
    expect(store.incidents.map((i) => i.kind)).toEqual(["liq_check_refused"]);
  });

  it("simulation failures are mapped and nothing is stored", async () => {
    await attest();
    rpc.simulation = { ok: false, err: { InstructionError: [3, { Custom: 1 }] }, logs: ["Program log: Error: insufficient funds"], unitsConsumed: 1 };
    expect((await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 422)).error.code).toBe("NEEDS_FUNDING");
    rpc.simulation = { ok: false, err: { InstructionError: [3, { Custom: 6006 }] }, logs: ["Program log: slippage"], unitsConsumed: 1 };
    expect((await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 422)).error.code).toBe("SIMULATION_FAILED");
    expect(await store.listBets()).toEqual([]);
  });

  it("refuses transactions with a program outside the allow-list or an extra signer (PLAN §7.8)", async () => {
    await attest();
    trading.extraProgram = "Vote111111111111111111111111111111111111111";
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 502);
    expect(e.error.message).toContain("allow-list");
    trading.extraProgram = null;
    trading.extraSigner = ONBOARDER_KEY;
    expect((await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: (await quote()).quoteId, wallet: wallet.address })), 502)).error.message).toContain("unexpected signer");
    expect(rpc.simulated).toEqual([]);
  });

  it("a re-quote that is no longer bettable (price already past the target) cannot be built", async () => {
    await attest();
    const q = await quote();
    fx.marks["SOL"] = 64.5;
    now += 3_000;
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: wallet.address })), 422);
    expect(e.error.code).toBe("LEVELS_CROSSED");
    expect(await store.listBets()).toEqual([]);
  });
});

describe("POST /api/bets/:id/submit", () => {
  it("signedTx: verifies, relays, confirms and reads the position (entry, q, subaccount) → OPEN", async () => {
    const { built, res } = await placeAndConfirm();
    expect(res).toMatchObject({ betId: built.betId, kind: "open", status: "OPEN", outcome: "confirmed" });
    expect(res.solscanUrl).toBe(`https://solscan.io/tx/${res.signature}`);
    expect(rpc.sent[0]).toMatchObject({ skipPreflight: false });
    const bet = (await store.getBet(built.betId))!;
    expect(bet).toMatchObject({ status: "OPEN", submitMode: "server", subaccountIndex: 1, entryPrice: 61.07, lots: 152, phoenixPositionId: "pos-1" });
    expect(bet.openedAt).not.toBeNull();
    expect(store.analytics.map((e) => e.name)).toEqual(expect.arrayContaining(["attest_signed", "bet_build", "bet_signed", "bet_confirmed"]));
  });

  it("rejects a tx signed by another wallet, an unsigned tx and a tx for another bet", async () => {
    const built = await placed();
    const other = await newWallet();
    const forged = await signWireTx(other, built.tx);
    expect((await read<ApiErrorBody>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: forged }), params(built.betId)), 400)).error.code).toBe("BAD_SIGNATURE");
    expect((await read<ApiErrorBody>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: built.tx }), params(built.betId)), 400)).error.code).toBe("BAD_SIGNATURE");
    // A real, signed tx of a different bet (other asset) is not accepted for this one.
    const second = await build(await quote({ symbol: "ETH", upper: 1500, lower: 1380 }));
    const signed2 = await signWireTx(wallet, second.tx);
    expect((await read<ApiErrorBody>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed2 }), params(built.betId)), 400)).error.code).toBe("TX_MISMATCH");
    expect(rpc.sent).toEqual([]);
  });

  it("preflight refusal → FAILED_OPEN ('Nothing was charged')", async () => {
    const built = await placed();
    rpc.sendError = FakeRpc.preflightError();
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: await signWireTx(wallet, built.tx) }), params(built.betId)), 200);
    expect(res).toMatchObject({ status: "FAILED_OPEN", outcome: "failed" });
    expect(res.message).toContain("Nothing was charged");
  });

  it("on-chain failure → FAILED_OPEN; expired blockhash → FAILED_OPEN 'Network busy'", async () => {
    let built = await placed();
    let signed = await signWireTx(wallet, built.tx);
    rpc.failTx(sigOf(signed));
    expect(await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed }), params(built.betId)), 200)).toMatchObject({ status: "FAILED_OPEN", outcome: "failed" });

    built = await build(await quote());
    signed = await signWireTx(wallet, built.tx);
    rpc.blockHeight = rpc.lastValid + 1;
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed }), params(built.betId)), 200);
    expect(res).toMatchObject({ status: "FAILED_OPEN", outcome: "expired" });
    expect(res.message).toContain("Network busy");
  });

  it("transport error on send → PENDING_UNKNOWN, keeps rebroadcasting, then confirms", async () => {
    const built = await placed();
    const signed = await signWireTx(wallet, built.tx);
    rpc.sendError = FakeRpc.transportError();
    rpc.statusAfter.set(sigOf(signed), { polls: 3, status: { slot: 9, err: null, confirmationStatus: "confirmed" } });
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed }), params(built.betId)), 200);
    expect(res).toMatchObject({ status: "OPEN", outcome: "confirmed" });
    expect(rpc.sent.filter((s) => s.skipPreflight)).toHaveLength(2); // rebroadcasts between polls
  });

  it("Phantom signature that is not visible yet → PENDING_UNKNOWN; the cron then opens it", async () => {
    const built = await placed();
    const sig = "4".repeat(88);
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signature: sig }), params(built.betId)), 200);
    expect(res).toMatchObject({ status: "PENDING_UNKNOWN", outcome: "pending", message: "Checking your bet…" });
    expect(rpc.sent).toEqual([]); // the wallet sent it, not us
    expect((await store.getBet(built.betId))!.openSig).toBeNull(); // a bare claim is not recorded
    rpc.land(sig, wallet.address, `before:v1:${built.betId}`); // the wallet's own tx with our memo
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
    now += 30_000;
    const c = await cron();
    expect(c.changes.map((x) => x.to)).toContain("OPEN");
    expect((await store.getBet(built.betId))!).toMatchObject({ status: "OPEN", openSig: sig, submitMode: "wallet" });
    // Re-posting the same signature is idempotent.
    expect(await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signature: sig }), params(built.betId)), 200)).toMatchObject({ outcome: "confirmed" });
  });

  it("PENDING_UNKNOWN that never lands → FAILED_OPEN after the window once the blockhash expired", async () => {
    const built = await placed();
    await read(await submitPOST(post(`/bets/${built.betId}/submit`, { signature: "6".repeat(88) }), params(built.betId)), 200);
    now += 30_000;
    await cron();
    expect((await store.getBet(built.betId))!.status).toBe("PENDING_UNKNOWN");
    rpc.blockHeight = rpc.lastValid + 10;
    now += 70_000;
    await cron();
    expect((await store.getBet(built.betId))!.status).toBe("FAILED_OPEN");
  });
});

describe("memo-based reconciliation (§4.9, §7.3)", () => {
  it("finds a bet the client never reported by its memo and opens it", async () => {
    const built = await placed();
    const sig = "3".repeat(87);
    rpc.signatures = [{ signature: sig, slot: 77, err: null, memo: `[46] before:v1:${built.betId}`, blockTime: null }];
    rpc.confirm(sig);
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
    const me = await myBets();
    expect(me.bets[0]).toMatchObject({ id: built.betId, status: "OPEN", openSig: sig });
    expect((await store.listEvents(built.betId)).map((e) => e.type)).toContain("memo_found");
  });

  it("a built tx that was never signed expires to FAILED_OPEN and is hidden from My Bets", async () => {
    const built = await placed();
    rpc.blockHeight = rpc.lastValid + 1;
    now += 91_000;
    await cron();
    expect((await store.getBet(built.betId))!.status).toBe("FAILED_OPEN");
    expect((await myBets()).bets).toEqual([]);
  });
});

describe("settlement (§4.9) — idempotent, deduped on (bet, close sig)", () => {
  async function openBet() {
    const { built } = await placeAndConfirm();
    return built.betId;
  }
  const closed = (o: Record<string, unknown>) =>
    position({
      userPubkey: wallet.address,
      openedAt: new Date(now).toISOString(),
      status: "closed",
      closedAt: new Date(now + 60_000).toISOString(),
      closeKey: { slot: 99, slotIndex: 1, eventIndex: 2 },
      ...o,
    });

  it.each([
    ["takeProfit", "WON", "5.12", 15.12],
    ["stopLoss", "LOST_STOP", "-5.11", 4.89],
    ["liquidated", "LOST_LIQUIDATED", "-10", 0],
    ["adl", "CLOSED_BY_EXCHANGE", "1.5", 11.5],
    ["marketSettled", "CLOSED_BY_EXCHANGE", "0.5", 10.5],
    ["reversed", "ERROR_REVERSED", "0", 10],
    ["closed", "CLOSED_EXTERNALLY", "2", 12],
  ])("closeReason %s → %s", async (reason, status, netPnl, returned) => {
    const id = await openBet();
    trading.allPositions = [closed({ closeReason: reason, netPnl })];
    now += 60_000;
    await cron();
    await cron(); // second run changes nothing
    const bet = (await store.getBet(id))!;
    expect(bet.status).toBe(status);
    expect(Number(bet.returnedNative) / 1e6).toBeCloseTo(returned, 6);
    expect(bet.settledAt).not.toBeNull();
    expect((await store.listEvents(id)).filter((e) => e.type === "settled")).toHaveLength(1);
    if (reason === "liquidated" || reason === "reversed") expect(store.incidents.map((i) => i.kind)).toContain(reason === "liquidated" ? "liquidated" : "reversed");
    const me = await myBets();
    expect(me.bets[0]).toMatchObject({ status, settled: true, returned });
    if (status === "WON") expect(me.bets[0]!.statusLine).toBe("Won · your $15.12 is in your Before balance · Withdraw");
    if (status === "LOST_STOP") expect(me.bets[0]!.statusLine).toBe("Stopped at $58.01 · $4.89 returned to your Before balance");
    if (status === "LOST_LIQUIDATED") expect(me.bets[0]!.statusLine).toBe("Price gapped past your stop. You lost your $10.00 stake, nothing more.");
    expect(me.bets[0]!.whereIsMyMoney).toContain("Before balance");
  });

  it("watchdog: NEAR_TARGET, LIQ_RISK (+ ops alert once), TRIGGER_STUCK after 60 s beyond a level, MARKET_HALTED", async () => {
    const id = await openBet();
    fx.marks["SOL"] = 63.2;
    now += 5_000;
    await cron();
    expect((await store.getBet(id))!.status).toBe("NEAR_TARGET");

    fx.marks["SOL"] = 61.06;
    trading.state = traderState(wallet.address, { isolated: [{ sub: 1, symbol: "SOL", lots: 152, collateral: 9.92, entryTicks: 6107, liq: 57.6 }] });
    now += 5_000;
    await cron();
    await cron();
    expect((await store.getBet(id))!.status).toBe("LIQ_RISK");
    expect(store.incidents.filter((i) => i.kind === "liq_risk")).toHaveLength(1);

    trading.state = traderState(wallet.address, { isolated: [{ sub: 1, symbol: "SOL", lots: 152, collateral: 9.92, entryTicks: 6107, liq: 55 }] });
    fx.marks["SOL"] = 64.3;
    now += 5_000;
    await cron();
    expect((await store.getBet(id))!.status).toBe("NEAR_TARGET");
    now += 61_000;
    await cron();
    expect((await store.getBet(id))!.status).toBe("TRIGGER_STUCK");
    const me = await myBets();
    expect(me.bets[0]).toMatchObject({ canCollect: true, statusLine: "Target reached, tap to collect." });

    fx.exchange["active"] = false;
    now += 61_000;
    await cron();
    expect((await store.getBet(id))!.status).toBe("MARKET_HALTED");
  });
});

describe("cash out (POST /api/bets/:id/close → submit)", () => {
  it("builds cancel-both-triggers + reduce-only close + close memo, then CASHED_OUT after our close confirms", async () => {
    const { built } = await placeAndConfirm();
    now += 5_000;
    const c = await read<BetCloseResponse>(await closePOST(post(`/bets/${built.betId}/close`, { wallet: wallet.address }), params(built.betId)), 200);
    expect(c.mode).toBe("cashout");
    expect(c.cashOutValue).toBeGreaterThan(0);
    expect(c.holdValue).not.toBeNull();
    expect(c.lines[0]).toMatch(/^Cash out now: get \$\d+\.\d\d$/);
    expect(c.lines[1]).toMatch(/^Expected if you hold: \$\d+\.\d\d$/);
    expect(trading.cancelBodies).toEqual([
      expect.objectContaining({ executionDirection: "greater_than", isIsolated: true, traderSubaccountIndex: 1, conditionalOrderIndex: 0 }),
      expect.objectContaining({ executionDirection: "less_than", isIsolated: true, traderSubaccountIndex: 1, conditionalOrderIndex: 0 }),
    ]);
    expect(trading.closeBodies[0]).toMatchObject({ side: "sell", isReduceOnly: true, transferAmount: 0, numBaseLots: 152, minBaseLotsToFill: 152, flightBuilderAuthority: BUILDER });
    const d = decodeWireTransaction(c.tx);
    expect(d.memos).toEqual([`before:v1:${built.betId}:close`]);
    expect(d.signatures.map((s) => s.signer)).toEqual([wallet.address]);

    // Sign + submit (kind inferred: the bet is live).
    const signed = await signWireTx(wallet, c.tx);
    rpc.confirm(sigOf(signed));
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString(), status: "closed", closeReason: "closed", netPnl: "-0.31", closedAt: new Date(now).toISOString() })];
    const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${built.betId}/submit`, { signedTx: signed }), params(built.betId)), 200);
    expect(res).toMatchObject({ kind: "close", outcome: "confirmed", status: "CASHED_OUT" });
    expect(res.bet).toMatchObject({ returned: 9.69, statusLine: "Cashed out $9.69" });
  });

  it("refuses for another wallet, unknown bets and bets still pending", async () => {
    const built = await placed();
    const other = await newWallet();
    await read(await closePOST(post(`/bets/${built.betId}/close`, { wallet: other.address }), params(built.betId)), 403);
    const unknown = "11111111-1111-4111-8111-111111111111";
    await read(await closePOST(post(`/bets/${unknown}/close`, { wallet: wallet.address }), params(unknown)), 404);
    expect((await read<ApiErrorBody>(await closePOST(post(`/bets/${built.betId}/close`, { wallet: wallet.address }), params(built.betId)), 409)).error.code).toBe("INVALID_STATE");
  });
});

describe("GET /api/me/bets and /api/me/balance", () => {
  it("live card: live chance, tug-of-war progress, cash-out and hold values, both amounts", async () => {
    const { built } = await placeAndConfirm();
    const me = await myBets();
    const b = me.bets[0]!;
    expect(b).toMatchObject({ id: built.betId, status: "OPEN", direction: "up", directionCode: "up_first", target: 64.11, stop: 58.01, canCashOut: true });
    expect(b.summary).toMatch(/^If \$64\.11 first: get back \$\d+\.\d\d · If \$58\.01 first: get back \$\d+\.\d\d$/);
    expect(b.liveChance).toBeCloseTo((61.06 - 58.01) / (64.11 - 58.01), 3);
    expect(b.progress).toBeCloseTo((61.06 - 58.01) / (64.11 - 58.01), 3);
    expect(b.cashOutValue).toBeGreaterThan(9);
    expect(b.cashOutValue).toBeLessThan(10);
    expect(b.holdValue).toBeGreaterThan(9);
    expect(b.openUrl).toMatch(/^https:\/\/solscan\.io\/tx\//);
    expect(me.stale).toBe(false);
  });

  it("Phoenix down: the read still answers, flagged stale", async () => {
    await placeAndConfirm();
    trading.failReads = true;
    const me = await myBets();
    expect(me.stale).toBe(true);
    expect(me.bets).toHaveLength(1);
  });

  it("balance: cross account + idle isolated collateral + withdrawal fee", async () => {
    trading.state = traderState(wallet.address, { cross: 12.5, idle: [{ sub: 2, collateral: 3.58 }] });
    const b = await read<BalanceResponse>(await balanceGET(get(`/me/balance?wallet=${wallet.address}`)), 200);
    expect(b).toMatchObject({ registered: true, balance: 12.5, withdrawable: 12.5, idle: [{ subaccountIndex: 2, amount: 3.58 }], idleTotal: 3.58, withdrawFeeUsd: 0.5 });
  });
});

describe("public: /api/proof, /api/feed, /api/stats, /api/events", () => {
  it("only on-chain bets, canary labelled, Solscan links, feed delayed 10 s and bucketed", async () => {
    setup({ CANARY_WALLETS: "" });
    const { built } = await placeAndConfirm();
    await build(await quote({ symbol: "ETH", upper: 1500, lower: 1380 })); // PENDING: not real yet
    let feed = await read<FeedResponse>(await feedGET(new Request("http://localhost/api/feed")), 200);
    expect(feed.items).toEqual([]); // < 10 s old
    now += 11_000;
    feed = await read<FeedResponse>(await feedGET(new Request("http://localhost/api/feed")), 200);
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]).toMatchObject({ code: built.code, stakeBucket: "$5–10", isCanary: false });
    expect(feed.items[0]!.wallet).toMatch(/^.{4}….{4}$/);
    const proof = await read<ProofResponse>(await proofGET(new Request("http://localhost/api/proof")), 200);
    expect(proof.bets).toHaveLength(1);
    expect(proof.bets[0]!.openUrl).toMatch(/^https:\/\/solscan\.io\/tx\//);
    expect(proof.counts).toMatchObject({ total: 1, open: 1, distinctWallets: 1, canary: 0 });
    const stats = await read<StatsResponse>(await statsGET(new Request("http://localhost/api/stats")), 200);
    expect(stats).toMatchObject({ realBets: 1, distinctWallets: 1, liquidations: 0, open: 1 });
  });

  it("canary bets are flagged and excluded from the real counts", async () => {
    setup({ CANARY_WALLETS: wallet.address });
    await placeAndConfirm();
    const proof = await read<ProofResponse>(await proofGET(new Request("http://localhost/api/proof")), 200);
    expect(proof.bets[0]!.isCanary).toBe(true);
    expect(proof.counts).toMatchObject({ canary: 1, distinctWallets: 0 });
  });

  it("events: allow-listed names, single or batch", async () => {
    expect(await read(await eventsPOST(post("/events", { name: "visit", session: "s1" }, {})), 202)).toEqual({ accepted: 1 });
    expect(await read(await eventsPOST(post("/events", { events: [{ name: "connect" }, { name: "swap_link_clicked", props: { from: "ticket" } }] }, {})), 202)).toEqual({ accepted: 2 });
    await read(await eventsPOST(post("/events", { name: "drop_table" }, {})), 400);
    expect(store.analytics.map((e) => e.name)).toEqual(["visit", "connect", "swap_link_clicked"]);
  });
});

describe("POST /api/onboard", () => {
  it("registered wallets are ready (recorded once as preexisting)", async () => {
    await attest();
    const r = await read<OnboardResponse>(await onboardPOST(post("/onboard", { wallet: wallet.address })), 200);
    expect(r).toMatchObject({ status: "registered", via: "preexisting" });
    expect(await store.getTraderAccount(wallet.address)).toMatchObject({ registeredVia: "preexisting" });
  });

  it("requires attestation; not whitelisted → 403 with the support copy", async () => {
    await read(await onboardPOST(post("/onboard", { wallet: wallet.address })), 403);
    await attest();
    trading.view = { state: "uninitialized", registered: false };
    trading.whitelisted = false;
    const e = await read<ApiErrorBody>(await onboardPOST(post("/onboard", { wallet: wallet.address })), 403);
    expect(e.error).toMatchObject({ code: "NOT_WHITELISTED" });
    expect(e.error.message).toContain("Phoenix isn't accepting new accounts");
  });

  it("API onboarding: returns the register tx (wallet + Phoenix onboarder), then relays the user-signed tx", async () => {
    await attest();
    trading.view = { state: "uninitialized", registered: false };
    const r = await read<OnboardResponse>(await onboardPOST(post("/onboard", { wallet: wallet.address })), 200);
    expect(r).toMatchObject({ status: "needs_signature", via: "api" });
    const d = decodeWireTransaction(r.tx!);
    expect(d.signatures.map((s) => s.signer)).toEqual([wallet.address, ONBOARDER_KEY]);
    expect(d.programs).toEqual(["EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih"]); // no ComputeBudget, no memo
    const signed = await signWireTx(wallet, r.tx!);
    const s = await read<OnboardResponse>(await onboardPOST(post("/onboard", { wallet: wallet.address, signedTx: signed })), 200);
    expect(s).toMatchObject({ status: "submitted", via: "api" });
    expect(trading.registered).toEqual([{ transaction: signed }]);
    expect(await store.getTraderAccount(wallet.address)).toMatchObject({ registeredVia: "api" });
  });

  it("FLIGHT_ONBOARDING without a wired onboarder falls back to API onboarding and records an incident", async () => {
    setup({ FLIGHT_ONBOARDING: "1" });
    await attest();
    trading.view = { state: "uninitialized", registered: false };
    expect(await read<OnboardResponse>(await onboardPOST(post("/onboard", { wallet: wallet.address })), 200)).toMatchObject({ status: "needs_signature", via: "api" });
    expect(store.incidents.map((i) => i.kind)).toEqual(["flight_onboarding_unavailable"]);
  });
});
