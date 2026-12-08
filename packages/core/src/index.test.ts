import { describe, expect, it } from "vitest";
import { CORE_PACKAGE } from "./index";

describe("@before/core", () => {
  it("exports its package marker", () => {
    expect(CORE_PACKAGE).toBe("@before/core");
  });
});
