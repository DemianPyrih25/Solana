import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hexToRgb, parseUniforms, toFloats } from "./glsl";

const field = readFileSync(new URL("../../../public/shaders/before-field.glsl", import.meta.url), "utf8");

describe("parseUniforms", () => {
  const specs = parseUniforms(field);
  const by = (name: string) => specs.find((s) => s.name === name);

  it("finds every uniform of the hero Level Field", () => {
    expect(specs.map((s) => s.name)).toEqual([
      "u_resolution", "u_time", "u_light", "u_shade", "u_ink", "u_up", "u_down",
      "u_target", "u_floor", "u_start", "u_now", "u_grain", "u_speed", "u_showLine",
    ]);
  });

  it("marks the resolution and time uniforms", () => {
    expect(by("u_resolution")?.role).toBe("resolution");
    expect(by("u_time")?.role).toBe("time");
  });

  it("reads labels, colors, defaults and ranges", () => {
    expect(by("u_up")).toMatchObject({ type: "vec3", color: true, label: "Target" });
    expect(by("u_up")?.defaultValue?.map((x) => Math.round(x * 255))).toEqual([0x4e, 0x7a, 0x5d]);
    expect(by("u_target")).toMatchObject({ type: "float", defaultValue: [0.77], range: [0.6, 0.95] });
  });

  it("does not let a comment swallow code before a later uniform", () => {
    const src = "/** helper */\nfloat f(){return 1.0;}\n/**\n * @default 2\n */\nuniform float u_a;\nuniform vec2 u_b;";
    const s = parseUniforms(src);
    expect(s).toEqual([
      { name: "u_a", type: "float", color: false, defaultValue: [2] },
      { name: "u_b", type: "vec2", color: false },
    ]);
  });

  it("parses every shipped shader without throwing and finds u_time in each", () => {
    for (const name of ["before-paths", "before-depth", "before-touch", "before-tug", "before-contour", "before-mark", "before-two-tides", "before-shimmer"]) {
      const src = readFileSync(new URL(`../../../public/shaders/${name}.glsl`, import.meta.url), "utf8");
      expect(parseUniforms(src).some((u) => u.role === "time")).toBe(true);
    }
  });
});

describe("values", () => {
  it("converts hex colors and numbers to floats", () => {
    expect(hexToRgb("#FF0000")).toEqual([1, 0, 0]);
    expect(hexToRgb("#16161517")?.length).toBe(3);
    expect(hexToRgb("nope")).toBeNull();
    expect(toFloats({ name: "u", type: "vec3", color: true }, "#000000")).toEqual([0, 0, 0]);
    expect(toFloats({ name: "u", type: "float", color: false }, 0.5)).toEqual([0.5]);
    expect(toFloats({ name: "u", type: "vec2", color: false }, 0.5)).toBeNull();
  });
});
