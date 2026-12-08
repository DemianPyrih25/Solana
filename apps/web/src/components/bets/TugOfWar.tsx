import { level, pct, price } from "@/lib/format";

interface TugOfWarProps {
  readonly upper: number;
  readonly lower: number;
  /** Live mark; null = unknown (the bar shows the levels only). */
  readonly mark: number | null;
  /** "up": the target is the upper level. */
  readonly direction: "up" | "down";
  /** Mark at entry (small tick on the track). */
  readonly entry?: number | null;
  readonly tick?: number;
  readonly className?: string;
}

/**
 * The tug-of-war bar (PLAN §5.2 F7): the lower level on the left, the upper on the right, the mark
 * as a dot. The stretch from the stop to the mark is filled: how far the price has come toward the
 * target ("62% of the way to $70", which is also the live chance from price distance). Identity is
 * carried by words (target / stop), not colour alone.
 */
export function TugOfWar({ upper, lower, mark, direction, entry = null, tick = 0.01, className = "" }: TugOfWarProps) {
  const span = upper - lower;
  const at = (x: number) => Math.min(1, Math.max(0, (x - lower) / span));
  const p = mark !== null && span > 0 ? at(mark) : null;
  const up = direction === "up";
  const target = up ? upper : lower;
  const stop = up ? lower : upper;
  // Share of the way from the stop to the target = live chance (§4.2).
  const toward = p === null ? null : up ? p : 1 - p;
  const fillLeft = p === null ? 0 : up ? 0 : p;
  const fillWidth = p === null ? 0 : up ? p : 1 - p;
  const dist = (lvl: number) => (mark === null ? null : { usd: Math.abs(lvl - mark), frac: Math.abs(lvl - mark) / mark });
  const dTarget = dist(target);
  const dStop = dist(stop);
  const left = up ? { role: "stop", lvl: lower, d: dStop } : { role: "target", lvl: lower, d: dTarget };
  const right = up ? { role: "target", lvl: upper, d: dTarget } : { role: "stop", lvl: upper, d: dStop };
  const label = toward === null ? `Waiting for the live price. Target ${level(target)}, stop ${level(stop)}.` : `${Math.round(toward * 100)}% of the way to ${level(target)}`;

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3 font-mono text-[11px]">
        <End side="left" {...left} tick={tick} />
        <End side="right" {...right} tick={tick} />
      </div>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={toward === null ? undefined : Math.round(toward * 1000) / 10}
        aria-valuetext={label}
        aria-label={`Progress toward ${level(target)}`}
        className="relative mt-2 h-2 rounded-full bg-ink-a1"
      >
        <span aria-hidden="true" className={`absolute inset-y-0 w-1 ${up ? "left-0 rounded-l-full bg-down" : "left-0 rounded-l-full bg-up"}`} />
        <span aria-hidden="true" className={`absolute inset-y-0 right-0 w-1 rounded-r-full ${up ? "bg-up" : "bg-down"}`} />
        {p !== null ? (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 rounded-full bg-up/45 transition-[left,width] duration-700 ease-out"
            style={{ left: `${fillLeft * 100}%`, width: `${fillWidth * 100}%` }}
          />
        ) : null}
        {entry !== null && span > 0 ? (
          <span aria-hidden="true" title={`Entry ${price(entry, tick)}`} className="absolute -top-1 h-4 w-px bg-ink-3" style={{ left: `${at(entry) * 100}%` }} />
        ) : null}
        {p !== null ? (
          <span
            aria-hidden="true"
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-card transition-[left] duration-700 ease-out"
            style={{ left: `${p * 100}%` }}
          />
        ) : null}
      </div>
      <p className="mt-2 flex flex-wrap justify-between gap-x-3 font-mono text-[11px] text-ink-3">
        <span className="text-ink-2">{label}</span>
        {mark !== null ? <span>now {price(mark, tick)}</span> : null}
      </p>
    </div>
  );
}

function End({ side, role, lvl, d, tick }: { side: "left" | "right"; role: string; lvl: number; d: { usd: number; frac: number } | null; tick: number }) {
  const tone = role === "target" ? "text-up" : "text-down";
  return (
    <span className={`flex flex-col ${side === "right" ? "items-end text-right" : ""}`}>
      <span>
        <span className={tone}>{role === "target" ? "Target" : "Stop"}</span> <span className="text-ink">{level(lvl)}</span>
      </span>
      {d ? (
        <span className="text-ink-3">
          {price(d.usd, tick)} away · {pct(d.frac)}
        </span>
      ) : null}
    </span>
  );
}
