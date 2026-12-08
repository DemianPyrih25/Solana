"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { BetView } from "@/lib/api/types";
import { isDemoId } from "@/lib/demo/model";
import { useDemoState } from "@/lib/demo/use-demo";
import { level, pct, price, usd, usdSigned } from "@/lib/format";
import { Nums } from "../ui/Nums";
import { dayTimeUtc, floorOf, resultOf, returnedOf, settledKind, targetOf } from "./bet-math";
import { useBetPricePath } from "./use-price-path";
import { BetQuestionText, ResultPill } from "./bits";
import { LevelSpark } from "./LevelSpark";
import { cashedAtPrice, settledPath, type TimedMark } from "./settled-path";

export { cashedAtPrice } from "./settled-path";

/** The demo record behind a demo bet (its Fast-forward walk and exit price), or null. */
function useDemoRecord(id: string) {
  const state = useDemoState();
  return isDemoId(id) ? (state?.bets.find((b) => b.id === id) ?? null) : null;
}

const END_DOT = { target: "var(--c-up)", floor: "var(--c-down)", cash: "var(--c-ink-2)" } as const;

/**
 * Settle Thumb (64×34): the bet's own path with the target (sage) and floor (clay) lines, ending on
 * the level it touched (or the cash-out price) with a dot there. The path is the stored Fast-forward
 * walk for simulated demo bets, the recorded hourly marks when the bet lived long enough to have
 * them (`marks`, from the markets feed), else a schematic path from the entry to that level.
 */
export function SettleThumb({ bet, marks, className = "" }: { bet: BetView; marks?: readonly TimedMark[]; className?: string }) {
  const demo = useDemoRecord(bet.id);
  const sim = demo?.settledBy === "simulation" ? (demo.simulation ?? null) : null;
  const exitPrice = demo?.exitPrice ?? null;
  // The recorded mark from entry to settlement (not for a Fast-forward bet: its path is the simulation).
  const opened = Date.parse(bet.openedAt);
  const closed = bet.settledAt ? Date.parse(bet.settledAt) : Number.NaN;
  const rec = useBetPricePath(bet.symbol, opened, closed, { max: 64, enabled: !sim && settledKind(bet) !== "void" && bet.entryPrice != null });
  const recorded = rec.points.length ? rec.points : null;
  const path = useMemo(
    () => (rec.loading && !sim ? null : settledPath(bet, { simulation: sim, exitPrice, recorded, marks })),
    [bet, sim, exitPrice, recorded, marks, rec.loading],
  );
  const label = path
    ? `${path.source === "schematic" ? "Schematic path" : path.source === "simulation" ? "Simulated path (demo)" : "Recorded price"} from entry to ${
        path.at === "target" ? `the target ${level(path.end)}` : path.at === "floor" ? `the floor ${level(path.end)}` : `the cash-out price ≈${level(path.end)}`
      }`
    : undefined;
  return (
    <span className={`block h-[34px] w-16 shrink-0 overflow-hidden border border-line bg-canvas ${className}`} title={path?.source === "schematic" ? "Schematic: entry to the level touched" : undefined}>
      {path ? (
        <LevelSpark
          values={path.values}
          target={targetOf(bet)}
          floor={floorOf(bet)}
          height={32}
          lineWidth={1.1}
          area={false}
          endDot={{ color: END_DOT[path.at], r: 2.5 }}
          label={label}
        />
      ) : null}
    </span>
  );
}

/** "Touched $54 · Dec 5, 12:00" / "Cashed out at ≈$67.73 · Dec 3, 06:00". */
export function howSettled(b: BetView, tick?: number): string {
  const when = b.settledAt ? ` · ${dayTimeUtc(b.settledAt)}` : "";
  switch (settledKind(b)) {
    case "won":
      return `Touched ${level(targetOf(b))}${when}`;
    case "lost":
      return b.status === "LOST_LIQUIDATED" ? `Closed by Phoenix${when}` : `Touched ${level(floorOf(b))}${when}`;
    case "cashed": {
      if (b.status !== "CASHED_OUT") return `Closed outside Before${when}`;
      const at = tick !== undefined ? cashedAtPrice(b) : null;
      return at !== null && tick !== undefined ? `Cashed out at ≈${price(at, tick)}${when}` : `Cashed out${when}`;
    }
    default:
      return b.status === "FAILED_OPEN" ? "Not placed · nothing charged" : `Reversed${when}`;
  }
}

/** One row of the 08 Settled Card: result · thumb + question + entry · how · stake · P&L. */
export function SettledRow({ bet, tick, href, marks }: { bet: BetView; tick: number; href: string; marks?: readonly TimedMark[] }) {
  const r = resultOf(bet);
  const back = returnedOf(bet);
  return (
    <div className="grid grid-cols-1 items-center gap-x-10 gap-y-3 border-b border-line px-7 py-[18px] last:border-b-0 lg:grid-cols-[110px_minmax(0,1fr)_auto_110px_112px]">
      <div>
        <ResultPill bet={bet} />
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <SettleThumb bet={bet} marks={marks} />
        <span className="text-[12px] leading-[15px] text-ink-2">{bet.symbol}</span>
        <Link href={href} className="shrink-0 rounded-sm hover:underline hover:decoration-line-2 hover:underline-offset-4">
          <BetQuestionText bet={bet} size={21} tracking={-0.525} gap={5} />
        </Link>
        <span className="hidden min-w-0 truncate text-[12px] leading-[15px] text-ink-3 xl:inline">
          <Nums>
          {bet.entryPrice != null ? `entry ${price(bet.entryPrice, tick).replace(/\.00$/, "")} · ` : ""}
          {pct(bet.chanceAtEntry)}
          {/* What the bet actually paid back (won: the target payout, stopped: the floor payout, cashed out: the cash-out). */}
          {back != null ? ` · back ${usd(back)}` : ""}
          </Nums>
        </span>
      </div>
      <p className="text-[12px] leading-[15px] text-ink-2 lg:text-right">
        <Nums>{howSettled(bet, tick)}</Nums>
      </p>
      <p className="flex items-end gap-1.5">
        <span className="text-[12px] leading-[15px] text-ink-3">stake</span>
        <span className="num text-[14px] leading-[17px] text-ink-2">{usd(bet.stake).replace(/\.00$/, "")}</span>
      </p>
      <p className={`t-figure lg:text-right ${r === null ? "text-ink-3" : r >= 0 ? "text-up" : "text-down"}`}>
        {r === null ? (bet.status === "FAILED_OPEN" ? "$0.00" : "—") : usdSigned(r)}
      </p>
    </div>
  );
}
