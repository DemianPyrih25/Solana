import { describe, expect, it } from "vitest";
import { bucketStake, truncateWallet } from "./privacy";

describe("feed privacy (PLAN §11.2)", () => {
  it("truncates wallets to 4…4", () => {
    expect(truncateWallet("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU")).toBe("7xKX…gAsU");
    expect(truncateWallet("short")).toBe("short");
  });

  it("buckets stakes, never the exact amount", () => {
    expect(bucketStake(1)).toBe("under $5");
    expect(bucketStake(5)).toBe("$5–10");
    expect(bucketStake(9.99)).toBe("$5–10");
    expect(bucketStake(10)).toBe("$10–25");
    expect(bucketStake(25)).toBe("$25–50");
    expect(bucketStake(99)).toBe("$50–100");
    expect(bucketStake(100)).toBe("$50–100");
    expect(bucketStake(250)).toBe("$100+");
    expect(bucketStake(Number.NaN)).toBe("—");
  });
});
