"use client";

import Link from "next/link";
import type { BetView } from "@/lib/api/types";
import { level, pct, usd, usdSigned } from "@/lib/format";
import { Grain } from "../ui/Grain";
import { floorOf, liveChanceOf, resultOf, targetOf } from "./bet-math";
import { BetQuestionText, BetTag, ResultPill, tugPoster } from "./bits";
import { cashOutState } from "./OpenBetRow";
import { howSettled, SettleThumb } from "./SettledRow";
import { WhyChanceTrigger } from "../why/WhyChanceTrigger";

/** M7 open bet card (SOL Bet pT9Mn): question, live-chance tug, worth now + cash out. */
export function MobileOpenCard({
  bet,
  href,
  primary,
  blocked,
  busy,
  onCashOut,
}: {
  bet: BetView;
  href: string;
  primary: boolean;
  blocked: string | null;
  busy: boolean;
  onCashOut: (id: string) => void;
}) {
  const chance = liveChanceOf(bet);
  const value = bet.cashOutValue ?? null;
  const delta = value !== null ? value - bet.stake : null;
  const co = cashOutState(bet, blocked);
  // 22 px as in M7; long levels ("$1,600 before $1,350") step down so the line never wraps next to "entry 52.0%".
  const chars = `${bet.symbol} ${level(targetOf(bet))} before ${level(floorOf(bet))}`.length;
  const qSize = chars <= 22 ? 22 : chars <= 25 ? 20 : 18;
  return (
    <article className="flex flex-col gap-3.5 rounded-[14px] border border-line bg-card p-[18px]">
      <div className="flex items-center justify-between gap-2">
        <Link href={href} className="min-w-0 overflow-hidden rounded-sm">
          <BetQuestionText bet={bet} size={qSize} tracking={-0.4} gap={6} lineHeight={1} tinted lead={bet.symbol} question={false} className="!flex-nowrap whitespace-nowrap" />
        </Link>
        <span className="num shrink-0 whitespace-nowrap text-[12px] leading-[15px] text-ink-3">entry {pct(bet.chanceAtEntry)}</span>
      </div>
      {bet.status === "NEAR_TARGET" || bet.status === "NEAR_STOP" || bet.status === "TRIGGER_STUCK" || bet.status === "LIQ_RISK" || bet.status === "MARKET_HALTED" || bet.status === "PENDING" ? (
        <span className="-my-1 flex">
          <BetTag bet={bet} />
        </span>
      ) : null}
      <Grain fill="mBets.liveChanceTug" uniforms={{ u_chance: chance ?? bet.chanceAtEntry }} style={tugPoster(chance ?? bet.chanceAtEntry)} className="h-[22px] border border-line" />
      {chance !== null ? (
        <WhyChanceTrigger symbol={bet.symbol} direction={bet.direction} upper={bet.upper} lower={bet.lower} stake={bet.stake} chance={chance} mark={bet.mark ?? undefined} outcomes={bet} ctaLabel="Back to my bets">
          {(open) => (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={open}
              aria-label={`${level(targetOf(bet))} first ${pct(chance)}, ${level(floorOf(bet))} first ${pct(1 - chance)}. Why ${pct(chance)}?`}
              className="-my-1.5 flex justify-between gap-2 whitespace-nowrap py-1.5 text-left font-mono text-[11px] leading-[14px]"
            >
              <span className="text-up-text">
                {level(targetOf(bet))} first · {pct(chance)}
              </span>
              <span className="text-down-text">
                {pct(1 - chance)} · {level(floorOf(bet))} first
              </span>
            </button>
          )}
        </WhyChanceTrigger>
      ) : (
        <div className="flex justify-between gap-2 whitespace-nowrap font-mono text-[11px] leading-[14px]">
          <span className="text-up-text">{level(targetOf(bet))} first</span>
          <span className="text-down-text">{level(floorOf(bet))} first</span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 border-t border-line pt-3.5">
        <div className="flex min-w-0 flex-col gap-[3px]">
          <span className="text-[12px] leading-[15px] text-ink-3">Worth now · staked {usd(bet.stake).replace(/\.00$/, "")}</span>
          <span className="flex items-end gap-2">
            <span className="num text-[24px] font-medium leading-none tracking-[-0.01em] text-ink">{value !== null ? usd(value) : "—"}</span>
            {delta !== null ? <span className={`num text-[12px] leading-[15px] ${delta >= 0 ? "text-up-text" : "text-down-text"}`}>{usdSigned(delta)}</span> : null}
          </span>
        </div>
        <button
          type="button"
          className={`btn h-[42px] shrink-0 px-[18px] py-0 ${primary || co.collect ? "btn-primary" : "btn-secondary"}`}
          disabled={co.reason !== null || busy}
          title={co.reason ?? undefined}
          onClick={() => onCashOut(bet.id)}
        >
          {co.label}
        </button>
      </div>
    </article>
  );
}

/** Settled bet on phones (no mockup; same card language as M7). */
export function MobileSettledCard({ bet, href }: { bet: BetView; href: string }) {
  const r = resultOf(bet);
  return (
    <Link href={href} className="flex items-center gap-3 rounded-[14px] border border-line bg-card p-4">
      <SettleThumb bet={bet} />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-center gap-2">
          <ResultPill bet={bet} />
          <span className="num truncate text-[12px] leading-[15px] text-ink-3">{howSettled(bet)}</span>
        </span>
        <BetQuestionText bet={bet} size={19} tracking={-0.4} gap={5} lead={bet.symbol} question={false} />
      </span>
      <span className={`t-figure shrink-0 ${r === null ? "text-ink-3" : r >= 0 ? "text-up" : "text-down"}`}>{r === null ? "—" : usdSigned(r)}</span>
    </Link>
  );
}
