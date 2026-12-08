"use client";

import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useResolvedTheme } from "@/lib/hooks/use-theme";
import { GRAIN_FILLS, type GrainFillName, type GrainShader } from "@/lib/grain-fills";
import { GRAIN_POSTERS } from "@/lib/grain-posters";
import type { UniformValue } from "../shader/glsl";
import { ShaderCanvas } from "../shader/ShaderCanvas";

type Uniforms = Readonly<Record<string, UniformValue>>;
const NONE: Uniforms = {};

/** Flat colour of each shader's paper, used under the canvas until the first frame. */
const PAPER: Record<GrainShader, { light: string; dark: string }> = {
  field: { light: "#E9E7E2", dark: "#1B1B19" },
  paths: { light: "#E9E7E2", dark: "#1B1B19" },
  depth: { light: "#E9E7E2", dark: "#1B1B19" },
  touch: { light: "#E9E7E2", dark: "#1B1B19" },
  tug: { light: "#E9E7E2", dark: "#1B1B19" },
  mark: { light: "#E9E7E2", dark: "#1B1B19" },
  contour: { light: "#ECEBE7", dark: "#1B1B19" },
  shimmer: { light: "#ECEBE7", dark: "#2D2D2A" },
  "two-tides": { light: "#E4E2DC", dark: "#1B1B19" },
  "dot-matrix": { light: "#F1F0EC", dark: "#1B1B19" },
  horizon: { light: "#ECEBE7", dark: "#1B1B19" },
};

function paperOf(shader: GrainShader, u: Uniforms, theme: "light" | "dark"): string {
  const v = u["u_light"] ?? u["u_paper"] ?? u["u_bg"];
  return typeof v === "string" ? v : PAPER[shader][theme];
}

interface CommonProps {
  /** Uniforms merged over the fill's (both themes): live values such as u_target, u_chance. */
  readonly uniforms?: Uniforms;
  /** Uniforms merged over the dark fill only. */
  readonly darkUniforms?: Uniforms;
  /**
   * Fill the nearest positioned ancestor (absolute, inset 0, behind content) instead of being a
   * box of its own. Use for section backgrounds: <section className="relative"><Grain layer …/>.
   */
  readonly layer?: boolean;
  /** Corner radius in px; default: the mockup node's radius. `0` for none. */
  readonly radius?: number;
  readonly paused?: boolean;
  /** Still-frame time (s): also where the clock starts. */
  readonly stillTime?: number;
  readonly fps?: number;
  /** Max device-pixel ratio (ShaderCanvas default 1.5). 1 keeps a tiny fill's 1 px strokes as heavy as in the mockup. */
  readonly maxDpr?: number;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly children?: ReactNode;
}

type GrainProps = CommonProps &
  (
    | { readonly fill: GrainFillName; readonly shader?: undefined; readonly light?: undefined; readonly dark?: undefined }
    | { readonly fill?: undefined; readonly shader: GrainShader; readonly light?: Uniforms; readonly dark?: Uniforms }
  );

/**
 * A grain shader fill from the mockup, exact in both themes.
 *
 *   <Grain fill="home.hero" layer />                       // section background
 *   <Grain fill="markets.featuredMarket" className="p-8">…</Grain>  // a box with content on top
 *   <Grain fill="bets.liveChanceBar" uniforms={{ u_chance: 0.42 }} /> // live data
 *   <Grain shader="field" light={{…}} dark={{…}} />        // ad-hoc
 *
 * The box is `isolation: isolate` with the canvas at z-index −1, so children paint above it
 * without extra wrappers. Under the canvas: the fill's poster still (when one was rendered, see
 * lib/grain-posters.ts) over its paper colour, both switched by CSS so dark mode never flashes.
 */
export function Grain(props: GrainProps) {
  const { uniforms, darkUniforms, layer = false, paused, stillTime, fps, maxDpr, className, style, children } = props;
  const theme = useResolvedTheme();
  const spec = props.fill ? GRAIN_FILLS[props.fill] : null;
  const shader: GrainShader = spec ? spec.shader : (props.shader as GrainShader);
  const baseLight: Uniforms = spec ? spec.light : (props.light ?? NONE);
  const baseDark: Uniforms = spec ? spec.dark : (props.dark ?? props.light ?? NONE);
  const radius = props.radius ?? (spec && typeof spec.radius === "number" ? spec.radius : 0);

  const merged = useMemo<Uniforms>(
    () => (theme === "dark" ? { ...baseDark, ...uniforms, ...darkUniforms } : { ...baseLight, ...uniforms }),
    [theme, baseLight, baseDark, uniforms, darkUniforms],
  );

  const posters = props.fill ? GRAIN_POSTERS[props.fill] : undefined;
  const vars = {
    "--grain-l": paperOf(shader, baseLight, "light"),
    "--grain-d": paperOf(shader, baseDark, "dark"),
    ...(posters?.light ? { "--grain-pl": `url("${posters.light}")` } : {}),
    ...(posters?.dark ? { "--grain-pd": `url("${posters.dark}")` } : {}),
  } as CSSProperties;

  return (
    <div
      className={`grain ${layer ? "grain-layer" : ""} ${className ?? ""}`}
      style={{ ...vars, ...(radius ? { borderRadius: radius > 500 ? 9999 : radius } : {}), ...style }}
    >
      <ShaderCanvas
        src={`/shaders/before-${shader}.glsl`}
        uniforms={merged}
        className="grain-canvas"
        {...(paused !== undefined ? { paused } : {})}
        {...(stillTime !== undefined ? { stillTime } : {})}
        {...(fps !== undefined ? { fps } : {})}
        {...(maxDpr !== undefined ? { maxDpr } : {})}
      />
      {children}
    </div>
  );
}

/**
 * CSS for the mockup's two-tone chance overlay on tug bars ("Live Chance Bar", "Settle Thumb"):
 * sage over the first `chance` of the bar, clay over the rest. `angle` as in the mockup
 * (270 = horizontal bar, sage on the right; 180 = top → bottom).
 */
export function chanceOverlay(chance: number, angle = 270, strength: "bar" | "thumb" | "art" = "bar"): string {
  const p = Math.round(Math.min(1, Math.max(0, chance)) * 1000) / 10;
  const [a, b] = strength === "bar" ? [45, 40] : strength === "thumb" ? [35, 28] : [28, 24];
  return `linear-gradient(${angle}deg, color-mix(in srgb, var(--c-up) ${a}%, transparent) 0% ${p}%, color-mix(in srgb, var(--c-down) ${b}%, transparent) ${p}% 100%)`;
}
