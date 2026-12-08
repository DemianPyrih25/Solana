/**
 * Design tokens mirrored from design.pen variables `c-*` (theme axis `mode`: light | dark),
 * re-read 2026-12-07 (after the daily-use typography pass) with GetVariables(): light is "Before — Design v3 (Grain)", dark is
 * "Before — Design v3 Dark (Desktop)". `shadows` are the effect values the mockup repeats.
 *
 * app/globals.css mirrors these as CSS custom properties; this module is for places that need
 * raw values (WebGL shader uniforms, OG images). Keys are the .pen names without the `c-` prefix.
 */
export const themes = {
  light: {
    canvas: "#ECEBE7",
    card: "#FBFBF9",
    white: "#FFFFFF",
    ink: "#161615",
    "ink-2": "#5E5D58",
    "ink-3": "#6B6A64",
    line: "#16161517",
    "line-2": "#1616152B",
    night: "#151514",
    "night-2": "#1E1E1C",
    "night-3": "#2A2A27",
    "on-night": "#EDECE8",
    "on-night-2": "#A6A49D",
    "night-line": "#EDECE81A",
    up: "#4E7A5D",
    "up-soft": "#4E7A5D1F",
    down: "#B5654A",
    "down-soft": "#B5654A1F",
    "up-night": "#8DB89A",
    "down-night": "#E0937A",
    "on-ink": "#F4F3EF",
    "on-ink-2": "#F4F3EFB3",
    glass: "#FBFBF9E6",
    "glass-2": "#FBFBF9CC",
    "ink-a1": "#1616150F",
    "ink-a2": "#16161526",
    "ink-a3": "#16161566",
    shade: "#D9D6CC",
    /** Sage / clay for text under 18 px (contrast ≥ 4.5:1 on canvas and card). */
    "up-text": "#45705A",
    "down-text": "#9E543A",
  },
  dark: {
    canvas: "#121211",
    card: "#1A1A18",
    white: "#232321",
    ink: "#EDECE8",
    "ink-2": "#A6A49D",
    "ink-3": "#9A9892",
    line: "#EDECE81A",
    "line-2": "#EDECE82E",
    night: "#1D1D1B",
    "night-2": "#252523",
    "night-3": "#30302D",
    "on-night": "#EDECE8",
    "on-night-2": "#A6A49D",
    "night-line": "#EDECE81A",
    up: "#8DB89A",
    "up-soft": "#8DB89A24",
    down: "#E0937A",
    "down-soft": "#E0937A24",
    "up-night": "#8DB89A",
    "down-night": "#E0937A",
    "on-ink": "#121211",
    "on-ink-2": "#121211B3",
    glass: "#1C1C1AE6",
    "glass-2": "#1C1C1ACC",
    "ink-a1": "#EDECE80F",
    "ink-a2": "#EDECE826",
    "ink-a3": "#EDECE866",
    shade: "#2E2E2B",
    "up-text": "#8DB89A",
    "down-text": "#E0937A",
  },
} as const;

/** Drop shadows used in the mockup (design.pen effects), per theme. CSS: --sh-<name>. */
export const shadows = {
  light: {
    /** Floating bet card / blink preview card (with backdrop blur 24). */
    float: "0 24px 56px #1616152E",
    /** Level pills on charts (Target / Floor / Now). */
    pill: "0 6px 18px #1616152E",
    /** Draggable level handles. */
    handle: "0 4px 12px #16161526",
    /** Glossary tooltip. */
    tooltip: "0 10px 28px var(--c-shade)",
    /** Chart crosshair tooltip. */
    crosshair: "0 6px 18px var(--c-shade)",
    /** Active segment in a segmented control. */
    segment: "0 1px 3px #16161514",
    /** Active filter tab. */
    tab: "0 1px 3px var(--c-ink-a2)",
    /** Cash-out popover. */
    popover: "0 18px 48px #1616152E",
    /** Confirm modal. */
    modal: "0 30px 80px #15151459",
    /** Blink preview. */
    preview: "0 16px 40px #15151459",
    /** Mobile bottom sheets. */
    sheet: "0 -10px 40px #15151440",
    /** Share card (OG) on the home page. */
    share: "0 24px 60px var(--c-shade)",
    /** Mobile floating tab bar (with backdrop blur 20). */
    tabbar: "0 10px 30px #1616151F",
    /** Loader chip. */
    chip: "0 6px 18px #1616150F",
  },
  dark: {
    float: "0 24px 56px #00000073",
    pill: "0 6px 18px #00000066",
    handle: "0 4px 12px #00000073",
    tooltip: "0 10px 28px var(--c-shade)",
    crosshair: "0 6px 18px var(--c-shade)",
    segment: "0 1px 3px #00000040",
    tab: "0 1px 3px var(--c-ink-a2)",
    popover: "0 18px 48px #00000073",
    modal: "0 30px 80px #00000080",
    preview: "0 16px 40px #00000080",
    sheet: "0 -10px 40px #00000080",
    share: "0 24px 60px var(--c-shade)",
    tabbar: "0 10px 30px #00000066",
    chip: "0 6px 18px #00000040",
  },
} as const;

export type ThemeName = keyof typeof themes;
export type ThemeToken = keyof (typeof themes)["light"];

/** CSS block of custom properties (`--c-<token>`) for one theme. Used to generate globals.css. */
export function cssVariables(name: ThemeName): string {
  return Object.entries(themes[name])
    .map(([token, value]) => `  --c-${token}: ${value};`)
    .join("\n");
}
