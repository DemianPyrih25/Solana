/**
 * End-to-end DRY RUN (no signing of anything real, no network):
 *
 *   quote → attest → POST /api/bets → inspect the unsigned tx → submit → reconcile → settled
 *
 * Differences from lifecycle.test.ts: the order builder returns the RECORDED live Phoenix response
 * (packages/phoenix/test/fixtures/live-enhanced-response.json, re-keyed from the public trader to a
 * throwaway in-memory wallet), the RPC returns the RECORDED live simulation (825,250 CU), bets live
 * in the real DbBetStore on in-memory PGlite, and settlement runs the reconcile cron against the
 * closed-position fixtures in ../__fixtures__/settlements-BTC.json (WON, LOST_STOP, CASHED_OUT).
 * The throwaway wallet only ever "signs" in memory; nothing is sent anywhere.
 */
import { createRepository, openDatabase, type Database } from "@before/db";
import { checkTransactionPrograms } from "@before/core";
import type { PlaceIsolatedMarketOrderRequest } from "@before/phoenix";
import { getCompiledTransactionMessageDecoder, getTransactionDecoder, type KeyPairSigner } from "@solana/kit";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as attestGET, POST as attestPOST } from "@/app/api/attest/route";
import { POST as closePOST } from "@/app/api/bets/[id]/close/route";
import { POST as submitPOST } from "@/app/api/bets/[id]/submit/route";
import { POST as betsPOST } from "@/app/api/bets/route";
import { GET as cronGET } from "@/app/api/cron/reconcile/route";
import { GET as meBetsGET } from "@/app/api/me/bets/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import type { AttestChallengeResponse, BetBuildResponse, BetCloseResponse, BetSubmitResponse, MyBetsServerResponse, QuoteResponse } from "@/lib/api-types";
import liveEnhanced from "../../../../../packages/phoenix/test/fixtures/live-enhanced-response.json";
import liveResults from "../../../../../packages/phoenix/test/fixtures/live-bet-results.json";
import liveQuote from "../../../../../packages/phoenix/test/fixtures/live-quote.json";
import settlements from "../__fixtures__/settlements-BTC.json";
import { BUILDER, FakeDeposits, FakeRpc, FakeTrading, newWallet, position, sigOf, signMessage, signWireTx, traderState } from "../__fixtures__/chain";
import { createFixtureReader, FIXTURE_NOW_MS, type FixtureOptions } from "../__fixtures__/reader";
import { decodeWireTransaction, MEMO_PROGRAM, TX_SIZE_LIMIT, type ApiInstruction } from "../chain/tx";
import { resetDeps, setDepsForTesting } from "../deps";
import { readServerEnv } from "../env";
import { RateLimiter } from "../rate-limit";
import { DbBetStore } from "./db-store";

/** The public trader the live builder call was made for (fee payer of a public fill). */
const LIVE_TRADER = "BdHBxJjFrR8Ra6wQfp3P5VyinXm7u2EcJ1CRwtN38BBA";
const PHOENIX = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";
const recordedSim = liveResults["state-funding"];

/** Live builder output, but for our throwaway wallet instead of the public trader. */
class RecordedTrading extends FakeTrading {
  override async placeIsolatedMarketOrderEnhanced(body: PlaceIsolatedMarketOrderRequest) {
    if (this.builderError) throw this.builderError;
    this.openBodies.push(structuredClone(body));
    const instructions: ApiInstruction[] = liveEnhanced.instructions.map((ix) => ({
      programId: ix.programId,
      keys: ix.keys.map((k) => ({ ...k, pubkey: k.pubkey === LIVE_TRADER ? body.authority : k.pubkey })),
      data: ix.data,
    }));
    return { instructions, estimatedLiquidationPriceUsd: liveEnhanced.estimatedLiquidationPriceUsd };
  }
}

const BASE = "http://localhost/api";
const DE = { "x-vercel-ip-country": "DE" };
const post = (path: string, body: unknown) =>
  new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...DE }, body: JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = {}) => new Request(`${BASE}${path}`, { headers });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
async function read<T>(res: Response, status: number): Promise<T> {
  const body = (await res.json()) as T;
  expect(res.status, JSON.stringify(body)).toBe(status);
  return body;
}

