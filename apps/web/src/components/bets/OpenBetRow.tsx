"use client";

import Link from "next/link";
import { outcomeCopy } from "@/lib/outcomes";
import { useRouter } from "next/navigation";
import type { BetView } from "@/lib/api/types";
import { pct, price, usd, usdSigned } from "@/lib/format";
import { chanceOverlay, Grain } from "../ui/Grain";
import { Bell } from "../ui/icons";
import { dayUtc, distancesOf, floorOf, liveChanceOf, targetOf } from "./bet-math";
import { AssetDot, BetQuestionText, BetTag, tugPoster } from "./bits";
import { BellRing } from "./icons";
import { Nums } from "../ui/Nums";
import { LevelSpark } from "./LevelSpark";
import { WhyChanceTrigger } from "../why/WhyChanceTrigger";
import { FastForwardButton } from "./FastForward";

/** Column template of the Open Bets Card (08): Bet 366 · Last 48h 260 · Entry→now 128 · Stake 80 · Value 130 · Action 156, gap 40 (1320 inside at 1440). */
export const OPEN_COLS = "lg:grid-cols-[minmax(0,366fr)_minmax(0,260fr)_128px_80px_130px_156px]";

/** The mockup's short, light arrow between "entry" and "now" (not the wide text glyph). */
export function ThinArrow({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" width="11" height="8" viewBox="0 0 11 8" fill="none" className={`inline-block shrink-0 ${className}`}>
      <path d="M0.5 4h9M6.5 1l3 3-3 3" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export interface RowActions {
  readonly onCashOut: (id: string) => void;
  readonly blocked: string | null;
  readonly busy: boolean;
  readonly armed: boolean;
  readonly onToggleAlert: (id: string) => void;
  /** The cash-out popover, when this row's is open (positioned under the button). */
  readonly popover?: React.ReactNode;
}

/** "−$10" (or "−$8.12" when the engine returns something at the floor): what you lose if the floor is touched first. */
export function lossLabel(bet: Pick<BetView, "stake" | "getBackIfStop">): string {
  const loss = Math.max(0, bet.stake - bet.getBackIfStop);
  return `−${usd(loss).replace(/\.00$/, "")}`;
}

export function cashOutState(bet: BetView, blocked: string | null) {
  const pending = bet.status === "PENDING" || bet.status === "PENDING_UNKNOWN" || bet.status === "QUOTED";
  const collect = bet.canCollect ?? bet.status === "TRIGGER_STUCK";
  const canAct = (bet.canCashOut ?? !pending) || collect;
  const reason = blocked ?? (bet.status === "MARKET_HALTED" ? "Market paused by the exchange." : !canAct ? "Available once the bet is confirmed on Phoenix." : null);
  return { pending, collect, reason, label: collect ? "Collect" : "Cash out" };
}

/** One row of the 08 Open Bets Card (BTC/ETH/SOL Bet Row): 24/28 padding, hairline below. */
export function OpenBetRow({ bet, closes, tick, updatedLabel, actions, href }: { bet: BetView; closes: readonly number[]; tick: number; updatedLabel: string; actions: RowActions; href: string }) {
  const router = useRouter();
  const target = targetOf(bet);
  const floor = floorOf(bet);
  const chance = liveChanceOf(bet);
  const d = distancesOf(bet);
  const value = bet.cashOutValue ?? null;
  const delta = value !== null ? value - bet.stake : null;
  const co = cashOutState(bet, actions.blocked);
  const spark = closes.length >= 2 ? (bet.mark != null ? [...closes.slice(-47), bet.mark] : closes.slice(-48)) : [];

  return (
    <div
      className={`group relative grid grid-cols-1 items-center gap-x-10 gap-y-5 border-b border-line px-7 py-6 last:border-b-0 hover:bg-ink-a1/40 ${OPEN_COLS}`}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button,[role=dialog]")) return;
        router.push(href);
      }}
    >
      <div className="flex min-w-0 flex-col gap-2.5">
        <p className="flex min-w-0 flex-wrap items-center gap-2">
          <AssetDot symbol={bet.symbol} />
          <span className="text-[13px] font-semibold leading-4 text-ink">{bet.symbol}</span>
          <span className="text-[12px] leading-[15px] text-ink-3 tabular-nums">
            <Nums>
              {dayUtc(bet.openedAt)}
              {bet.entryPrice != null ? ` · entry ${price(bet.entryPrice, tick).replace(/\.00$/, "")}` : ""}
            </Nums>
          </span>
          <BetTag bet={bet} />
          {bet.isCanary ? <span className="rounded-full bg-ink-a1 px-2 py-[3px] text-[12px] leading-[15px] text-ink-3">Team test</span> : null}
        </p>
        <Link href={href} className="w-fit rounded-sm hover:underline hover:decoration-line-2 hover:underline-offset-4">
          <BetQuestionText bet={bet} size={28} tracking={-0.7} gap={7} />
        </Link>
        <FastForwardButton bet={bet} variant="link" />
      </div>

      <div className="flex min-w-0 flex-col gap-2.5">
        <LevelSpark values={spark} target={target} floor={floor} height={42} belowRoom={0.45} label={`${bet.symbol} last 48 hours with target and floor`} />
        {d ? (
          <p className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-up-soft px-[7px] py-[3px] text-[12px] leading-[15px] text-ink-2">
              <span aria-hidden="true" className="size-[5px] rounded-full bg-up" />
              <span>
                <span className="num">{price(d.target, tick)}</span> to target
              </span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-down-soft px-[7px] py-[3px] text-[12px] leading-[15px] text-ink-2">
              <span aria-hidden="true" className="size-[5px] rounded-full bg-down" />
              <span>
                <span className="num">{price(d.floor, tick)}</span> to floor
              </span>
            </span>
          </p>
        ) : (
          <p className="text-[12px] leading-[15px] text-ink-3">{co.pending ? "Placing on Phoenix…" : "Waiting for the live price"}</p>
        )}
      </div>

      <div className="flex flex-col gap-[5px]">
        {chance !== null ? (
          <WhyChanceTrigger symbol={bet.symbol} direction={bet.direction} upper={bet.upper} lower={bet.lower} stake={bet.stake} chance={chance} mark={bet.mark ?? undefined} tick={tick} outcomes={bet} ctaLabel="Back to my bets">
            {(open) => (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={open}
                title={`Why ${pct(chance)} now?`}
                className="num inline-flex w-fit items-center gap-[5px] whitespace-nowrap rounded-sm text-left text-[13px] leading-4 text-ink decoration-ink-3 decoration-dotted underline-offset-[3px] hover:underline"
              >
                {pct(bet.chanceAtEntry)} <ThinArrow className="text-ink-3" /> {pct(chance)}
                <span className="sr-only">. Why {pct(chance)} now?</span>
              </button>
            )}
          </WhyChanceTrigger>
        ) : (
          <p className="num whitespace-nowrap text-[13px] leading-4 text-ink">{pct(bet.chanceAtEntry)}</p>
        )}
        <p className="num flex items-center gap-[5px] whitespace-nowrap text-[12px] leading-[15px] tracking-[-0.03em] text-ink-3">
          {bet.entryPrice != null ? price(bet.entryPrice, tick).replace(/\.00$/, "") : "—"}
          {bet.mark != null ? (
            <>
              <ThinArrow />
              {price(bet.mark, tick)}
            </>
          ) : null}
        </p>
        <Grain fill="bets.liveChanceBar" uniforms={{ u_chance: chance ?? bet.chanceAtEntry }} style={tugPoster(chance ?? bet.chanceAtEntry)} className="h-2.5 w-[128px] max-w-full">
          <span aria-hidden="true" className="absolute inset-0 rounded-[2px]" style={{ background: chanceOverlay(chance ?? bet.chanceAtEntry, 90) }} />
        </Grain>
      </div>

      <p className="num text-[16px] font-medium leading-[19px] text-ink">
        <span className="sr-only">Stake </span>
        {usd(bet.stake).replace(/\.00$/, "")}
      </p>

      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-1.5 text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3 tabular-nums">
          <span aria-hidden="true" className={`size-1.5 rounded-full ${value !== null ? "bg-up" : "bg-ink-3"}`} />
          {value !== null ? `Live · ${updatedLabel}` : "Waiting"}
        </p>
        <p className="num text-[18px] font-semibold leading-[22px] text-ink">{value !== null ? usd(value) : "—"}</p>
        {delta !== null ? <p className={`num text-[12px] leading-[15px] ${delta >= 0 ? "text-up-text" : "text-down-text"}`}>{usdSigned(delta)}</p> : null}
        <p className="text-[12px] leading-[1.4] text-ink-3">
          {/* Each label stays with its amount when the 130 px column wraps. */}
          <span className="whitespace-nowrap">
            If right <Nums>{outcomeCopy(bet.stake, bet).right}</Nums>
          </span>{" "}
          ·{" "}
          <span className="whitespace-nowrap">
            If wrong <Nums>{lossLabel(bet)}</Nums>
          </span>
        </p>
      </div>

      <div className="relative flex items-center gap-2 lg:justify-end">
        <button
          type="button"
          aria-pressed={actions.armed}
          aria-label={actions.armed ? `Alert on for ${bet.symbol}: tap to turn off` : `Alert me when ${bet.symbol} is 2% from a level`}
          title={actions.armed ? "Alert on" : "Alert at 2% from a level"}
          onClick={() => actions.onToggleAlert(bet.id)}
          className={`flex size-[38px] items-center justify-center rounded-full transition-colors ${actions.armed ? "bg-ink text-on-ink" : "text-ink-2 shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1"}`}
        >
          {actions.armed ? <BellRing size={15} /> : <Bell size={15} />}
        </button>
        <button
          type="button"
          className={`btn h-[37px] px-[18px] py-0 text-[14px] ${co.collect || bet.status === "LIQ_RISK" ? "btn-primary" : "btn-secondary"}`}
          disabled={co.reason !== null || actions.busy}
          title={co.reason ?? undefined}
          onClick={() => actions.onCashOut(bet.id)}
          aria-label={`${co.label} ${bet.symbol} ${value !== null ? usd(value) : ""}`}
        >
          {co.label}
        </button>
        {actions.popover}
      </div>
    </div>
  );
}
