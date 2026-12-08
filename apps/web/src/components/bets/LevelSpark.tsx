"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The mockup's "Spark 48h + levels" (scripts/phoenix-spark.js): the last 48 hourly Phoenix mark
 * closes as a thin ink line over a grey area fill, a dot at now, and the target (sage) and floor (clay)
 * as 3-3 dashed hairlines. Drawn in real pixels, crisp (no texture on the line).
 */
export function LevelSpark({
  values,
  target,
  floor,
  height,
  lineWidth = 1.3,
  area = true,
  tone = "ink",
  className = "",
  label,
  belowRoom = 0,
  endDot,
}: {
  values: readonly number[];
  target: number;
  floor: number;
  height: number;
  lineWidth?: number;
  area?: boolean;
  /** Line colour: ink (08) or ink-2 (14 suggestion cards). */
  tone?: "ink" | "ink-2";
  className?: string;
  label?: string;
  /** Extra room under the lower level, as a share of the price range (08: the grey area runs on below the floor). */
  belowRoom?: number;
  /** The end dot's colour and radius (default: the line colour, r 3), e.g. sage / clay on the level a settled bet touched. */
  endDot?: { color: string; r?: number };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const s = values.filter((v) => Number.isFinite(v));
  let body = null;
  if (w > 0 && s.length >= 2) {
    let lo = Math.min(...s, Math.min(target, floor));
    let hi = Math.max(...s, Math.max(target, floor));
    const pad = (hi - lo) * 0.08 || 1;
    lo -= pad + (hi - lo) * belowRoom;
    hi += pad;
    const H = height;
    const y = (p: number) => ((hi - p) / (hi - lo)) * H;
    const xEnd = w - 5;
    const pts = s.map((p, i) => [(i / (s.length - 1)) * xEnd, y(p)] as const);
    const d = "M" + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L");
    const last = pts[pts.length - 1] ?? [0, 0];
    // 08 spark: a grey area under the price line, down to the base (the levels are drawn over it).
    const areaD = `${d} L${xEnd.toFixed(1)} ${H} L0 ${H} Z`;
    const stroke = tone === "ink" ? "var(--c-ink)" : "var(--c-ink-2)";
    body = (
      <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} className="block overflow-visible">
        {area ? <path d={areaD} fill="var(--c-ink-a1)" /> : null}
        <line x1={0} x2={w} y1={y(target)} y2={y(target)} stroke="var(--c-up)" strokeWidth={1} strokeDasharray="3 3" />
        <line x1={0} x2={w} y1={y(floor)} y2={y(floor)} stroke="var(--c-down)" strokeWidth={1} strokeDasharray="3 3" />
        <path d={d} fill="none" stroke={stroke} strokeWidth={lineWidth} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={last[0]} cy={last[1]} r={endDot?.r ?? 3} fill={endDot?.color ?? stroke} />
      </svg>
    );
  }
  return (
    <div ref={ref} className={className} style={{ height }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {body}
    </div>
  );
}
