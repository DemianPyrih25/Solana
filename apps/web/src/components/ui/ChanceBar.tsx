import { pct } from "@/lib/format";

interface ChanceBarProps {
  /** Chance the first-named price wins (0..1). */
  readonly chance: number;
  readonly className?: string;
  /** Show a dot instead of a tick (tug-of-war style). */
  readonly dot?: boolean;
  readonly label?: string;
}

/** Sage (target first) vs clay (floor first) split with a marker — the "tug" bar, in CSS. */
export function ChanceBar({ chance, className = "", dot = false, label }: ChanceBarProps) {
  const p = Number.isFinite(chance) ? Math.min(1, Math.max(0, chance)) : 0.5;
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p * 1000) / 10}
      aria-valuetext={label ?? `${pct(p)} chance`}
      className={`relative h-2 rounded-full ${className}`}
      style={{
        background: `linear-gradient(90deg, color-mix(in srgb, var(--c-up) 38%, var(--c-card)) 0 ${p * 100}%, color-mix(in srgb, var(--c-down) 34%, var(--c-card)) ${p * 100}% 100%)`,
      }}
    >
      {dot ? (
        <span className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-card" style={{ left: `${p * 100}%` }} />
      ) : (
        <span className="absolute -top-0.5 h-3 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: `${p * 100}%` }} />
      )}
    </div>
  );
}
