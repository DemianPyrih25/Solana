"use client";

import { useSyncExternalStore } from "react";
import { Grain } from "@/components/ui/Grain";
import { posterVars } from "./posters";

/** The shader pool renders at min(devicePixelRatio, 1.5) (ShaderCanvas maxDpr default). */
const MAX_DPR = 1.5;
const subscribe = (cb: () => void) => {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
};
const dprNow = () => Math.min(window.devicePixelRatio || 1, MAX_DPR);

/**
 * "Podium Image" (pLKA5): the dot-matrix walk of the weekly podium band. The shader's u_cell is
 * in device pixels, so it is scaled by the render DPR to keep the mockup's 9 CSS px grid on every
 * screen and zoom level (it used to jump between 6 px and coarse 18 px dots).
 */
export function PodiumImage({ className = "" }: { className?: string }) {
  const dpr = useSyncExternalStore(subscribe, dprNow, () => 1);
  return <Grain fill="leaderboard.podiumImage" className={className} style={posterVars("leaderboard.podiumImage")} uniforms={{ u_cell: 9 * dpr }} />;
}
