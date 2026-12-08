import type { BetView } from "@/lib/api/types";
import { level } from "@/lib/format";
import { chanceOverlay } from "../ui/Grain";
import { NEAR_LABEL, nearBadgeOf } from "@/lib/near-level";
import { floorOf, settledKind, targetOf } from "./bet-math";

/**
 * The 08 "Within 5% of a level" FILTER chip only (wider than the badges). The "Near target" /
 * "Near floor" badges use the 2 % rule of `@/lib/near-level` (betTagOf below).
 */
export const NEAR_LEVEL = 0.05;

/** Ink disc with the asset's serif initial (Asset Icon: 20/24 px, serif 12/14 on-ink). */
export function AssetDot({ symbol, size = 20 }: { symbol: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-ink font-display leading-none text-on-ink"
      style={{ width: size, height: size, fontSize: size >= 24 ? 14 : size <= 20 ? 12 : 13 }}
    >
      {symbol.slice(0, 1)}
    </span>
  );
}

/**
 * "$66 before $57?" in the display face (Inter in the app) with the ink-2 "before" and mono prices (Question frames). `tinted` colours
 * target sage and floor clay; `lead` prefixes the ticker ("SOL $66 before $57").
 */
export function BetQuestionText({
  bet,
  size,
  tracking,
  gap,
  tinted = false,
  lead,
  leadTone = "ink",
  question = true,
  className = "",
  lineHeight = 1.05,
}: {
  bet: Pick<BetView, "direction" | "upper" | "lower">;
  size: number;
  tracking: number;
  gap: number;
  tinted?: boolean;
  lead?: string;
  leadTone?: "ink" | "ink-2" | "ink-3";
  question?: boolean;
  className?: string;
  lineHeight?: number;
}) {
  const t = level(targetOf(bet));
  const f = level(floorOf(bet));
  const style = { fontSize: size, letterSpacing: tracking, lineHeight };
  return (
    <span className={`inline-flex flex-wrap items-end font-display ${className}`} style={{ ...style, columnGap: gap }}>
      {lead ? <span className={leadTone === "ink" ? "text-ink" : leadTone === "ink-2" ? "text-ink-2" : "text-ink-3"}>{lead}</span> : null}
      <span className={tinted ? "num text-up" : "num text-ink"}>{t}</span>
      <span className="before-word">before</span>
      <span className={tinted ? "text-down" : "text-ink"}>
        <span className="num">{f}</span>
        {question ? "?" : ""}
      </span>
    </span>
  );
}

