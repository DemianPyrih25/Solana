"use client";

import Link from "next/link";
import type { BetView } from "@/lib/api/types";
import { level, pct, price, usd, usdSigned } from "@/lib/format";
import { chanceOverlay, Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { dayTimeUtc, floorOf, resultOf, settledKind, targetOf } from "./bet-math";
import { BetQuestionText, ResultPill, stillPoster, tugPoster } from "./bits";

/** Thumb chance for a cashed-out bet: where the returned amount sits between the two settlement amounts. */
function cashedChance(b: BetView): number {
  const span = b.getBackIfTarget - b.getBackIfStop;
  if (b.returned == null || !(span > 0)) return 0.5;
  return Math.min(1, Math.max(0, (b.returned - b.getBackIfStop) / span));
}

/** Settle Thumb (64×34): the touch shader (target or floor touched) or a tug at the cash-out point. */
export function SettleThumb({ bet, className = "" }: { bet: BetView; className?: string }) {
  const k = settledKind(bet);
  if (k === "won") return <Grain fill="bets.settleThumbTargetTouched" style={stillPoster("thumb-won")} className={`h-[34px] w-16 shrink-0 border border-line ${className}`} />;
  if (k === "lost") return <Grain fill="bets.settleThumbFloorTouched" style={stillPoster("thumb-lost")} className={`h-[34px] w-16 shrink-0 border border-line ${className}`} />;
  const c = cashedChance(bet);
  // The mockup's tug shader (u_vertical 0: sage above the closing line, clay below, the touch ring where
  // it closed), tinted top-to-bottom like the 08 thumb so it reads in the same grain family as Won / Lost.
  return (
    <Grain fill="bets.settleThumbCashedOutAt192" uniforms={{ u_chance: c }} style={tugPoster(c, 180)} className={`h-[34px] w-16 shrink-0 border border-line ${className}`}>
      <span aria-hidden="true" className="absolute inset-0" style={{ background: chanceOverlay(c, 180, "thumb") }} />
    </Grain>
  );
}

/**
 * The price a cash-out closed at, read back from the amount returned: the position's value is linear
 * in price between the floor (back if wrong) and the target (back if right), so this is close to the
 * fill but not exact (fees, funding). Shown with "≈".
 */
export function cashedAtPrice(b: BetView): number | null {
  const span = b.getBackIfTarget - b.getBackIfStop;
  if (b.returned == null || !(span > 0)) return null;
  const f = floorOf(b);
  return f + cashedChance(b) * (targetOf(b) - f);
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
export function SettledRow({ bet, tick, href }: { bet: BetView; tick: number; href: string }) {
  const r = resultOf(bet);
  const back = bet.returned;
  return (
    <div className="grid grid-cols-1 items-center gap-x-10 gap-y-3 border-b border-line px-7 py-[18px] last:border-b-0 lg:grid-cols-[110px_minmax(0,1fr)_auto_110px_112px]">
      <div>
        <ResultPill bet={bet} />
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <SettleThumb bet={bet} />
        <span className="text-[12px] leading-[15px] text-ink-2">{bet.symbol}</span>
        <Link href={href} className="shrink-0 rounded-sm hover:underline hover:decoration-line-2 hover:underline-offset-4">
          <BetQuestionText bet={bet} size={21} tracking={-0.525} gap={5} />
        </Link>
        <span className="hidden min-w-0 truncate text-[12px] leading-[15px] text-ink-3 xl:inline">
          <Nums>
          {bet.entryPrice != null ? `entry ${price(bet.entryPrice, tick).replace(/\.00$/, "")} · ` : ""}
          {pct(bet.chanceAtEntry)}
          {/* "back" is what a right call pays (08): the amount returned on a win, the quoted back-if-right on a loss. */}
          {settledKind(bet) === "cashed" && bet.returned != null
            ? ` · out at ${pct(cashedChance(bet))}`
            : settledKind(bet) === "lost"
              ? ` · back ${usd(bet.getBackIfTarget)}`
              : back != null
                ? ` · back ${usd(back)}`
                : ""}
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
