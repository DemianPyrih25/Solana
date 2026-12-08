/**
 * Regression tests for the adversarial review of the transaction path (PLAN §7.4 rule, §7.8):
 * forged signature claims, memo spoofing on chain, builder program restriction, geo header trust,
 * credential redaction, read rate limits, quote replay and the client memo binding.
 * Mocked Phoenix + RPC, throwaway in-memory keypairs; nothing touches the network.
 */
import type { KeyPairSigner } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as attestGET, POST as attestPOST } from "@/app/api/attest/route";
import { POST as submitPOST } from "@/app/api/bets/[id]/submit/route";
import { POST as betsPOST } from "@/app/api/bets/route";
import { GET as cronGET } from "@/app/api/cron/reconcile/route";
import { GET as meBetsGET } from "@/app/api/me/bets/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import type { ApiErrorBody, AttestChallengeResponse, BetBuildResponse, BetSubmitResponse, QuoteResponse } from "@/lib/api-types";
import { buildBet as flowBuildBet } from "@/lib/bet-flow/flow";
import { deps as flowDeps, MockApi, mockWallet, unsignedTx } from "@/lib/bet-flow/test-helpers";
import { UnsafeTransactionError } from "@/lib/wallet/inspect";
import { BUILDER, FakeDeposits, FakeRpc, FakeTrading, fakeIx, newWallet, PHOENIX, position, signMessage } from "./__fixtures__/chain";
import { createFixtureReader, FIXTURE_NOW_MS, type FixtureOptions } from "./__fixtures__/reader";
import { findOwnMemo, verifyClaimedSignature } from "./chain/rpc";
import { fromBuilderInstruction, TxBuildError } from "./chain/tx";
import { resetDeps, setDepsForTesting } from "./deps";
import { readServerEnv } from "./env";
import { evaluateGeo } from "./geo";
import { ApiError, errorResponse, redactSecrets } from "./http";
import { RateLimiter } from "./rate-limit";
import { InMemoryBetStore } from "./bets/store";

const BASE = "http://localhost/api";
const DE = { "x-vercel-ip-country": "DE" };
const SYSTEM = "11111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

let now = FIXTURE_NOW_MS;
let rpc: FakeRpc;
let trading: FakeTrading;
let store: InMemoryBetStore;
let wallet: KeyPairSigner;
let attacker: KeyPairSigner;

function setup(env: Record<string, string> = {}, o: { readLimiter?: RateLimiter } = {}) {
  rpc = new FakeRpc();
  trading = new FakeTrading();
  store = new InMemoryBetStore(() => now);
  const fx: FixtureOptions & { marks: Record<string, number>; exchange: Record<string, unknown> } = { marks: {}, exchange: {} };
  setDepsForTesting({
    phoenix: createFixtureReader(fx),
    now: () => now,
    env: readServerEnv({ NODE_ENV: "test", CRON_SECRET: "s3cret", FLIGHT_BUILDER_AUTHORITY: BUILDER, ...env }),
    store,
    rpc,
    trading,
    deposits: new FakeDeposits(),
    sleep: async () => {},
    actionLimiter: new RateLimiter(10_000, 60_000, () => now),
    ...(o.readLimiter ? { readLimiter: o.readLimiter } : {}),
  });
}

beforeEach(async () => {
  now = FIXTURE_NOW_MS;
  setup();
  wallet = await newWallet();
  attacker = await newWallet();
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
  await read(await attestPOST(post("/attest", { wallet: w.address, message: c.message, signature: await signMessage(w, c.message) })), 200);
}

async function quote(w: KeyPairSigner = wallet): Promise<QuoteResponse> {
  return read<QuoteResponse>(
    await quotePOST(post("/quote", { symbol: "SOL", direction: "up_first", upper: 64.11, lower: 58.01, stake: 10, wallet: w.address })),
    200,
  );
}

async function placed(): Promise<BetBuildResponse> {
  await attest();
  const q = await quote();
  return read<BetBuildResponse>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: wallet.address })), 200);
}

const submit = (betId: string, body: unknown) => submitPOST(post(`/bets/${betId}/submit`, body), params(betId));
const cron = () => cronGET(get("/cron/reconcile", { authorization: "Bearer s3cret" }));

