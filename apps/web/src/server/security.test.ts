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
import { GET as candlesGET } from "@/app/api/markets/[symbol]/candles/route";
import { GET as pathGET } from "@/app/api/markets/[symbol]/path/route";
import { GET as meBetsGET } from "@/app/api/me/bets/route";
import { GET as ogGET } from "@/app/api/og/[code]/route";
import { GET as proofGET } from "@/app/api/proof/route";
import { GET as shareGET } from "@/app/api/share/[code]/route";
import { GET as statsGET } from "@/app/api/stats/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import type { ApiErrorBody, AttestChallengeResponse, BetBuildResponse, BetSubmitResponse, QuoteResponse } from "@/lib/api-types";
import { buildBet as flowBuildBet } from "@/lib/bet-flow/flow";
import { deps as flowDeps, MockApi, mockWallet, unsignedTx } from "@/lib/bet-flow/test-helpers";
import { UnsafeTransactionError } from "@/lib/wallet/inspect";
import { BUILDER, FakeDeposits, FakeRpc, FakeTrading, fakeIx, newWallet, PHOENIX, position, signMessage } from "./__fixtures__/chain";
import { createFixtureReader, FIXTURE_NOW_MS, type FixtureOptions } from "./__fixtures__/reader";
import { findOwnMemo, verifyClaimedSignature } from "./chain/rpc";
import { fromBuilderInstruction, TxBuildError } from "./chain/tx";
import { TtlCache } from "./cache";
import { resetDeps, setDepsForTesting } from "./deps";
import { readServerEnv } from "./env";
import { evaluateGeo } from "./geo";
import { ApiError, errorResponse, isApiError, redactSecrets } from "./http";
import { assertMvpSymbol, candleRequest, createMarketService } from "./markets";
import type { PhoenixReader } from "./phoenix/reader";
import { createPricePathService, MAX_QUEUED } from "./price-path";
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
    env: readServerEnv({ NODE_ENV: "test", NEXT_PUBLIC_REAL_BETS: "1", CRON_SECRET: "s3cret", FLIGHT_BUILDER_AUTHORITY: BUILDER, ...env }),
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

// ------------------------------------------------------------------ public read routes (audit 2026-12-08)

describe("public reads: rate limits, bounded caches, no echoed input", () => {
  const sym = (symbol: string) => ({ params: Promise.resolve({ symbol }) });
  const code = (c: string) => ({ params: Promise.resolve({ code: c }) });

  it("og, candles, path, share, stats and proof are rate limited per IP (429 past the budget)", async () => {
    const h = { "x-forwarded-for": "198.51.100.7" };
    const routes: [string, () => Promise<Response>][] = [
      ["og", () => ogGET(get("/og/zzzz", h), code("zzzz"))],
      ["candles", () => candlesGET(get("/markets/SOL/candles?timeframe=1h&limit=10", h), sym("SOL"))],
      ["path", () => pathGET(get(`/markets/SOL/path?last=3600&max=64`, h), sym("SOL"))],
      ["share", () => shareGET(get("/share/abcdefgh", h), code("abcdefgh"))],
      ["stats", () => statsGET(get("/stats", h))],
      ["proof", () => proofGET(get("/proof", h))],
    ];
    for (const [name, call] of routes) {
      setup({}, { readLimiter: new RateLimiter(1, 60_000, () => now) });
      expect((await call()).status, name).not.toBe(429);
      const err = await read<ApiErrorBody>(await call(), 429);
      expect(err.error.code, name).toBe("RATE_LIMITED");
    }
  }, 30_000);

  it("unknown markets are refused without echoing the input", async () => {
    const res = await candlesGET(get("/markets/x/candles"), sym("<script>alert(1)</script>"));
    const err = await read<ApiErrorBody>(res, 404);
    expect(err.error.message).toBe("That market is not offered. Available: SOL, ETH, BTC.");
    expect(JSON.stringify(err)).not.toContain("script");
    expect(() => assertMvpSymbol("sol")).not.toThrow();
  });

  it("the generic OG card is drawn once and served for any unknown code, CDN-cacheable", async () => {
    const a = await ogGET(get("/og/zzzz9999"), code("zzzz9999"));
    expect(a.status).toBe(200);
    expect(a.headers.get("content-type")).toContain("image/png");
    expect(a.headers.get("cache-control")).toContain("s-maxage=");
    const bytesA = new Uint8Array(await a.arrayBuffer());
    const t = performance.now();
    const b = await ogGET(get("/og/%3Cscript%3E"), code("<script>"));
    expect(performance.now() - t).toBeLessThan(50); // cached, not re-rendered
    expect(new Uint8Array(await b.arrayBuffer())).toEqual(bytesA);
  }, 30_000);
});

