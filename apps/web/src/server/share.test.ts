/**
 * Share page data (PLAN §5.2 F10/F11), GET /api/share/:code, GET /api/og/:code and the /stats daily
 * series, against the in-memory store and the Phoenix fixtures (SOL mark $61.06). No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as ogGET } from "@/app/api/og/[code]/route";
import { GET as shareGET } from "@/app/api/share/[code]/route";
import { GET as statsGET } from "@/app/api/stats/route";
import type { ApiErrorBody, ShareResponse, StatsResponse } from "@/lib/api-types";
import { createFixtureReader, FIXTURE_NOW_MS } from "./__fixtures__/reader";
import type { BetRecord } from "./bets/model";
import { InMemoryBetStore } from "./bets/store";
import { resetDeps, setDepsForTesting } from "./deps";
import { readServerEnv } from "./env";
import { fontUrlFromCss } from "./og-fonts";
import { entryMarkOf, isShareable, takeOffer, toShareView } from "./share";
import { dailySeries } from "./stats-series";

vi.mock("./og-fonts", async (orig) => ({ ...(await orig<typeof import("./og-fonts")>()), ogFonts: async () => [] }));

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
const params = (code: string) => ({ params: Promise.resolve({ code }) });

beforeEach(() => {
  store = new InMemoryBetStore(() => now);
  setDepsForTesting({ store, phoenix: createFixtureReader(), now: () => now, env: readServerEnv({ NODE_ENV: "test" }) });
});
afterEach(() => resetDeps());

describe("takeOffer (F11)", () => {
  const base = { symbol: "SOL", direction: "up_first" as const, upper: 70, lower: 58, status: "OPEN", entryMark: 62.03, tickUsd: 0.01, stake: 10 };

  it("same levels while the mark is strictly between them and nothing was touched", () => {
    expect(takeOffer({ ...base, mark: 61.06 })).toMatchObject({ mode: "same", upper: 70, lower: 58, direction: "up", stake: 10 });
  });

  it("same shape from the current mark once a level was touched", () => {
    const t = takeOffer({ ...base, status: "WON", mark: 70.5 });
    expect(t.mode).toBe("shape");
    // +12.85% / −6.50% from $62.03, applied to $70.50 and snapped to the cent.
    expect(t.upPct).toBeCloseTo(0.1285, 4);
    expect(t.downPct).toBeCloseTo(0.065, 4);
    expect(t.upper).toBeCloseTo(79.56, 2);
    expect(t.lower).toBeCloseTo(65.92, 2);
  });

  it("shape when the mark has left the range even without a settlement yet", () => {
    expect(takeOffer({ ...base, mark: 57.9 }).mode).toBe("shape");
  });

  it("unavailable without a live mark; stake clamped to the $5–$100 product limits", () => {
    expect(takeOffer({ ...base, mark: null })).toMatchObject({ mode: "unavailable", upper: null, lower: null });
    expect(takeOffer({ ...base, stake: 2, mark: 61 }).stake).toBe(5);
    expect(takeOffer({ ...base, stake: 500, mark: 61 }).stake).toBe(100);
  });

  it("down-first bets keep their direction", () => {
    expect(takeOffer({ ...base, direction: "down_first", mark: 61 }).direction).toBe("down");
  });
});

describe("entryMarkOf / isShareable", () => {
  it("uses the fill, else the mark implied by the entry chance", () => {
    expect(entryMarkOf({ entryPrice: 62.03, pEntry: 0.336, direction: "up_first" }, 70, 58)).toBe(62.03);
    expect(entryMarkOf({ entryPrice: null, pEntry: 0.336, direction: "up_first" }, 70, 58)).toBeCloseTo(62.032, 3);
    expect(entryMarkOf({ entryPrice: null, pEntry: 0.664, direction: "down_first" }, 70, 58)).toBeCloseTo(62.032, 3);
    expect(entryMarkOf({ entryPrice: null, pEntry: null, direction: "up_first" }, 70, 58)).toBeNull();
  });

  it("only bets confirmed on chain, never demo or failed ones", async () => {
    const ok = await store.insertBet(bet());
    expect(isShareable(ok)).toBe(true);
    expect(isShareable({ ...ok, openedAt: null })).toBe(false);
    expect(isShareable({ ...ok, isDemo: true })).toBe(false);
    expect(isShareable({ ...ok, status: "PENDING" })).toBe(false);
    expect(isShareable({ ...ok, status: "FAILED_OPEN" })).toBe(false);
  });
});

describe("toShareView", () => {
  it("live bet: live chance and progress from the mark, wallet truncated, both amounts", async () => {
    const b = (await store.insertBet(bet())) as BetRecord;
    const v = toShareView(b, 61.06, now, { ifTarget: 21.79, ifStop: 3.58 });
    expect(v).toMatchObject({ symbol: "SOL", direction: "up", target: 70, stop: 58, stake: 10, wallet: "7xKX…gAsU", live: true, settled: false, statusLabel: "Live" });
    expect(v.liveChance).toBeCloseTo((61.06 - 58) / 12, 4);
    expect(v.progress).toBeCloseTo((61.06 - 58) / 12, 4);
    expect(v.summary).toBe("If $70 first: get back $21.79 · If $58 first: get back $3.58");
    expect(v.result).toBeNull();
    expect(JSON.stringify(v)).not.toContain(WALLET);
  });

  it("settled bet: result = returned − stake", async () => {
    const b = await store.insertBet(bet({ status: "WON", returnedNative: 21_790_000n, closeSig: "6".repeat(88), settledAt: new Date(now) }));
    const v = toShareView(b, 70.2, now);
    expect(v).toMatchObject({ settled: true, live: false, returned: 21.79, result: 11.79, statusLabel: "Won" });
    expect(v.closeUrl).toContain("solscan.io/tx/");
    expect(v.take.mode).toBe("shape");
  });
});

describe("GET /api/share/:code", () => {
  it("returns the public view with the fixture mark", async () => {
    const b = await store.insertBet(bet());
    const res = await shareGET(new Request(`http://localhost/api/share/${b.code}`), params(b.code));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ShareResponse;
    expect(body.code).toBe(b.code);
    expect(body.mark).toBe(61.06);
    expect(body.take.mode).toBe("same");
    expect(body.wallet).toBe("7xKX…gAsU");
  });

  it("404 for unknown, malformed, unconfirmed and demo codes", async () => {
    const pending = await store.insertBet(bet({ status: "PENDING", openedAt: null }));
    const demo = await store.insertBet(bet({ isDemo: true }));
    for (const code of ["nope2345", "../etc", pending.code, demo.code]) {
      const res = await shareGET(new Request(`http://localhost/api/share/x`), params(code));
      expect(res.status, code).toBe(404);
      expect(((await res.json()) as ApiErrorBody).error.code).toBe("NOT_FOUND");
    }
  });
});

describe("GET /api/og/:code", () => {
  it("renders a PNG for a bet and a generic card for an unknown code", async () => {
    const b = await store.insertBet(bet());
    const res = await ogGET(new Request(`http://localhost/api/og/${b.code}`), params(b.code));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/png");
    const png = new Uint8Array(await res.arrayBuffer());
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join("")).toBe("PNG");
    const generic = await ogGET(new Request("http://localhost/api/og/zzzzzzzz"), params("zzzzzzzz"));
    expect(generic.status).toBe(200);
  }, 30_000);
});

describe("/stats daily series", () => {
  it("counts confirmed and settled bets per UTC day over 14 days", () => {
    const day = 86_400_000;
    const rows = dailySeries(
      [
        { openedAt: new Date(now - 1000), settledAt: null, status: "OPEN", isCanary: false },
        { openedAt: new Date(now - day), settledAt: new Date(now - 2000), status: "WON", isCanary: true },
        { openedAt: new Date(now - 30 * day), settledAt: null, status: "OPEN", isCanary: false },
        { openedAt: new Date(now - day), settledAt: new Date(now - 3000), status: "CLOSED_EXTERNALLY", isCanary: false },
      ],
      now,
    );
    expect(rows).toHaveLength(14);
    expect(rows.at(-1)).toMatchObject({ bets: 1, settled: 1, canary: 0 });
    expect(rows.at(-2)).toMatchObject({ bets: 2, canary: 1, settled: 0 });
    expect(rows.reduce((s, r) => s + r.bets, 0)).toBe(3);
  });

  it("GET /api/stats adds the daily field", async () => {
    await store.insertBet(bet());
    const body = (await (await statsGET(new Request("http://localhost/api/stats"))).json()) as StatsResponse;
    expect(body.daily).toHaveLength(14);
    expect(body.daily!.at(-1)!.bets).toBe(1);
    expect(body.realBets).toBe(1);
  });
});

describe("og fonts", () => {
  it("reads the TTF url out of a Google Fonts stylesheet", () => {
    const css = "@font-face { font-family: 'Newsreader'; src: url(https://fonts.gstatic.com/s/newsreader/v1/abc.ttf) format('truetype'); }";
    expect(fontUrlFromCss(css)).toBe("https://fonts.gstatic.com/s/newsreader/v1/abc.ttf");
    expect(fontUrlFromCss("src: url(https://x/y.woff2) format('woff2')")).toBeNull();
  });
});
