import { describe, expect, it } from "vitest";
import type { BetRecord } from "./bets/model";
import { InMemoryBetStore } from "./bets/store";
import { loadFeed, loadProof } from "./public-bets";

const T0 = Date.parse("2026-12-07T12:00:00.000Z");
const W1 = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const W2 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

const bet = (o: Partial<BetRecord>): Omit<BetRecord, "id" | "code" | "createdAt"> => ({
  wallet: W1,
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
  openSig: "sigOpen",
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
  builderFeeEst: null,
  setupRentLamports: null,
  isCanary: false,
  isDemo: false,
  openedAt: new Date(T0 - 60_000),
  settledAt: null,
  ...o,
});

async function fixture() {
  const s = new InMemoryBetStore(() => T0);
  const open = await s.insertBet(bet({ stakeNative: 7_500_000n }));
  const won = await s.insertBet(
    bet({ wallet: W2, symbol: "ETH", tickUsd: 0.1, upperTicks: 15087, lowerTicks: 13651, status: "WON", closeSig: "sigWon", returnedNative: 21_790_000n, openedAt: new Date(T0 - 3_600_000), settledAt: new Date(T0 - 30_000) }),
  );
  await s.insertBet(bet({ wallet: W2, isCanary: true, status: "LOST_STOP", openedAt: new Date(T0 - 120_000) }));
  await s.insertBet(bet({ openedAt: new Date(T0 - 5_000) })); // inside the 10 s feed delay
  await s.insertBet(bet({ status: "PENDING", openedAt: null, openSig: null }));
  await s.insertBet(bet({ status: "FAILED_OPEN", openedAt: null }));
  await s.insertBet(bet({ wallet: "DemoWa11etAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", isDemo: true, openSig: null }));
  return { s, open, won };
}

describe("public feed (§11.2)", () => {
  it("delayed, truncated wallets, bucketed stakes, confirmed bets only, no demo rows", async () => {
    const { s, open, won } = await fixture();
    const f = await loadFeed(s, { now: T0, delaySeconds: 10 });
    expect(f.delaySeconds).toBe(10);
    expect(f.items.map((i) => i.code)).toEqual([open.code, (await s.listBets({ statuses: ["LOST_STOP"] }))[0]!.code, won.code]);
    expect(f.items[0]).toEqual({
      code: open.code,
      symbol: "SOL",
      direction: "up_first",
      upper: 70,
      lower: 58,
      chanceAtEntry: 0.336,
      stakeBucket: "$5–10",
      wallet: "7xKX…gAsU",
      status: "OPEN",
      isCanary: false,
      openedAt: new Date(T0 - 60_000).toISOString(),
    });
    expect(f.items.find((i) => i.code === won.code)).toMatchObject({ upper: 1508.7, lower: 1365.1 });
    expect(JSON.stringify(f)).not.toContain(W1);
    const demo = await loadFeed(s, { now: T0, delaySeconds: 10, includeDemo: true });
    expect(demo.items.filter((i) => i.isDemo)).toHaveLength(1);
  });

  it("an empty store gives an empty feed (never fake rows)", async () => {
    const f = await loadFeed(new InMemoryBetStore(), { now: T0, delaySeconds: 10 });
    expect(f).toEqual({ items: [], delaySeconds: 10, updatedAt: new Date(T0).toISOString() });
  });
});

describe("/proof", () => {
  it("lists every confirmed bet with Solscan links and §12 counts; demo rows excluded", async () => {
    const { s, won } = await fixture();
    const p = await loadProof(s, { now: T0 });
    expect(p.bets).toHaveLength(4);
    expect(p.bets.every((b) => !b.isDemo)).toBe(true);
    expect(p.bets.find((b) => b.code === won.code)).toMatchObject({
      stake: 10,
      returned: 21.79,
      wallet: "9WzD…AWWM",
      openUrl: "https://solscan.io/tx/sigOpen",
      closeUrl: "https://solscan.io/tx/sigWon",
      settledAt: new Date(T0 - 30_000).toISOString(),
    });
    expect(p.counts).toEqual({
      total: 4,
      open: 2,
      won: 1,
      lostStop: 1,
      cashedOut: 0,
      liquidated: 0,
      canary: 1,
      distinctWallets: 2,
      distinctSettledWallets: 1,
    });
    const withDemo = await loadProof(s, { now: T0, includeDemo: true });
    expect(withDemo.bets.filter((b) => b.isDemo)).toHaveLength(1);
  });
});
