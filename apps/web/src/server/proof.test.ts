/**
 * /proof (item 7): public, real mainnet bets only (open signature for Solscan), canary bets
 * labelled, demo rows never; an empty store gives an empty list (the page's honest empty state).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as proofGET } from "@/app/api/proof/route";
import type { ProofResponse } from "@/lib/api-types";
import type { ProofRow } from "@/lib/api/types";
import { proofRows } from "@/components/proof/rows";
import { createFixtureReader, FIXTURE_NOW_MS } from "./__fixtures__/reader";
import { proofBets } from "./bets/views";
import { InMemoryBetStore } from "./bets/store";
import { resetDeps, setDepsForTesting } from "./deps";
import { readServerEnv } from "./env";

const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const now = FIXTURE_NOW_MS;
type NewBet = Parameters<InMemoryBetStore["insertBet"]>[0];

function bet(o: Partial<NewBet> = {}): NewBet {
  return {
    wallet: WALLET,
    symbol: "SOL",
    direction: "up_first",
    upperTicks: 7000,
    lowerTicks: 5800,
    tickUsd: 0.01,
    stakeNative: 10_000_000n,
    lots: 152,
    entryPrice: 62.03,
    notional: 94.29,
    pEntry: 0.336,
    quoteId: null,
    openSig: "5".repeat(88),
    submitMode: "wallet",
    subaccountIndex: 1,
    phoenixPositionId: null,
    status: "OPEN",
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
    openedAt: new Date(now - 3_600_000),
    settledAt: null,
    ...o,
  };
}

let store: InMemoryBetStore;
beforeEach(() => {
  store = new InMemoryBetStore(() => now);
  setDepsForTesting({ store, phoenix: createFixtureReader(), now: () => now, env: readServerEnv({ NODE_ENV: "test" }) });
});
afterEach(() => resetDeps());

async function getProof(): Promise<ProofResponse> {
  const res = await proofGET(new Request("http://localhost/api/proof"));
  expect(res.status).toBe(200);
  return (await res.json()) as ProofResponse;
}

describe("GET /api/proof", () => {
  it("is empty (never fake rows) when there are no real bets", async () => {
    const body = await getProof();
    expect(body.bets).toEqual([]);
    expect(body.counts.total).toBe(0);
  });

  it("lists real and canary bets with Solscan links, and never demo or unconfirmed ones", async () => {
    await store.insertBet(bet());
    await store.insertBet(bet({ symbol: "ETH", isCanary: true, openSig: "4".repeat(88) }));
    await store.insertBet(bet({ symbol: "BTC", isDemo: true, openSig: "3".repeat(88) }));
    await store.insertBet(bet({ symbol: "SOL", status: "PENDING", openSig: null, openedAt: null }));
    const body = await getProof();
    expect(body.bets.map((b) => [b.symbol, b.isCanary])).toEqual(
      expect.arrayContaining([
        ["SOL", false],
        ["ETH", true],
      ]),
    );
    expect(body.bets).toHaveLength(2);
    for (const b of body.bets) expect(b.openUrl).toMatch(/^https:\/\/solscan\.io\/tx\//);
    expect(body.counts).toMatchObject({ total: 2, canary: 1, distinctWallets: 1 });
  });
});

describe("proofBets", () => {
  it("drops demo rows even if a query let them through, and rows without an open signature", async () => {
    await store.insertBet(bet());
    await store.insertBet(bet({ isDemo: true }));
    await store.insertBet(bet({ openSig: null }));
    const all = await store.listBets({ includeDemo: true, includeCanary: true });
    expect(all).toHaveLength(3);
    expect(proofBets(all)).toHaveLength(1);
  });
});

describe("proofRows (client)", () => {
  const row = (o: Partial<ProofRow>): ProofRow =>
    ({ id: "x", symbol: "SOL", direction: "up", upper: 70, lower: 58, stake: 10, wallet: "7xKX…gAsU", status: "OPEN", openedAt: "", settledAt: null, result: null, openSig: "5".repeat(88), closeSig: null, isCanary: false, ...o }) as ProofRow;
  it("keeps real rows and drops demo rows or rows with nothing to link", () => {
    expect(proofRows([row({}), row({ isDemo: true }), row({ openSig: null }), row({ isCanary: true })]).map((r) => r.isCanary)).toEqual([false, true]);
  });
});
