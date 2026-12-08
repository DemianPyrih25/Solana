import type { ThemeName } from "@/lib/theme";

/**
 * Colors the design's shaders take (u_light, u_shade, u_ink, u_up, u_down), per theme.
 * Light values are the v3 (Grain) uniforms from design.pen; dark values follow the dark tokens
 * (canvas #121211, ink #EDECE8, sage #8DB89A, clay #E0937A). Re-check them once the
 * "v3 Dark (Desktop)" page is final.
 */
export const FIELD_PALETTE = {
  light: { u_light: "#E9E7E2", u_shade: "#CBC8C0", u_ink: "#161615", u_up: "#4E7A5D", u_down: "#B5654A" },
  dark: { u_light: "#262623", u_shade: "#141413", u_ink: "#EDECE8", u_up: "#8DB89A", u_down: "#E0937A" },
} as const satisfies Record<ThemeName, Record<string, string>>;

/** Contour backgrounds (before-contour.glsl). */
export const CONTOUR_PALETTE = {
  light: { u_paper: "#ECEBE7", u_ink: "#161615", u_up: "#4E7A5D", u_down: "#B5654A" },
  dark: { u_paper: "#121211", u_ink: "#EDECE8", u_up: "#8DB89A", u_down: "#E0937A" },
} as const satisfies Record<ThemeName, Record<string, string>>;

/** Shown while the shader loads, or for good when WebGL is unavailable. */
export const FIELD_FALLBACK = {
  light: "linear-gradient(180deg, #E9E7E2 0%, #D9D6CF 100%)",
  dark: "linear-gradient(180deg, #23231F 0%, #151514 100%)",
} as const satisfies Record<ThemeName, string>;
