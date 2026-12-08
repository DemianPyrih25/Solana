"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import type { UniformValue } from "./glsl";
import { shaderPool } from "./pool";

export interface ShaderCanvasProps {
  /** URL of a GLSL ES 1.00 fragment shader, e.g. "/shaders/before-field.glsl". */
  readonly src: string;
  /** Uniform overrides by name; unknown names are ignored, missing ones use the @default. */
  readonly uniforms?: Readonly<Record<string, UniformValue>>;
  /** Seconds used for the still frame when motion is reduced (and the first frame). */
  readonly stillTime?: number;
  /** Max device-pixel ratio to render at (cost grows with its square). Default 1.5. */
  readonly maxDpr?: number;
  /** Frames per second while animating. Default 30 (the grain fields drift slowly). */
  readonly fps?: number;
  /** Stop animating (keeps the last frame). */
  readonly paused?: boolean;
  /** CSS background shown until the first frame and when WebGL is unavailable. */
  readonly fallback?: string;
  /** Image URL (a rendered still of this fill) shown under the canvas until the first frame. */
  readonly poster?: string;
  readonly className?: string;
  readonly style?: CSSProperties;
}

/**
 * Renders one of the design's fragment shaders behind content. Supplies u_resolution (device
 * pixels) and u_time (seconds). All instances share one WebGL context (./pool.ts): they pause
 * while offscreen or in a hidden tab, and draw a single still frame when the user prefers
 * reduced motion. Decorative: hidden from assistive tech.
 */
export function ShaderCanvas({
  src,
  uniforms,
  stillTime = 6,
  maxDpr = 1.5,
  fps = 30,
  paused = false,
  fallback,
  poster,
  className,
  style,
}: ShaderCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const animate = !reduced && !paused;
  const latest = useRef({ src, uniforms, stillTime, animate, maxDpr, fps });

  // Effects run in order: this keeps `latest` fresh for the one-time registration below.
  useEffect(() => {
    latest.current = { src, uniforms, stillTime, animate, maxDpr, fps };
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pool = shaderPool();
    pool.register({ canvas, ...latest.current, onStatus: (ok) => setStatus(ok ? "ready" : "failed") });
    return () => pool.unregister(canvas);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) shaderPool().update(canvas, { src, uniforms, stillTime, animate, maxDpr, fps });
  }, [src, uniforms, stillTime, animate, maxDpr, fps]);

  const background = [poster ? `url("${poster}") center / cover no-repeat` : null, fallback].filter(Boolean).join(", ");
  return (
    <div aria-hidden="true" className={className} style={{ background: background || undefined, ...style }}>
      <canvas
        ref={canvasRef}
        className="block size-full transition-opacity duration-500"
        style={{ opacity: status === "ready" ? 1 : 0 }}
      />
    </div>
  );
}
