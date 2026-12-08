interface SparklineProps {
  readonly values: readonly number[];
  readonly width?: number;
  readonly height?: number;
  /** Dashed level lines (target / floor), drawn when inside the range. */
  readonly levels?: { readonly upper: number; readonly lower: number };
  readonly className?: string;
  readonly label?: string;
}

/** Small mark-price line with soft area and a now-dot (design: phoenix-spark.js). */
/** Price range a sparkline plots (values + levels, 8% padding); y-fraction from top = (hi - p) / (hi - lo). */
export function sparkRange(values: readonly number[], levels?: { readonly upper: number; readonly lower: number }) {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (levels) {
    lo = Math.min(lo, levels.lower);
    hi = Math.max(hi, levels.upper);
  }
  const pad = (hi - lo) * 0.08 || 1;
  return { lo: lo - pad, hi: hi + pad };
}

export function Sparkline({ values, width = 160, height = 44, levels, className, label }: SparklineProps) {
  if (values.length < 2) return <div className={className} style={{ width, height }} />;
  const { lo, hi } = sparkRange(values, levels);
  const xEnd = width - 4;
  const y = (p: number) => ((hi - p) / (hi - lo)) * height;
  const pts = values.map((p, i) => [(i / (values.length - 1)) * xEnd, y(p)] as const);
  const d = `M${pts.map(([x, yy]) => `${x.toFixed(1)} ${yy.toFixed(1)}`).join(" L")}`;
  const last = pts[pts.length - 1] ?? [0, 0];
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      preserveAspectRatio="none"
    >
      {levels ? (
        <>
          <path d={`M0 ${y(levels.upper).toFixed(1)} H${width}`} stroke="var(--c-up)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <path d={`M0 ${y(levels.lower).toFixed(1)} H${width}`} stroke="var(--c-down)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        </>
      ) : null}
      <path d={`${d} L${xEnd.toFixed(1)} ${height} L0 ${height} Z`} fill="var(--c-ink-a1)" />
      <path d={d} fill="none" stroke="var(--c-ink)" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r="3" fill="var(--c-ink)" />
    </svg>
  );
}