describe("candles: bucketed limit, snapped before, bounded caches", () => {
  function counting() {
    const calls: { limit: number; endTime?: number }[] = [];
    const base = createFixtureReader();
    const reader: PhoenixReader = {
      ...base,
      candles: (s, o) => {
        calls.push({ limit: o.limit, ...(o.endTime === undefined ? {} : { endTime: o.endTime }) });
        return base.candles(s, o);
      },
    };
    return { reader, calls };
  }

  it("candleRequest rounds limit up to the next 100 (max 1000) and snaps before down to the timeframe", () => {
    expect(candleRequest("1h", 1)).toEqual({ limit: 1, fetch: 100 });
    expect(candleRequest("1h", 101)).toEqual({ limit: 101, fetch: 200 });
    expect(candleRequest("1h", 1000)).toEqual({ limit: 1000, fetch: 1000 });
    expect(candleRequest("1h", 5000)).toEqual({ limit: 1000, fetch: 1000 });
    expect(candleRequest("1h", 300, 7200 + 59)).toEqual({ limit: 300, fetch: 300, before: 7200 });
    expect(candleRequest("1d", 300, 86_400 * 3 + 5)).toMatchObject({ before: 86_400 * 3 });
    expect(candleRequest("5m", 300, 600)).toMatchObject({ before: 600 }); // already on the boundary: unchanged
  });

  it("odd limits share one cache entry and still return exactly `limit` candles", async () => {
    const { reader, calls } = counting();
    const svc = createMarketService(reader, () => now);
    for (const n of [1, 7, 33, 99, 100]) expect(await svc.candles("SOL", "1h", n)).toHaveLength(n);
    expect(calls).toEqual([{ limit: 100 }]);
  });

  it("history pages: seconds inside one candle share one entry; the page is the same as from the boundary", async () => {
    const { reader, calls } = counting();
    const svc = createMarketService(reader, () => now);
    const latest = await svc.candles("SOL", "1h", 50);
    const first = Math.floor(latest[0]!.time / 1000);
    const exact = await svc.candles("SOL", "1h", 30, first);
    const odd = await svc.candles("SOL", "1h", 30, first + 1234);
    expect(odd).toEqual(exact);
    expect(exact).toHaveLength(30);
    expect(exact.at(-1)!.time / 1000).toBe(first - 3600);
    expect(calls.filter((c) => c.endTime !== undefined)).toHaveLength(1);
  });

  it("TtlCache keeps at most maxEntries (oldest written go first)", async () => {
    const c = new TtlCache<number>(() => now, 3);
    for (let i = 0; i < 10; i++) await c.getOrLoad(`k${i}`, 60_000, async () => i);
    expect(c.size).toBe(3);
    let loads = 0;
    expect(await c.getOrLoad("k9", 60_000, async () => ++loads)).toBe(9);
    expect(await c.getOrLoad("k0", 60_000, async () => ++loads)).toBe(1);
  });
});

describe("price paths: snapped keys, bounded queue", () => {
  it("windows inside the same candles share one Phoenix request", async () => {
    const { reader, calls } = (() => {
      const calls: unknown[] = [];
      const base = createFixtureReader();
      return { reader: { ...base, candles: (s: string, o: { timeframe: string; limit: number; endTime?: number }) => (calls.push(o), base.candles(s, o)) } as PhoenixReader, calls };
    })();
    const svc = createPricePathService(reader, () => now);
    const to = Math.floor(now / 1000 / 60) * 60 - 7200;
    const a = await svc.path("SOL", to - 3600 + 5, to + 10, 1500);
    const b = await svc.path("SOL", to - 3600 + 40, to + 50, 1500);
    expect(calls).toHaveLength(1);
    expect(b.points).toEqual(a.points);
    expect(b.from).toBe(to - 3600 + 40); // the response still names the window asked for
  });

  it(`past ${MAX_QUEUED} waiting loads a request gets 503 "Busy, try again."`, async () => {
    const base = createFixtureReader();
    const reader: PhoenixReader = { ...base, candles: () => new Promise(() => {}) };
    const svc = createPricePathService(reader, () => now);
    const t0 = Math.floor(now / 1000) - 30 * 86_400;
    // 3 in flight + MAX_QUEUED waiting, all on distinct windows; never settle.
    for (let i = 0; i < 3 + MAX_QUEUED; i++) void svc.path("SOL", t0 + i * 3600, t0 + i * 3600 + 600, 64);
    await new Promise((r) => setTimeout(r, 0));
    const err = await svc.path("SOL", t0 - 86_400, t0 - 86_400 + 600, 64).then(
      () => null,
      (e: unknown) => e,
    );
    expect(isApiError(err) && err.status === 503 && err.code === "UPSTREAM_UNAVAILABLE" && err.message === "Busy, try again.").toBe(true);
  });
});

describe("real-bet routes are closed while the real-bets flag is off, database or not", () => {
  it("POST /api/bets → 503 REAL_BETS_DISABLED with a working store when NEXT_PUBLIC_REAL_BETS is unset", async () => {
    setup({ NEXT_PUBLIC_REAL_BETS: "" });
    const err = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: "q_x", wallet: wallet.address })), 503);
    expect(err.error.code).toBe("REAL_BETS_DISABLED");
    const me = await read<ApiErrorBody>(await meBetsGET(get(`/me/bets?wallet=${wallet.address}`)), 503);
    expect(me.error.code).toBe("REAL_BETS_DISABLED");
  });
});
