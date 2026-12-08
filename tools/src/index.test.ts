import { describe, expect, it } from "vitest";
import { TOOLS_PACKAGE } from "./index";

describe("@before/tools", () => {
  it("exports its package marker", () => {
    expect(TOOLS_PACKAGE).toBe("@before/tools");
  });
});