let handle: Database;
let now: number;
let rpc: FakeRpc;
let trading: RecordedTrading;
let store: DbBetStore;
let wallet: KeyPairSigner;
const fx: FixtureOptions & { marks: Record<string, number> } = { marks: {} };

beforeAll(async () => {
  handle = await openDatabase({ kind: "pglite", dataDir: null });
}, 30_000);
afterAll(() => handle.close());

beforeEach(async () => {
  now = FIXTURE_NOW_MS;
  fx.marks = { BTC: liveQuote.mark };
  rpc = new FakeRpc();
  rpc.simulation = { ok: recordedSim.simOk, err: recordedSim.simErr, logs: recordedSim.logs, unitsConsumed: recordedSim.cu };
  trading = new RecordedTrading();
  wallet = await newWallet();
  // The recorded build was for a trader with free cross collateral (no deposit leg).
  trading.state = traderState(wallet.address, { cross: 56 });
  store = new DbBetStore(async () => createRepository(handle.db), "pglite", () => now);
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
});
afterEach(() => resetDeps());

async function attest() {
  const c = await read<AttestChallengeResponse>(await attestGET(get(`/attest?wallet=${wallet.address}`)), 200);
  await read(await attestPOST(post("/attest", { wallet: wallet.address, message: c.message, signature: await signMessage(wallet, c.message) })), 200);
}

async function quoteAndBuild(): Promise<{ q: QuoteResponse; b: BetBuildResponse }> {
  const q = await read<QuoteResponse>(
    await quotePOST(post("/quote", { symbol: "BTC", direction: "up_first", upper: liveQuote.upper, lower: liveQuote.lower, stake: 10, wallet: wallet.address })),
    200,
  );
  await attest();
  const b = await read<BetBuildResponse>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: wallet.address })), 200);
  return { q, b };
}

