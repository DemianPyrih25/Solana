import type { HTMLAttributes, ReactNode } from "react";
import { LiveDot } from "./Badges";
import { Nums } from "./Nums";
import { GripVertical } from "./icons";

/** Glass live chip on charts: "● SOL $61.83 · live price" (Inter 12 ink, 6 px radius). */
export function LiveChip({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span className={`live-chip ${className}`}>
      <LiveDot />
      <span>
        <Nums>{children}</Nums>
      </span>
    </span>
  );
}

/**
 * Level handle pinned to a chart's left edge: "⋮⋮ TARGET  $70.00  +13.2%" on solid sage, or FLOOR
 * on clay (mono 11/500, +0.5 px, 6 px radius, handle shadow). Pass `onPointerDown` etc. to drag.
 */
export function LevelHandle({
  level,
  children,
  className = "",
  ...rest
}: { level: "target" | "floor"; children: ReactNode; className?: string } & Omit<HTMLAttributes<HTMLSpanElement>, "children" | "className">) {
  return (
    <span data-level={level} className={`level-handle ${className}`} {...rest}>
      <GripVertical size={14} />
      {children}
    </span>
  );
}

/** Pill-shaped section kicker, e.g. the footer status chip. */
export function StatusChip({ label, sub, className = "" }: { label: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border border-line bg-raised px-3 py-1.5 ${className}`}>
      <span className="inline-flex size-3.5 items-center justify-center rounded-full bg-up-soft">
        <span className="size-1.5 rounded-full bg-up" />
      </span>
      <span className="text-[12px] font-medium leading-[15px] text-ink-2">{label}</span>
      {sub ? <span className="text-[12px] leading-[15px] text-ink-3">{sub}</span> : null}
    </span>
  );
}
