import { themes, type ThemeName } from "@/lib/theme";
import { rgba } from "../../charts/chart-utils";

/** The tokens the canvas needs, as canvas-safe rgba() strings. */
export interface ChartColors {
  readonly ink: string;
  readonly ink2: string;
  readonly ink3: string;
  readonly card: string;
  readonly inkA1: string;
  readonly inkA2: string;
  readonly up: string;
  readonly down: string;
  /** Area fill under the phone chart's line. */
  readonly areaTop: string;
  readonly areaBottom: string;
}

const KEYS = { ink: "ink", ink2: "ink-2", ink3: "ink-3", card: "card", inkA1: "ink-a1", inkA2: "ink-a2", up: "up", down: "down" } as const;

/** A `#RGB(A)`/`#RRGGBB(AA)` token as rgba(); anything else (already rgb(), a name) as is. */
export function canvasColor(value: string): string {
  const v = value.trim();
  if (!v.startsWith("#")) return v;
  const h = v.slice(1);
  const full = h.length === 3 || h.length === 4 ? [...h].map((c) => c + c).join("") : h;
  return rgba(`#${full}`);
}

/**
 * Reads the chart colours from the live CSS tokens (`--c-*` on <html>), so the canvas follows the
 * theme exactly as the page does (including the theme wave: called synchronously in the commit).
 * Falls back to lib/theme.ts when a token is missing (SSR, tests).
 */
export function readChartColors(theme: ThemeName): ChartColors {
  const style = typeof document === "undefined" ? null : getComputedStyle(document.documentElement);
  const pick = (k: keyof typeof KEYS) => {
    const name = KEYS[k];
    const css = style?.getPropertyValue(`--c-${name}`).trim();
    return canvasColor(css || themes[theme][name]);
  };
  const ink = pick("ink");
  const inkHex = style?.getPropertyValue("--c-ink").trim() || themes[theme].ink;
  return {
    ink,
    ink2: pick("ink2"),
    ink3: pick("ink3"),
    card: pick("card"),
    inkA1: pick("inkA1"),
    inkA2: pick("inkA2"),
    up: pick("up"),
    down: pick("down"),
    areaTop: inkHex.startsWith("#") ? rgba(inkHex.slice(0, 7), theme === "dark" ? 0.12 : 0.07) : "transparent",
    areaBottom: inkHex.startsWith("#") ? rgba(inkHex.slice(0, 7), 0) : "transparent",
  };
}

/** The mono font stack for the canvas (axes, crosshair labels): the app's Geist Mono. */
export function monoFontFamily(): string {
  if (typeof document === "undefined") return "ui-monospace, monospace";
  const geist = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim();
  return `${geist ? `${geist}, ` : ""}ui-monospace, SFMono-Regular, Menlo, monospace`;
}