/** Settled result pill (Result Pill): Won sage, Stopped clay (at the floor, gapped through too), Cashed out neutral. */
export function ResultPill({ bet }: { bet: BetView }) {
  const k = settledKind(bet);
  const [label, box, dot, text] =
    k === "won"
      ? ["Won", "bg-up-soft", "bg-up", "text-up-text"]
      : k === "lost"
        ? ["Stopped", "bg-down-soft", "bg-down", "text-down-text"]
        : k === "cashed"
          ? ["Cashed out", "bg-canvas", "bg-ink-3", "text-ink-2"]
          : [bet.status === "FAILED_OPEN" ? "Not placed" : "Reversed", "bg-canvas", "bg-ink-3", "text-ink-2"];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium leading-[15px] ${box} ${text}`}>
      <span aria-hidden="true" className={`size-[5px] rounded-full ${dot}`} />
      {label}
    </span>
  );
}

type TagTone = "up" | "down" | "neutral";
const STATUS_TAG: Partial<Record<BetView["status"], [string, TagTone]>> = {
  TRIGGER_STUCK: ["Target reached", "up"],
  LIQ_RISK: ["Check margin", "down"],
  MARKET_HALTED: ["Market paused", "neutral"],
  PENDING: ["Placing", "neutral"],
  PENDING_UNKNOWN: ["Confirming", "neutral"],
  QUOTED: ["Placing", "neutral"],
  LONG_OPEN: ["Long open", "neutral"],
};

/**
 * The tag a bet shows next to its meta, or null. "Near target" / "Near floor" follow the one 2 % rule
 * on the live price (`nearBadgeOf`, `@/lib/near-level`).
 */
export function betTagOf(bet: Pick<BetView, "status" | "direction" | "upper" | "lower" | "mark">): [string, TagTone] | null {
  const fixed = STATUS_TAG[bet.status];
  if (fixed) return fixed;
  const near = nearBadgeOf(bet);
  return near ? [NEAR_LABEL[near], near === "target" ? "up" : "down"] : null;
}

/** Small tag next to the bet meta ("Near target", "Near floor", status words). */
export function BetTag({ bet }: { bet: BetView }) {
  const m = betTagOf(bet);
  if (!m) return null;
  const tone = m[1] === "up" ? "bg-up-soft text-up-text" : m[1] === "down" ? "bg-down-soft text-down-text" : "bg-ink-a1 text-ink-2";
  return <span className={`whitespace-nowrap rounded-full px-2 py-[3px] text-[12px] leading-[15px] ${tone}`}>{m[0]}</span>;
}

/** Pill switch (Alert Toggle): 30×18, sage when on. */
export function Toggle({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={`relative inline-block h-[18px] w-[30px] shrink-0 rounded-[9px] transition-colors ${on ? "bg-up" : "bg-line-2"}`}>
      <span className={`absolute top-0.5 size-3.5 rounded-full bg-on-night shadow-sm transition-[left] ${on ? "left-[14px]" : "left-0.5"}`} />
    </span>
  );
}

/**
 * "Example data" marker for the development preview (`?mock=1`): a small fixed pill on desktop, so it
 * labels every example number without pushing the layout away from the mockup's spacing. On phones it
 * sits in the flow at the top of the page: floating there it would cover cards and Cash out buttons.
 */
export function ExampleBadge({ text = "Example data for design review, not real positions" }: { text?: string }) {
  return (
    <p
      role="note"
      className="pointer-events-none mx-auto w-fit max-w-full truncate rounded-full border border-dashed border-line-2 bg-glass px-3 py-1 text-[12px] leading-[15px] text-ink-2 backdrop-blur-md md:fixed md:left-1/2 md:top-[72px] md:z-30 md:mx-0 md:max-w-[calc(100vw-32px)] md:-translate-x-1/2"
    >
      {text}
    </p>
  );
}

/** Both payout amounts load together from the engine quote: never a guessed "−$10" in the meantime. */
export function AmountsLoading({ className = "" }: { className?: string }) {
  return (
    <span role="status" aria-label="Loading the payout amounts" className={`inline-flex items-center gap-2 ${className}`}>
      <span aria-hidden="true" className="h-3 w-[86px] animate-pulse rounded-[4px] bg-ink-a1" />
      <span aria-hidden="true" className="h-3 w-[78px] animate-pulse rounded-[4px] bg-ink-a1" />
    </span>
  );
}

/**
 * Stand-ins painted under a grain canvas until its first frame (WebGL warm-up takes a second or two
 * with many canvases on the page): the `.grain` box shows `--grain-pl` / `--grain-pd` as its
 * background. A tug bar gets its two-tone chance split, so it never opens as an empty box.
 */
export function tugPoster(chance: number, angle = 90): React.CSSProperties {
  const g = chanceOverlay(chance, angle, "thumb");
  return { "--grain-pl": g, "--grain-pd": g } as React.CSSProperties;
}
/** A still of a fixed fill (public/art/bets), e.g. the settle thumbs. */
export function stillPoster(name: string): React.CSSProperties {
  return { "--grain-pl": `url("/art/bets/${name}-light.webp")`, "--grain-pd": `url("/art/bets/${name}-dark.webp")` } as React.CSSProperties;
}
