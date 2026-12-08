import { describe, expect, it } from "vitest";
import { betButton } from "./bet-button";

const base = { stake: 10, online: true, canBet: true, busy: false } as const;

describe("betButton", () => {
  it("is a plain, pressable 'Bet $X' without a session (the gate opens on press)", () => {
    const v = betButton({ ...base, mode: "none" });
    expect(v.label).toBe("Bet $10");
    expect(v.disabled).toBe(false);
    expect(v.hint).toMatch(/Connect a wallet .* demo/);
  });

  it("reads the same for a wallet", () => {
    expect(betButton({ ...base, mode: "real", stake: 25 })).toMatchObject({ label: "Bet $25", disabled: false });
  });

  it("labels demo bets on the button itself", () => {
    const v = betButton({ ...base, mode: "demo" });
    expect(v.label).toBe("Bet $10 · demo");
    expect(v.hint).toMatch(/no real money/);
  });

  it("is disabled without a usable quote or while a flow is open", () => {
    for (const mode of ["none", "real", "demo"] as const) {
      expect(betButton({ ...base, mode, canBet: false }).disabled).toBe(true);
      expect(betButton({ ...base, mode, busy: true }).disabled).toBe(true);
    }
  });

  it("is off while offline", () => {
    const v = betButton({ ...base, mode: "real", online: false });
    expect(v.disabled).toBe(true);
    expect(v.label).toMatch(/^Offline/);
  });
});
