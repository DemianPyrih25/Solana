"use client";

import type { ButtonHTMLAttributes, CSSProperties } from "react";
import { pct } from "@/lib/format";
import { Grain } from "./Grain";
import { Nums } from "./Nums";
import { TextArrow } from "./icons";

/**
 * Static first frame of the thumbnail (an SVG still under the live canvas, via the grain box's
 * poster variables), so the chip is never an empty square while the shader compiles: the same
 * picture as ui.whyThumb, paths fanning from the price to the sage target and clay floor lines,
 * about `chance` of them ending on the target. Deterministic, so server and client match.
 */
function thumbSvg(chance: number, dark: boolean): string {
  const W = 52;
  const H = 36;
  const top = 7.9; // u_target 0.78
  const bottom = 30.2; // u_floor 0.16
  const c = Math.min(0.97, Math.max(0.03, Number.isFinite(chance) ? chance : 0.5));
  const y0 = bottom - (bottom - top) * c;
  const x0 = 5.2; // u_nowX 0.1
  const n = 14;
  const hits = Math.round(c * n);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const [paper, shade, ink, up, down] = dark ? ["#1B1B19", "#101010", "#EDECE8", "#8DB89A", "#E0937A"] : ["#E9E7E2", "#CBC8C0", "#161615", "#4E7A5D", "#B5654A"];
  const ySplit = top + c * (bottom - top);
  const paths: string[] = [];
  for (let i = 0; i < n; i++) {
    const toTop = i < hits;
    const end = toTop ? top : bottom;
    const xEnd = x0 + 10 + ((i * 37) % 33);
    let d = `M${x0} ${y0.toFixed(1)}`;
    const steps = 7;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const wobble = k === steps ? 0 : rnd() * 4.5 * Math.sin(Math.PI * t);
      d += `L${(x0 + (xEnd - x0) * t).toFixed(1)} ${(y0 + (end - y0) * t + wobble).toFixed(1)}`;
    }
    paths.push(`<path stroke='${toTop ? up : down}' d='${d}'/>`);
  }
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${W} ${H}'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${paper}'/><stop offset='1' stop-color='${shade}'/></linearGradient></defs>` +
    `<rect width='${W}' height='${H}' fill='url(#g)'/>` +
    `<path d='M0 ${top}H${W}' stroke='${up}' stroke-width='1.4'/><path d='M0 ${bottom}H${W}' stroke='${down}' stroke-width='1.4'/>` +
    `<g fill='none' stroke-opacity='0.5' stroke-width='0.7' stroke-linejoin='round'>${paths.join("")}</g>` +
    // The shader's split bar 22 px from the right: sage over the chance, clay under it, ink tick between.
    `<path d='M30 ${top}V${ySplit.toFixed(1)}' stroke='${up}' stroke-width='1.6'/><path d='M30 ${ySplit.toFixed(1)}V${bottom}' stroke='${down}' stroke-width='1.6'/>` +
    `<path d='M25 ${ySplit.toFixed(1)}H35' stroke='${ink}' stroke-opacity='0.75' stroke-width='1'/>` +
    `<circle cx='${x0}' cy='${y0.toFixed(1)}' r='1.6' fill='${ink}'/>` +
    `</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function thumbPoster(chance: number): CSSProperties {
  const p = Math.round(chance * 200) / 200; // 0.5 % steps: a handful of distinct stills
  return { "--grain-pl": thumbSvg(p, false), "--grain-pd": thumbSvg(p, true) } as CSSProperties;
}

/**
 * Why Chance Button (design.pen r5nXy; focus-ring example Lpwks): the entry point to the
 * "Why X%?" explainer (17 Why modal on desktop, M11 Why sheet on phones). 44 px tall, card fill,
 * 12 px radius, line-2 hairline, padding 4/14/4/4, 10 px gap: a 52 × 36 path-fan thumbnail
 * (before-paths shader, 8 px radius, hairline) and "Why 31.9%? →" in Inter 13/500 ink.
 * Pass the live chance; it drives both the label and the thumbnail's sage/clay split.
 * Used on: Bet Card (home hero, 03d, onboarding), 05 ticket, 04 featured market, 09 "Why 53.7% now?".
 */
export function WhyChanceButton({
  chance,
  label,
  className = "",
  ...rest
}: {
  /** 0–1. */
  chance: number;
  /** Override the text, e.g. `Why ${x} now?` on the bet detail. Defaults to "Why 31.9%? →". */
  label?: string;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  const text = label ?? `Why ${pct(chance)}?`;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      {...rest}
      className={`group inline-flex h-11 shrink-0 items-center gap-2.5 self-start rounded-btn border border-line-2 bg-card py-1 pl-1 pr-3.5 text-left transition-colors duration-150 hover:border-ink hover:bg-raised ${className}`}
    >
      <Grain
        fill="ui.whyThumb"
        uniforms={{ u_chance: chance }}
        className="h-9 w-[52px] shrink-0 border border-line"
        fps={24}
        maxDpr={1}
        style={thumbPoster(chance)}
      />
      <span className="num-copy text-[13px] font-medium leading-4 text-ink">
        <Nums>{text}</Nums> <TextArrow className="transition-transform duration-150 group-hover:translate-x-0.5" />
      </span>
    </button>
  );
}
