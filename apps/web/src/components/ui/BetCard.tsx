import type { ReactNode } from "react";
import { LiveDot } from "./Badges";
import { Nums } from "./Nums";

/*
 * Bet Card (design.pen kh56F) as presentational parts. Screens fill them with live data:
 *
 *   <BetCard>                                   380 wide glass card, 16 px radius, float shadow
 *     <BetCardHead symbol="SOL" price="$61.83" live />
 *     <BetCardBody>                             padding 20/18/18, gap 20
 *       <BetQuestion eyebrow="Will SOL hit" target="$70" floor="$58" />
 *       <RangeTrack floor={58} target={70} now={61.83} floorLabel="$58  −6.2%" … />
 *       <StatRow>
 *         <Stat label="Chance" value="31.9%" figure="serif" />     Newsreader 26
 *         <Stat label="Stake" value="$10" />                       Inter 20/500
 *         <Stat label="If right" value="$31.33" tone="up" />
 *         <Stat label="If wrong" value="−$10.00" tone="down" />    engine amount when wrong (live)
 *       </StatRow>
 *       <Button block>Bet $10 on $70 first</Button>
 *       <WhyChanceButton chance={0.319} onClick={openExplainer} />  (replaces the old mono CardNote)
 *     </BetCardBody>
 *   </BetCard>
 */

export function BetCard({ children, className = "", as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "section" | "article" }) {
  return <Tag className={`float-card flex flex-col ${className}`}>{children}</Tag>;
}

/** Round ink badge with the asset's initial (Newsreader), 22 px by default. */
export function AssetMark({ symbol, size = 22 }: { symbol: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-ink font-display leading-none text-on-ink"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.59) }}
    >
      {symbol.slice(0, 1)}
    </span>
  );
}

/** "● Live" — 6 px sage dot + Inter 12 ink-2. */
export function LiveLabel({ children = "Live", className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] leading-[15px] text-ink-2 ${className}`}>
      <LiveDot />
      {children}
    </span>
  );
}

/** Card head: 14 × 18 padding, hairline below; asset mark + ticker (Inter 14/600) + price (Inter 14 ink-2), live at right. */
export function BetCardHead({ symbol, price, live = true, right }: { symbol: string; price?: ReactNode; live?: boolean; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-line px-[18px] py-[14px]">
      <span className="flex items-center gap-2">
        <AssetMark symbol={symbol} />
        <span className="text-[14px] font-semibold leading-[17px] text-ink">{symbol}</span>
        {price !== undefined ? <span className="num text-[14px] leading-[17px] text-ink-2">{price}</span> : null}
      </span>
      {right ?? (live ? <LiveLabel /> : null)}
    </div>
  );
}

export function BetCardBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-col gap-5 px-[18px] pb-[18px] pt-5 ${className}`}>{children}</div>;
}

/**
 * "Will SOL hit / $70 before $58?" — eyebrow Inter 13 ink-3, then the display line (default 42/1, −1 px;
 * Inter in the app, Newsreader under .type-landing): target in sage, "before" 400 ink-2, floor in
 * clay; the prices are `.fig` (mono in the app; untouched serif under .type-landing).
 */
export function BetQuestion({
  eyebrow,
  target,
  floor,
  size = 42,
  question = true,
  className = "",
}: {
  eyebrow?: ReactNode;
  target: ReactNode;
  floor: ReactNode;
  size?: number;
  question?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {eyebrow ? <span className="text-[13px] leading-4 text-ink-3">{eyebrow}</span> : null}
      <span className="font-display leading-none" style={{ fontSize: size, letterSpacing: `${-(size / 42).toFixed(3)}px` }}>
        <span className="fig text-up">{target}</span> <span className="before-word">before</span>{" "}
        <span className="text-down">
          <span className="fig">{floor}</span>
          {question ? "?" : ""}
        </span>
      </span>
    </div>
  );
}

/**
 * Range track: a 2 px line, clay from the floor to now and sage from now to the target, a 14 px
 * paper dot with an ink ring at now; mono 11 labels below (floor down-text · now ink-3 · target up-text).
 */
export function RangeTrack({
  floor,
  target,
  now,
  floorLabel,
  nowLabel,
  targetLabel,
  className = "",
}: {
  floor: number;
  target: number;
  now: number;
  floorLabel?: ReactNode;
  nowLabel?: ReactNode;
  targetLabel?: ReactNode;
  className?: string;
}) {
  const span = target - floor;
  const p = span > 0 ? Math.min(1, Math.max(0, (now - floor) / span)) : 0.5;
  const pct = `${(p * 100).toFixed(2)}%`;
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="relative h-[14px]" aria-hidden="true">
        <span className="absolute left-0 top-1/2 h-0.5 -translate-y-1/2 bg-down" style={{ width: pct }} />
        <span className="absolute right-0 top-1/2 h-0.5 -translate-y-1/2 bg-up" style={{ left: pct }} />
        <span
          className="absolute top-0 size-[14px] -translate-x-1/2 rounded-full border-[1.5px] border-ink bg-card transition-[left] duration-500 ease-out"
          style={{ left: pct }}
        />
      </div>
      {floorLabel || nowLabel || targetLabel ? (
        <div className="t-mono-xs flex justify-between">
          <span className="whitespace-pre text-down-text">{floorLabel}</span>
          <span className="text-ink-3">{nowLabel}</span>
          <span className="whitespace-pre text-up-text">{targetLabel}</span>
        </div>
      ) : null}
    </div>
  );
}

/** A row of stats between two hairlines, 14 px vertical padding; each stat fills equally. */
export function StatRow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex border-y border-line py-[14px] ${className}`}>{children}</div>;
}

/**
 * Stat: label Inter 13/500 ink-2, then the value — t-amount 20/500/1.3 (amounts: Stake, If right,
 * If wrong) or, with figure="serif", t-stat 26/1 (the Chance). Both are mono figures in the app and
 * Inter / Newsreader under .type-landing. Tone ink, or sage/clay.
 */
export function Stat({
  label,
  value,
  tone = "ink",
  figure = "sans",
  sub,
  className = "",
}: {
  label: ReactNode;
  value: ReactNode;
  tone?: "ink" | "up" | "down";
  figure?: "sans" | "serif";
  sub?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-1 flex-col gap-1 ${className}`}>
      <span className="t-stat-label">{label}</span>
      <span className={`${figure === "serif" ? "t-stat" : "t-amount"} ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{value}</span>
      {sub ? (
        <span className="text-[12px] leading-[15px] text-ink-3">
          <Nums>{sub}</Nums>
        </span>
      ) : null}
    </div>
  );
}

/** Small note under a card's button (Inter 12 ink-3, centred). The Bet Card now uses WhyChanceButton instead. */
export function CardNote({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-center text-[12px] leading-[15px] text-ink-3 ${className}`}>{children}</p>;
}
