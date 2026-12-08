import { describe, expect, it } from "vitest";
import { isSettled, solscanTx, STATUS_COPY } from "./bet-status";

describe("bet status copy", () => {
  it("keeps banned words off user-facing labels (§5.3)", () => {
    for (const { label } of Object.values(STATUS_COPY)) expect(label).not.toMatch(/liquidat|leverage|long|short|perp|pnl/i);
  });
  it("settled flags", () => {
    expect(isSettled("WON")).toBe(true);
    expect(isSettled("OPEN")).toBe(false);
  });
  it("solscan link", () => {
    expect(solscanTx("5abc")).toBe("https://solscan.io/tx/5abc");
  });
});
