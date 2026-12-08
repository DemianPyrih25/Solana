import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cssVariables, themes } from "./theme";

describe("theme tokens", () => {
  it("defines the same tokens for light and dark", () => {
    expect(Object.keys(themes.dark).sort()).toEqual(Object.keys(themes.light).sort());
  });

  it("uses #RRGGBB or #RRGGBBAA hex values", () => {
    for (const theme of Object.values(themes)) {
      for (const value of Object.values(theme)) {
        expect(value).toMatch(/^#[0-9A-F]{6}([0-9A-F]{2})?$/);
      }
    }
  });
});

describe("globals.css", () => {
  it("mirrors every token for both themes", () => {
    const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    for (const name of ["light", "dark"] as const) {
      for (const line of cssVariables(name).split("\n")) {
        expect(css).toContain(line.trim());
      }
    }
  });
});