/** Signs in memory, "lands" it on the fake RPC and lets Phoenix show the open position. */
async function openBet(): Promise<BetBuildResponse> {
  const { b } = await quoteAndBuild();
  const signed = await signWireTx(wallet, b.tx);
  rpc.confirm(sigOf(signed));
  trading.allPositions = [openPosition()];
  trading.state = traderState(wallet.address, {
    cross: 46,
    isolated: [{ sub: 1, symbol: "BTC", lots: 27, collateral: 9.89, entryTicks: 46623, tp: 48954, sl: 44292 }],
  });
  const res = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${b.betId}/submit`, { signedTx: signed }), params(b.betId)), 200);
  expect(res).toMatchObject({ status: "OPEN", outcome: "confirmed" });
  return b;
}

const openPosition = () =>
  position({
    userPubkey: wallet.address,
    positionId: "dry-btc-1",
    marketSymbol: "BTC",
    subaccountIndex: settlements.entry.subaccountIndex,
    entrySize: settlements.entry.entrySize,
    peakSize: settlements.entry.entrySize,
    avgEntryPrice: settlements.entry.avgEntryPrice,
    openedAt: new Date(now).toISOString(),
  });

type CaseName = keyof typeof settlements.cases;
const closedPosition = (name: CaseName) => {
  const c = settlements.cases[name];
  return position({
    ...openPosition(),
    status: "closed",
    closeReason: c.closeReason as "takeProfit" | "stopLoss" | "closed",
    closedAt: new Date(now).toISOString(),
    closeKey: { slot: 500, slotIndex: 1, eventIndex: 0 },
    exitSize: settlements.entry.entrySize,
    avgExitPrice: c.avgExitPrice,
    realizedPnl: c.realizedPnl,
    fees: c.fees,
    fundingPayment: c.fundingPayment,
    netPnl: c.netPnl,
  });
};

async function cron() {
  return read<{ ok: boolean; changes: { betId: string; to: string }[]; errors: string[] }>(
    await cronGET(get("/cron/reconcile", { authorization: "Bearer s3cret" })),
    200,
  );
}

describe("dry run: quote → POST /api/bets with the recorded live builder output", () => {
  it("returns an unsigned, allow-listed, single-signer v0 tx with the memo, within size, CU limit measured from the recorded simulation", async () => {
    const { q, b } = await quoteAndBuild();

    // Quote and ticket copy: both amounts, chance from price distance.
    expect(q.mark).toBe(liveQuote.mark);
    expect(b.describe.summary).toMatch(/^If \$48,954(\.00)? first: get back \$\d+\.\d\d · If \$44,292(\.00)? first: get back \$\d+\.\d\d$/);
    expect(b.describe.chanceLabel).toMatch(/% chance \(from price distance\)$/);
    expect(b.describe.deposit).toEqual({ needed: false, usd: 0 });

    // Decode.
    const d = decodeWireTransaction(b.tx);
    expect(d.feePayer).toBe(wallet.address);
    expect(d.signatures).toHaveLength(1);
    expect(d.signatures[0]!.signer).toBe(wallet.address);
    expect(d.signatures[0]!.signature === null || d.signatures[0]!.signature.every((x) => x === 0)).toBe(true);
    expect(d.memos).toEqual([`before:v1:${b.betId}`]);

    // Program allow-list (PLAN §7.8): only ComputeBudget, Phoenix and Memo here.
    const allow = checkTransactionPrograms(b.tx);
    expect(allow.ok, JSON.stringify(allow.unknown)).toBe(true);
    expect([...d.programs].sort()).toEqual([COMPUTE_BUDGET, MEMO_PROGRAM, PHOENIX].sort());

    // Every recorded Phoenix instruction is present, in order, with identical data.
    const raw = Uint8Array.from(Buffer.from(b.tx, "base64"));
    const msg = getCompiledTransactionMessageDecoder().decode(getTransactionDecoder().decode(raw).messageBytes);
    if (!("instructions" in msg)) throw new Error("legacy message");
    const keys = msg.staticAccounts.map(String);
    const phoenixIxs = msg.instructions.filter((ix) => keys[ix.programAddressIndex] === PHOENIX);
    expect(phoenixIxs.map((ix) => Array.from(ix.data ?? []))).toEqual(liveEnhanced.instructions.map((ix) => ix.data));
    expect(msg.instructions).toHaveLength(2 + liveEnhanced.instructions.length + 1); // CU limit + price, 8 Phoenix, memo
    expect(keys).not.toContain(LIVE_TRADER);

    // Size: within the 1,232-byte packet without an ALT (recorded composer: 906 bytes).
    expect(b.describe.tx.bytes).toBe(raw.length);
    expect(raw.length).toBeLessThanOrEqual(TX_SIZE_LIMIT);
    expect(Math.abs(raw.length - recordedSim.bytes)).toBeLessThanOrEqual(64);
    if (process.env["DRYRUN_REPORT"]) console.info(`[dry-run] tx ${raw.length} bytes · ${msg.instructions.length} ixs · programs ${allow.programs.join(",")} · CU limit ${b.describe.network.computeUnitLimit} · fee ${b.describe.network.feeLamports} lamports · ${b.describe.summary}`);

    // Simulation: recorded result (825,250 CU) → limit = ×1.15 + 20k = 969,038, as the live composer chose.
    expect(rpc.simulated).toHaveLength(1);
    expect(b.describe.tx.simulatedUnits).toBe(recordedSim.cu);
    expect(b.describe.network.computeUnitLimit).toBe(recordedSim.cuLimit);

    // The order body sent to the builder: §4.6 bracket for this wallet and builder.
    expect(trading.openBodies[0]).toMatchObject({ authority: wallet.address, symbol: "BTC", side: "buy", sizePercent: 100, flightBuilderAuthority: BUILDER });

    // Stored as PENDING in the database-backed store.
    expect(await store.getBet(b.betId)).toMatchObject({ status: "PENDING", wallet: wallet.address, symbol: "BTC", openSig: null });
  });
});

describe("dry run: reconcile against closed-position fixtures (net within 1¢)", () => {
  const expectSettled = async (betId: string, name: CaseName, status: string) => {
    const c = settlements.cases[name];
    // Fixture is internally consistent: net = realized − fees + funding, and returned = stake + net.
    expect(Number(c.realizedPnl) - Number(c.fees) + Number(c.fundingPayment)).toBeCloseTo(Number(c.netPnl), 5);
    expect(settlements.stake + Number(c.netPnl)).toBeCloseTo(c.expectedReturned, 5);
    const bet = (await store.getBet(betId))!;
    expect(bet.status).toBe(status);
    expect(Math.abs(bet.netPnl! - Number(c.netPnl))).toBeLessThan(0.01);
    expect(Math.abs(Number(bet.returnedNative) / 1e6 - c.expectedReturned)).toBeLessThan(0.01);
    expect(bet.settledAt).not.toBeNull();
    expect((await store.listEvents(betId)).filter((e) => e.type === "settled")).toHaveLength(1);
    now += 5_000;
    const me = await read<MyBetsServerResponse>(await meBetsGET(get(`/me/bets?wallet=${wallet.address}`)), 200);
    const view = me.bets.find((x) => x.id === betId)!;
    expect(view).toMatchObject({ status, settled: true });
    expect(Math.abs(view.returned! - c.expectedReturned)).toBeLessThan(0.01);
    return view;
  };

  it("WON (takeProfit): the reconcile job settles once; returned matches the recorded quote's 'if right' amount", async () => {
    const b = await openBet();
    trading.allPositions = [closedPosition("WON")];
    now += 60_000;
    expect((await cron()).changes).toContainEqual(expect.objectContaining({ betId: b.betId, to: "WON" }));
    expect((await cron()).changes.filter((c) => c.betId === b.betId)).toEqual([]); // idempotent
    const view = await expectSettled(b.betId, "WON", "WON");
    expect(view.statusLine).toBe("Won · your $16.00 is in your Before balance · Withdraw");
    expect(Math.abs(settlements.cases.WON.expectedReturned - liveQuote.rWin.getBackIfTarget)).toBeLessThan(0.01);
  });

  it("LOST_STOP (stopLoss): returned matches the recorded quote's 'if wrong' amount", async () => {
    const b = await openBet();
    trading.allPositions = [closedPosition("LOST_STOP")];
    now += 60_000;
    expect((await cron()).changes).toContainEqual(expect.objectContaining({ betId: b.betId, to: "LOST_STOP" }));
    await cron();
    const view = await expectSettled(b.betId, "LOST_STOP", "LOST_STOP");
    expect(view.statusLine).toBe("Stopped at $44,292 · $3.39 returned to your Before balance");
    expect(Math.abs(settlements.cases.LOST_STOP.expectedReturned - liveQuote.rWin.getBackIfStop)).toBeLessThan(0.01);
  });

  it("CASHED_OUT: close tx built and signed in memory, sent by the wallet, then the reconcile job settles it", async () => {
    const b = await openBet();
    now += 5_000;
    const c = await read<BetCloseResponse>(await closePOST(post(`/bets/${b.betId}/close`, { wallet: wallet.address }), params(b.betId)), 200);
    const d = decodeWireTransaction(c.tx);
    expect(d.memos).toEqual([`before:v1:${b.betId}:close`]);
    expect(d.signatures.map((s) => s.signer)).toEqual([wallet.address]);
    expect(checkTransactionPrograms(c.tx).ok).toBe(true);
    expect(trading.closeBodies[0]).toMatchObject({ symbol: "BTC", side: "sell", isReduceOnly: true, numBaseLots: 27 });

    // Wallet-sent path (Phantom): only the signature is posted; not visible on chain yet.
    const signed = await signWireTx(wallet, c.tx);
    const sig = sigOf(signed);
    const pending = await read<BetSubmitResponse>(await submitPOST(post(`/bets/${b.betId}/submit`, { signature: sig, kind: "close" }), params(b.betId)), 200);
    expect(pending.outcome).toBe("pending");
    expect(rpc.sent).toHaveLength(1); // only the open tx was relayed by us

    // It lands (the wallet's own tx with our close memo); Phoenix shows the position closed by our
    // signature → the cron finds it by memo and settles it.
    rpc.land(sig, wallet.address, `before:v1:${b.betId}:close`);
    trading.allPositions = [closedPosition("CASHED_OUT")];
    now += 30_000;
    expect((await cron()).changes).toContainEqual(expect.objectContaining({ betId: b.betId, to: "CASHED_OUT" }));
    await cron();
    const view = await expectSettled(b.betId, "CASHED_OUT", "CASHED_OUT");
    expect(view.statusLine).toBe("Cashed out $8.07");
    expect((await store.getBet(b.betId))!.closeSig).toBe(sig);
  });
});
