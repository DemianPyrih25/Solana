import { describe, expect, it } from "vitest";
import { stakeCaptionText } from "./stake-copy";

describe("intro step 3 caption (item 12)", () => {
  it("states the usual loss from the engine, then the cap at the stake", () => {
    expect(stakeCaptionText(6.35, 10)).toBe(
      "Usually −$6.35 if your floor is hit. If price jumps past your floor, you can lose up to your full $10 stake, never more.",
    );
  });
  it("never shows a made-up amount before the quote arrives", () => {
    expect(stakeCaptionText(undefined, 10)).toBe(
      "Usually less than your stake if your floor is hit. If price jumps past your floor, you can lose up to your full $10 stake, never more.",
    );
  });
  it("drops the old ladder wording", () => {
    expect(stakeCaptionText(6.35, 10)).not.toMatch(/However far/);
  });
});
