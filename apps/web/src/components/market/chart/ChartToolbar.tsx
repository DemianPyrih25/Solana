"use client";

import { RotateCcw } from "../../ui/icons";

export type ChartStyle = "line" | "candles";

const STYLES: readonly { id: ChartStyle; label: string }[] = [
  { id: "line", label: "Line" },
  { id: "candles", label: "Candles" },
];

/**
 * The chart's own controls: "Reset view" (only after the user panned, zoomed or rescaled) and the
 * line/candles toggle, styled like the timeframe toggle beside the price (05 "Timeframe Toggle").
 */
export function ChartToolbar({
  style,
  onStyle,
  viewChanged,
  onReset,
  compact = false,
}: {
  style: ChartStyle;
  onStyle: (s: ChartStyle) => void;
  viewChanged: boolean;
  onReset: () => void;
  compact?: boolean;
}) {
  const h = compact ? "h-[22px] text-[11px] leading-[14px] px-2" : "h-[27px] text-[12px] leading-[15px] px-[11px]";
  return (
    <div className="pointer-events-auto flex items-center gap-2">
      {viewChanged ? (
        <button
          type="button"
          onClick={onReset}
          title="Fit the price, your target and your floor again"
          className={`flex items-center gap-1.5 rounded-field border border-line bg-card text-ink-2 transition-colors hover:text-ink ${compact ? "h-[28px] px-2 text-[11px] leading-[14px]" : "h-[35px] px-3 text-[12px] leading-[15px]"}`}
        >
          <RotateCcw size={compact ? 12 : 13} />
          Reset view
        </button>
      ) : null}
      <div role="radiogroup" aria-label="Chart style" className="flex gap-0.5 rounded-field border border-line bg-card p-[2px]">
        {STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={style === s.id}
            onClick={() => onStyle(s.id)}
            className={`rounded-[7px] transition-colors ${h} ${style === s.id ? "bg-ink text-on-ink" : "text-ink-2 hover:bg-ink-a1"}`}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
