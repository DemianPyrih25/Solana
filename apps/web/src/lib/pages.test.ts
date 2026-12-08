/** Helpers behind My Bets, /stats and the support links (PLAN §5.2 F8, §5.4, §12). */
import { describe, expect, it } from "vitest";
import { betAgainHref } from "@/components/bets/BetsScreen";
import { cashOutErrorMessage, closeMemo, isUserRejection } from "@/components/bets/use-cash-out";
import { niceMax } from "@/components/stats/DailyBars";
import { targetsOf } from "@/components/stats/StatsScreen";
import type { StatsResponse } from "./api-types";
import { ApiClientError } from "./api/client";
import { UnsafeTransactionError } from "./wallet/inspect";
import { normalizeSupportUrl } from "./support";

describe("cash-out helpers", () => {
  it("memo matches the server's close memo", () => {
    expect(closeMemo("b1")).toBe("before:v1:b1:close");
  });

  it("recognises wallet rejections and says nothing changed", () => {
    expect(isUserRejection({ code: 4001, message: "x" })).toBe(true);
    expect(isUserRejection(new Error("User rejected the request."))).toBe(true);
    expect(isUserRejection(new Error("Blockhash not found"))).toBe(false);
    expect(cashOutErrorMessage({ code: 4001 })).toMatch(/No cash-out sent\. Your bet is still live/);
    expect(cashOutErrorMessage({ code: 4001 }, "collect")).toMatch(/No collect sent/);
  });

  it("never signs an unsafe transaction and passes server messages through", () => {
    expect(cashOutErrorMessage(new UnsafeTransactionError("This transaction was built for another wallet."))).toBe(
      "This transaction was built for another wallet. Nothing was signed.",
    );
    expect(cashOutErrorMessage(new ApiClientError(409, "INVALID_STATE", "This bet is already settled."))).toBe("This bet is already settled.");
  });

  it("bet again prefills the same levels, direction and stake", () => {
    expect(betAgainHref({ symbol: "SOL", upper: 70, lower: 58, direction: "down", stake: 10 })).toBe("/m/SOL?u=70&l=58&d=down&s=10");
  });
});

describe("stats helpers", () => {
  it("nice axis maximum", () => {
    expect(niceMax(0)).toBe(5);
    expect(niceMax(4)).toBe(5);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(23)).toBe(50);
    expect(niceMax(120)).toBe(200);
  });

  it("§12 targets: floors, and liquidations as a ceiling of 0", () => {
    const s = { distinctWallets: 12, realBets: 22, settled: 11, settledCanary: 5, liquidations: 0 } as StatsResponse;
    const t = targetsOf(s);
    expect(t.map((x) => [x.value, x.goal])).toEqual([
      [12, 10],
      [22, 20],
      [11, 10],
      [0, 0],
    ]);
    expect(t[3]!.ceiling).toBe(true);
    expect(t[0]!.stretch).toBe(25);
  });
});

describe("support url", () => {
  it("accepts https and mailto, falls back to the FAQ otherwise", () => {
    expect(normalizeSupportUrl("https://t.me/before_support")).toBe("https://t.me/before_support");
    expect(normalizeSupportUrl(" mailto:help@example.com ")).toBe("mailto:help@example.com");
    expect(normalizeSupportUrl("")).toBeNull();
    expect(normalizeSupportUrl(undefined)).toBeNull();
    expect(normalizeSupportUrl("http://insecure.example")).toBeNull();
    expect(normalizeSupportUrl("javascript:alert(1)")).toBeNull();
  });
});
