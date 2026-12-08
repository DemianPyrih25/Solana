import { describe, expect, it } from "vitest";
import { ceilTicks, floorTicks, fromTicks, nativeToUsdc, snapPrice, snapToStep, tickDecimals, toTicks, usdcToNative } from "./snap";

describe("snap (§4.3.1)", () => {
  it("tick decimals", () => {
    expect([0.01, 0.1, 1, 0.0001, 10].map(tickDecimals)).toEqual([2, 1, 0, 4, 0]);
  });
  it("snaps to the nearest tick and prints cleanly", () => {
    expect(toTicks(70, 0.01)).toBe(7000);
    expect(snapPrice(62.03 * 1.05, 0.01)).toBe(65.13);
    expect(snapPrice(1436.94, 0.1)).toBe(1436.9);
    expect(fromTicks(5631, 0.01)).toBe(56.31);
  });
  it("floor/ceil tolerate float noise (58·0.95/0.01 = 5509.999…)", () => {
    expect(Math.floor((58 * 0.95) / 0.01)).toBe(5509);
    expect(floorTicks(58 * 0.95, 0.01)).toBe(5510);
    expect(floorTicks(4.35, 0.01)).toBe(435);
    expect(ceilTicks(56.30000000000001, 0.01)).toBe(5630);
    expect(ceilTicks(56.301, 0.01)).toBe(5631);
  });
  it("nice steps: SOL $0.10, ETH $1, BTC $10; fine mode = 1 tick", () => {
    expect(snapToStep(70.04, "SOL", 0.01)).toBe(70);
    expect(snapToStep(70.04, "SOL", 0.01, true)).toBe(70.04);
    expect(snapToStep(1436.6, "ETH", 0.1)).toBe(1437);
    expect(snapToStep(46_404, "BTC", 1)).toBe(46_400);
  });
  it("USDC native units", () => {
    expect(usdcToNative(10)).toBe(10_000_000n);
    expect(usdcToNative(0.1 + 0.2)).toBe(300_000n);
    expect(nativeToUsdc(3_580_000n)).toBe(3.58);
  });
});
