import { describe, expect, it } from "vitest";
import { REAL_BETS_SOON, realBetsFrom } from "./real-bets";

describe("real-bet switch (user fix #10)", () => {
  it("is off unless NEXT_PUBLIC_REAL_BETS says on", () => {
    for (const v of [undefined, "", "0", "false", "off", "no", "maybe"]) expect(realBetsFrom(v)).toBe(false);
    for (const v of ["1", "true", "TRUE", " yes ", "on"]) expect(realBetsFrom(v)).toBe(true);
  });

  it("says when real bets come and points at the demo", () => {
    expect(REAL_BETS_SOON).toBe("Real bets go live after the hackathon. Try the demo meanwhile.");
  });
});