describe("claimed signatures ({signature} path) are verified on chain before they count", () => {
  it("a confirmed signature of some unrelated tx → TX_MISMATCH; the bet is untouched", async () => {
    const built = await placed();
    const other = "7".repeat(88);
    rpc.land(other, wallet.address, "gm"); // the wallet's own tx, but not this bet's
    const err = await read<ApiErrorBody>(await submit(built.betId, { signature: other }), 400);
    expect(err.error.code).toBe("TX_MISMATCH");
    expect(await store.getBet(built.betId)).toMatchObject({ status: "PENDING", openSig: null });
  });

  it("a FAILED tx paid by someone else that carries our memo cannot fail the victim's bet", async () => {
    const built = await placed();
    const forged = "8".repeat(88);
    // Attacker pays for a failing tx that references the victim's wallet and carries the bet memo.
    rpc.land(forged, attacker.address, `before:v1:${built.betId}`, { InstructionError: [0, { Custom: 1 }] });
    const err = await read<ApiErrorBody>(await submit(built.betId, { signature: forged }), 400);
    expect(err.error.code).toBe("TX_MISMATCH");
    expect(await store.getBet(built.betId)).toMatchObject({ status: "PENDING", openSig: null });

    // Reconciliation by memo must not adopt it either…
    now += 5_000;
    await read(await cron(), 200);
    expect(await store.getBet(built.betId)).toMatchObject({ status: "PENDING", openSig: null });

    // …and the wallet's real tx still opens the bet.
    const real = "9".repeat(88);
    rpc.land(real, wallet.address, `before:v1:${built.betId}`);
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
    now += 5_000;
    await read(await cron(), 200);
    expect(await store.getBet(built.betId)).toMatchObject({ status: "OPEN", openSig: real });
  });

  it("a bogus signature that never lands is not recorded, so the real tx is still found by memo", async () => {
    const built = await placed();
    const res = await read<BetSubmitResponse>(await submit(built.betId, { signature: "6".repeat(88) }), 200);
    expect(res.outcome).toBe("pending");
    expect((await store.getBet(built.betId))!.openSig).toBeNull();
    const real = "5".repeat(88);
    rpc.land(real, wallet.address, `before:v1:${built.betId}`);
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
    now += 10_000;
    await read(await cron(), 200);
    expect(await store.getBet(built.betId)).toMatchObject({ status: "OPEN", openSig: real });
  });

  it("the wallet's own landed tx is accepted and opens the bet immediately", async () => {
    const built = await placed();
    const real = "4".repeat(88);
    rpc.land(real, wallet.address, `before:v1:${built.betId}`);
    trading.allPositions = [position({ userPubkey: wallet.address, openedAt: new Date(now).toISOString() })];
    const res = await read<BetSubmitResponse>(await submit(built.betId, { signature: real }), 200);
    expect(res).toMatchObject({ outcome: "confirmed", status: "OPEN" });
    expect(await store.getBet(built.betId)).toMatchObject({ openSig: real, submitMode: "wallet" });
  });

  it("verifyClaimedSignature / findOwnMemo: memo + fee payer must both match", async () => {
    const memo = "before:v1:abc";
    rpc.land("A".repeat(88), attacker.address, memo);
    rpc.land("B".repeat(88), wallet.address, memo);
    expect(await verifyClaimedSignature(rpc, wallet.address, "A".repeat(88), memo)).toBe("mismatch");
    expect(await verifyClaimedSignature(rpc, wallet.address, "B".repeat(88), memo)).toBe("ok");
    expect(await verifyClaimedSignature(rpc, wallet.address, "C".repeat(88), memo)).toBe("unseen");
    expect(await verifyClaimedSignature(rpc, wallet.address, "B".repeat(88), "before:v1:other")).toBe("mismatch");
    // Newest first: the attacker's entry is skipped, the wallet's own one is returned.
    rpc.signatures = [...rpc.signatures].reverse();
    expect((await findOwnMemo(rpc, wallet.address, rpc.signatures, memo))?.signature).toBe("B".repeat(88));
    rpc.feePayers.set("B".repeat(88), attacker.address);
    expect(await findOwnMemo(rpc, wallet.address, rpc.signatures, memo)).toBeNull();
  });
});

describe("Phoenix builder responses may only use Phoenix / Flight / Ember", () => {
  it.each([
    ["System", SYSTEM],
    ["Token", TOKEN],
  ])("an extra %s instruction in the order builder reply is refused (even though the tx allow-list admits it)", async (_name, program) => {
    await attest();
    const q = await quote();
    trading.extraProgram = program;
    const err = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: wallet.address })), 502);
    expect(err.error.code).toBe("UPSTREAM_UNAVAILABLE");
    expect(err.error.message).toContain("outside its allow-list");
    expect(rpc.simulated).toEqual([]); // never composed or simulated
    expect(await store.listBets({ wallet: wallet.address, includeCanary: true })).toEqual([]);
  });

  it("fromBuilderInstruction accepts Phoenix and refuses System", () => {
    expect(() => fromBuilderInstruction(fakeIx(wallet.address, PHOENIX))).not.toThrow();
    expect(() => fromBuilderInstruction(fakeIx(wallet.address, SYSTEM))).toThrow(TxBuildError);
    expect(() => fromBuilderInstruction({ ...fakeIx(wallet.address), programId: "toString" })).toThrow(TxBuildError);
  });
});

