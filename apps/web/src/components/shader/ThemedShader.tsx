"use client";

import { useMemo } from "react";
import { useResolvedTheme } from "@/lib/hooks/use-theme";
import type { UniformValue } from "./glsl";
import { CONTOUR_PALETTE, FIELD_FALLBACK, FIELD_PALETTE } from "./palette";
import { ShaderCanvas, type ShaderCanvasProps } from "./ShaderCanvas";

export type ShaderName = "field" | "paths" | "depth" | "touch" | "tug" | "mark" | "contour" | "shimmer";

interface ThemedShaderProps extends Omit<ShaderCanvasProps, "src" | "fallback"> {
  readonly name: ShaderName;
}

/** <ShaderCanvas> for one of the design's shaders, colored for the current light/dark theme. */
export function ThemedShader({ name, uniforms, ...rest }: ThemedShaderProps) {
  const theme = useResolvedTheme();
  const merged = useMemo<Record<string, UniformValue>>(
    () => ({ ...(name === "contour" ? CONTOUR_PALETTE[theme] : FIELD_PALETTE[theme]), ...uniforms }),
    [name, theme, uniforms],
  );
  return <ShaderCanvas src={`/shaders/before-${name}.glsl`} uniforms={merged} fallback={FIELD_FALLBACK[theme]} {...rest} />;
}
