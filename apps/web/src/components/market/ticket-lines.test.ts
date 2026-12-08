import { describe, expect, it } from "vitest";
import { worstCaseLine } from "./ticket-lines";

describe("worstCaseLine (item 13)", () => {
  it("is the whole stake, named after the stop", () => {
    expect(worstCaseLine("up", 10).text).toBe("Worst case (price gaps past floor): −$10");
    expect(worstCaseLine("down", 25).text).toBe("Worst case (price gaps past ceiling): −$25");
  });
  it("keeps cents for a non-round stake", () => {
    expect(worstCaseLine("up", 12.5).value).toBe("−$12.50");
  });
});