describe("geo headers: only the platform's own header is trusted", () => {
  const env = { geoOverrideCountry: undefined, geoAllowUnknown: false } as const;

  it("on Vercel a client-sent cf-ipcountry does not unblock an unresolved visitor", () => {
    expect(evaluateGeo(new Headers({ "cf-ipcountry": "DE" }), { ...env, geoHeaderSource: "vercel" })).toMatchObject({ allowed: false, country: null });
    expect(evaluateGeo(new Headers({ "x-vercel-ip-country": "US", "cf-ipcountry": "DE" }), { ...env, geoHeaderSource: "vercel" })).toMatchObject({ allowed: false, country: "US" });
    expect(evaluateGeo(new Headers({ "x-vercel-ip-country": "DE" }), { ...env, geoHeaderSource: "cloudflare" })).toMatchObject({ allowed: false, country: null });
    expect(evaluateGeo(new Headers({ "cf-ipcountry": "DE" }), { ...env, geoHeaderSource: "any" })).toMatchObject({ allowed: true });
  });

  it("GEO_HEADER_SOURCE / VERCEL pick the trusted source", () => {
    expect(readServerEnv({}).geoHeaderSource).toBe("any");
    expect(readServerEnv({ VERCEL: "1" }).geoHeaderSource).toBe("vercel");
    expect(readServerEnv({ VERCEL: "1", GEO_HEADER_SOURCE: "cloudflare" }).geoHeaderSource).toBe("cloudflare");
  });

  it("POST /api/bets on Vercel refuses a request that only carries a spoofed cf-ipcountry", async () => {
    setup({ VERCEL: "1", GEO_ALLOW_UNKNOWN: "0" });
    const err = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: "q_x", wallet: wallet.address }, { "cf-ipcountry": "DE" })), 403);
    expect(err.error.code).toBe("FORBIDDEN_REGION");
  });
});

describe("replay and binding", () => {
  it("a quote is single use, and bound to the wallet it was made for", async () => {
    await attest();
    await attest(attacker);
    const q = await quote();
    const stolen = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: q.quoteId, wallet: attacker.address })), 403);
    expect(stolen.error.code).toBe("CONFLICT");
    const q2 = await quote();
    await read(await betsPOST(post("/bets", { quoteId: q2.quoteId, wallet: wallet.address })), 200);
    const again = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: q2.quoteId, wallet: wallet.address })), 410);
    expect(again.error.code).toBe("QUOTE_EXPIRED");
  });

  it("an attestation signed by one wallet cannot attest another", async () => {
    const c = await read<AttestChallengeResponse>(await attestGET(get(`/attest?wallet=${wallet.address}`)), 200);
    const sig = await signMessage(attacker, c.message);
    const err = await read<ApiErrorBody>(await attestPOST(post("/attest", { wallet: wallet.address, message: c.message, signature: sig })), 401);
    expect(err.error.code).toBe("BAD_SIGNATURE");
  });

  it("the client binds the memo check to the bet id, not to the server's own describe.tx.memo", async () => {
    const kp = await newWallet();
    const api = new MockApi();
    // A reply whose tx and describe both name ANOTHER bet's memo (self-consistent, wrong bet).
    const orig = api.buildBet.bind(api);
    api.buildBet = async (body) => {
      const r = await orig(body);
      const memo = "before:v1:00000000-0000-4000-8000-999999999999";
      const tx = unsignedTx(body.wallet, { memo });
      return { ...r, tx, txBase64: tx, describe: { ...r.describe, tx: { ...r.describe.tx, memo } } };
    };
    await expect(flowBuildBet(flowDeps(api, mockWallet(kp), kp.address), "q_1")).rejects.toBeInstanceOf(UnsafeTransactionError);
  });
});

describe("rate limits and secrets", () => {
  it("per-wallet reads are rate limited per IP", async () => {
    setup({}, { readLimiter: new RateLimiter(2, 60_000, () => now) });
    const h = { "x-forwarded-for": "203.0.113.9" };
    await read(await meBetsGET(get(`/me/bets?wallet=${wallet.address}`, h)), 200);
    await read(await meBetsGET(get(`/me/bets?wallet=${attacker.address}`, h)), 200);
    const err = await read<ApiErrorBody>(await meBetsGET(get(`/me/bets?wallet=${wallet.address}`, h)), 429);
    expect(err.error.code).toBe("RATE_LIMITED");
  });

  it("error responses never echo RPC credentials", async () => {
    const res = errorResponse(
      new ApiError(502, "UPSTREAM_UNAVAILABLE", "RPC failed for https://mainnet.helius-rpc.com/?api-key=sekrit-123", {
        rpc: 'fetch https://x.example/?api-key=sekrit-123&a=1 "quoted"',
        nested: [{ url: "https://y.example/path?token=tok-456" }],
      }),
    );
    const text = await res.text();
    expect(text).not.toContain("sekrit-123");
    expect(text).not.toContain("tok-456");
    expect(JSON.parse(text).error.details.rpc).toBe('fetch https://x.example/?api-key=[redacted]&a=1 "quoted"');
    expect(redactSecrets({ ok: 1 })).toEqual({ ok: 1 });
  });
});
