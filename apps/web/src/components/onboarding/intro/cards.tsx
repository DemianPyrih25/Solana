"use client";

import { useState, type ReactNode } from "react";
import type { Candle, Quote } from "@/lib/api/types";
import {
  level,
  pct,
  pctSigned,
  price as fmtPrice,
  usd,
  usdShort,
  usdSigned,
} from "@/lib/format";
import type { Levels } from "@/lib/levels";
import { outcomeCopy } from "@/lib/outcomes";
import { Grain } from "../../ui/Grain";
import { RangeTrack } from "../../ui/BetCard";
import { ChevronRight, ShieldCheck } from "../icons";
import { WhyChanceTrigger } from "../../why";
import { DASH, PendingValue, QuoteNotice } from "../parts";
import s from "../onboarding.module.css";
import {
  EXAMPLE_STAKE,
  chanceFormula,
  fairOdds,
  utcDay,
  utcTime,
  type QuoteStatus,
  type Replay,
} from "../data";

/*
 * The content-side cards of the three intro screens (design.pen 02a "Question Card", 02b
 * "Settled Card", 02c "Stake Card"), filled with the live SOL mark and the engine's quote.
 * Allowed deviation #1: next to "back if right" every card also says what comes back if the
 * floor is touched first, and fees + funding sit on their own small line.
 */

/** Card row (02a "Chance Math" / "Payout Row"): hairline, 14 px top pad, Inter 13 ink-2 label. */
function Row({
  label,
  value,
  tone = "formula",
}: {
  label: ReactNode;
  value: ReactNode;
  /** formula = Geist Mono 12 ink-3; up / down = Inter 13/500 in up-text / down-text. */
  tone?: "formula" | "up" | "down";
}) {
  return (
    <div className="flex flex-col gap-1.5 border-t border-line pt-[14px] sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span className="min-w-0 text-[13px] leading-4 text-ink-2">{label}</span>
      <span
        className={`shrink-0 leading-4 sm:text-right ${
          tone === "formula"
            ? "font-mono text-[12px] text-ink-3"
            : `num text-[13px] font-medium !leading-4 ${tone === "up" ? "text-up-text" : "text-down-text"}`
        }`}
      >
        {value}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------------------------- 02a

export function QuestionCard({
  mark,
  levels,
  quote,
  status,
}: {
  mark: number | undefined;
  levels: Levels | null;
  quote: Quote | undefined;
  status: QuoteStatus;
}) {
  // One source for both numbers: the engine's chance, and the formula built from the quote's own
  // mark and levels with distances rounded so the arithmetic lands on that same chance.
  const odds = !quote && mark && levels ? fairOdds(mark, levels) : null;
  const chance = quote?.chance ?? odds?.chance;
  const formula = quote
    ? chanceFormula(quote.mark, { upper: quote.upper, lower: quote.lower }, quote.chance).text
    : odds && Number.isFinite(odds.chance)
      ? chanceFormula(mark ?? 0, levels ?? { upper: 0, lower: 0 }, odds.chance).text
      : null;
  const right = quote?.outcomes.getBackIfTarget;
  const wrong = quote?.outcomes.getBackIfStop;
  const T = levels ? level(levels.upper) : DASH;
  const F = levels ? level(levels.lower) : DASH;
  return (
    <section
      aria-label="Example question"
      className={`flex flex-col gap-5 rounded-card border border-line bg-card px-6 py-[22px] ${s.introCard}`}
    >
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[13px] leading-4 text-ink-3">Will SOL hit</span>
          <span className="font-serif text-[30px] leading-none tracking-[-1px] sm:text-[34px]">
            <span className="text-up">{T}</span>{" "}
            <span className="before-word">before</span>{" "}
            <span className="text-down">{F}?</span>
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-[12px] leading-[15px] text-ink-3">Chance</span>
          <span className="font-serif text-[30px] leading-none tracking-[-1px] tabular-nums text-ink sm:text-[34px]">
            {chance !== undefined && Number.isFinite(chance)
              ? pct(chance)
              : DASH}
          </span>
        </div>
      </div>
      {mark && levels ? (
        <RangeTrack
          floor={levels.lower}
          target={levels.upper}
          now={mark}
          floorLabel={`${F}  ${pctSigned((levels.lower - mark) / mark)}`}
          nowLabel={`now ${fmtPrice(mark)}`}
          targetLabel={`${pctSigned((levels.upper - mark) / mark)}  ${T}`}
          className={s.knob16}
        />
      ) : (
        <div className="h-9" />
      )}
      <div className={`flex flex-col gap-5 ${s.introCardRows}`}>
        {/* "How the chance is set": one row as drawn (formula right-aligned), and the Why button
            that animates it on its own line underneath, so the formula never wraps. */}
        <div className="flex flex-col gap-3 border-t border-line pt-[14px]">
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="text-[13px] leading-4 text-ink-2">
              How the chance is set
            </span>
            <span className="whitespace-nowrap font-mono text-[12px] leading-4 text-ink-3 sm:text-right">
              {formula ?? DASH}
            </span>
          </div>
          {quote ? (
            <div className="flex items-center gap-3">
              <WhyChanceTrigger
                symbol="SOL"
                direction="up"
                upper={quote.upper}
                lower={quote.lower}
                stake={EXAMPLE_STAKE}
                chance={quote.chance}
                quote={quote}
                ctaLabel="Back to the intro"
              />
              <span className="hidden text-[12px] leading-[15px] text-ink-3 sm:inline">
                See 1,000 simulated paths
              </span>
            </div>
          ) : null}
        </div>
        <Row
          label={`If right · SOL hits ${T} first`}
          tone="up"
          value={
            right !== undefined ? (
              `${outcomeCopy(EXAMPLE_STAKE, { getBackIfTarget: right, getBackIfStop: wrong ?? 0 }).right} · get back ${usd(right)}`
            ) : (
              <PendingValue status={status} width={120} />
            )
          }
        />
        <Row
          label={`If wrong · SOL hits ${F} first`}
          tone="down"
          value={
            wrong !== undefined ? (
              `${outcomeCopy(EXAMPLE_STAKE, { getBackIfTarget: right ?? EXAMPLE_STAKE, getBackIfStop: wrong }).wrong} · get back ${usd(wrong)}`
            ) : (
              <PendingValue status={status} width={110} />
            )
          }
        />
      </div>
      {quote ? null : <QuoteNotice status={status} className="-mt-1" />}
    </section>
  );
}

// ------------------------------------------------------------------------------------- 02b

function SettledRow({
  symbol,
  replay,
  candles,
  quote,
  status,
}: {
  symbol: string;
  replay: Replay;
  candles: readonly Candle[];
  quote: Quote | undefined;
  status: QuoteStatus;
}) {
  const won = replay.outcome === "target";
  const at = candles[replay.settle]?.time ?? 0;
  const back = quote
    ? won
      ? quote.outcomes.getBackIfTarget
      : quote.outcomes.getBackIfStop
    : undefined;
  return (
    <div className="flex items-center gap-[14px] border-b border-line py-4">
      <span
        aria-hidden="true"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-ink font-serif text-[15px] text-on-ink"
      >
        {symbol.slice(0, 1)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-[5px]">
        <span className="flex items-end gap-1.5 whitespace-nowrap">
          <span className="text-[15px] font-semibold leading-[18px] text-ink">
            {symbol}
          </span>
          <span className="text-[18px] leading-[1.1]">
            <span className="font-serif text-up">
              {level(replay.levels.upper)}
            </span>{" "}
            <span className="before-word-ui">before</span>{" "}
            <span className="font-serif text-down">
              {level(replay.levels.lower)}
            </span>
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[12px] leading-[15px] text-ink-3">
          <span
            aria-hidden="true"
            className={`size-1.5 shrink-0 rounded-full ${won ? "bg-up" : "bg-down"}`}
          />
          {won ? "Target hit" : "Floor touched"} · {utcDay(at)} · {utcTime(at)}
        </span>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-[3px]">
        <span
          className={`font-serif text-[24px] leading-none tracking-[-0.5px] tabular-nums ${won ? "text-up" : "text-down"}`}
        >
          {back !== undefined ? (
            usdSigned(back - EXAMPLE_STAKE)
          ) : (
            <PendingValue status={status} width={72} className="text-[14px]" />
          )}
        </span>
        <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-3">
          {back !== undefined
            ? `get back ${usd(back)} · today’s quote`
            : status === "retrying"
              ? "Quote paused"
              : " "}
        </span>
      </div>
    </div>
  );
}

export function SettledCard({
  candles,
  won,
  lost,
  wonQuote,
  lostQuote,
  wonStatus,
  lostStatus,
  candlesFailed = false,
}: {
  candles: readonly Candle[];
  won: Replay | null;
  lost: Replay | null;
  wonQuote: Quote | undefined;
  lostQuote: Quote | undefined;
  wonStatus: QuoteStatus;
  lostStatus: QuoteStatus;
  candlesFailed?: boolean;
}) {
  const touchAt = won ? (candles[won.settle]?.time ?? 0) : 0;
  return (
    <section
      aria-label="Two settled examples"
      className="flex flex-col rounded-card border border-line bg-card px-6 pb-2 pt-4"
    >
      <Grain
        fill="intro2.touchInset"
        className={`h-[116px] w-full shrink-0 rounded-field ${s.introInset}`}
      >
        <span className="absolute left-[14px] top-[11px] text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2">
          The touch · SOL {won ? level(won.levels.upper) : DASH} ·{" "}
          {won ? `${utcDay(touchAt)} ${utcTime(touchAt)}` : DASH}
        </span>
        <span className="absolute bottom-[22px] left-[14px] text-[12px] font-medium leading-[15px] tracking-[0.01em] text-down-text">
          Floor {won ? level(won.levels.lower) : DASH} · Never reached
        </span>
      </Grain>
      {won ? (
        <SettledRow
          symbol="SOL"
          replay={won}
          candles={candles}
          quote={wonQuote}
          status={wonStatus}
        />
      ) : (
        <RowSkeleton />
      )}
      {lost ? (
        <SettledRow
          symbol="SOL"
          replay={lost}
          candles={candles}
          quote={lostQuote}
          status={lostStatus}
        />
      ) : (
        <RowSkeleton />
      )}
      {candlesFailed ? (
        <p role="status" className="pt-[14px] text-[12px] leading-[15px] text-ink-3">
          SOL price history unavailable right now · retrying
        </p>
      ) : (
        <QuoteNotice
          status={wonStatus === "retrying" ? wonStatus : lostStatus}
          className="pt-[14px]"
        />
      )}
      <p className="flex items-start gap-2 pb-3 pt-[14px] text-[13px] leading-4 text-ink-2">
        <ShieldCheck size={14} className="mt-px shrink-0 text-ink-3" />
        <span className="min-w-0 text-pretty">
          Settled by the Phoenix mark price on Solana — verifiable on-chain.
        </span>
      </p>
    </section>
  );
}

function RowSkeleton() {
  return (
    <div
      className="flex items-center gap-[14px] border-b border-line py-4"
      aria-hidden="true"
    >
      <span className="size-8 rounded-full bg-ink-a1" />
      <span className="h-9 flex-1 rounded-md bg-ink-a1" />
    </div>
  );
}

// ------------------------------------------------------------------------------------- 02c

export function StakeCard({
  levels,
  quote,
  status,
}: {
  levels: Levels | null;
  quote: Quote | undefined;
  status: QuoteStatus;
}) {
  const [open, setOpen] = useState(false);
  const T = levels ? level(levels.upper) : DASH;
  const F = levels ? level(levels.lower) : DASH;
  const right = quote?.outcomes.getBackIfTarget;
  const wrong = quote?.outcomes.getBackIfStop;
  const c = quote?.chance;
  const value =
    right !== undefined && wrong !== undefined && c !== undefined
      ? right * c + wrong * (1 - c)
      : undefined;
  return (
    <section
      aria-label="What you can win and lose"
      className="flex flex-col overflow-hidden rounded-card border border-line bg-card"
    >
      <div className="flex">
        <div className="flex min-w-0 flex-1 flex-col gap-2 px-4 py-[22px] sm:pl-6 sm:pr-3">
          <span className="text-[13px] leading-4 text-ink-3">
            If wrong · the most you can lose
          </span>
          <span className="font-serif text-[40px] leading-none tracking-[-1.5px] tabular-nums text-ink sm:text-[48px]">
            −{usdShort(EXAMPLE_STAKE)}
          </span>
          <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3">
            {wrong !== undefined ? (
              // The engine's usual amount if the floor is touched; a gap past it can cost up to the stake.
              <>
                Usually{" "}
                <span className="whitespace-nowrap">
                  <span className="num text-down-text">
                    {usdSigned(wrong - EXAMPLE_STAKE)}
                  </span>{" "}
                  at {F}
                </span>
              </>
            ) : (
              "Your stake · Fixed at entry"
            )}
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2 border-l border-line px-4 py-[22px] sm:px-6">
          <span className="text-[13px] leading-4 text-ink-3">
            If right · your profit
          </span>
          <span className="font-serif text-[40px] leading-none tracking-[-1.5px] tabular-nums text-up sm:text-[48px]">
            {right !== undefined ? (
              usdSigned(right - EXAMPLE_STAKE)
            ) : (
              <PendingValue status={status} width={120} className="text-[20px]" />
            )}
          </span>
          <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3 min-[1400px]:whitespace-nowrap">
            {right !== undefined ? (
              <>
                get back <span className="num">{usd(right)}</span> if SOL hits {T} first
              </>
            ) : (
              `If SOL hits ${T} first`
            )}
          </span>
        </div>
      </div>
      {/* Cash out: label + the live value in plain words, the button kept on the same line. */}
      <div className="flex items-center justify-between gap-4 border-t border-line px-4 py-4 sm:px-6">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[15px] font-medium leading-[18px] text-ink">
            Cash out anytime
          </span>
          {/* Mockup: mono "VALUE NOW  $31.33 × 31.9% = $10.00". With an engine amount on both
              sides the honest value has two terms. It is the bet's EXPECTED value at today's chance,
              not a cash-out quote (closing right after entry pays about stake − fees), so it is
              labelled "expected", never "Cash out $X". */}
          <span className="font-mono text-[12px] leading-4 text-ink-3">
            {value !== undefined && c !== undefined ? (
              <>
                <span className="uppercase">Expected</span>{" "}
                <span className="whitespace-nowrap">
                  {usd(right ?? 0)}×{pct(c)} + {usd(wrong ?? 0)}×{pct(1 - c)}
                </span>
              </>
            ) : status === "retrying" ? (
              "Live quote unavailable · retrying"
            ) : (
              "Live value · loading"
            )}
          </span>
        </div>
        <span
          className="shrink-0 whitespace-nowrap rounded-full border border-line-2 px-4 py-[9px] text-[13px] font-medium leading-4 text-ink"
          aria-hidden="true"
        >
          {value !== undefined ? `Expected ≈ ${usd(value)}` : "Expected value"}
        </span>
      </div>
      <div className="border-t border-line">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center justify-between gap-4 px-4 py-[14px] text-left sm:px-6"
        >
          <span className="flex items-center gap-2 text-[13px] font-medium leading-4 text-ink-2">
            <ChevronRight
              size={14}
              className={`transition-transform ${open ? "rotate-90" : ""}`}
            />
            Under the hood
          </span>
          <span className="hidden text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3 sm:inline">
            Isolated long · TP {T} · SL {F}
          </span>
        </button>
        {open && quote ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 px-4 pb-4 text-[13px] leading-[18px] sm:px-6">
            <dt className="text-ink-3">Order</dt>
            <dd className="text-right text-ink">
              Isolated long · TP {T} · SL {F}
            </dd>
            <dt className="text-ink-3">Position</dt>
            <dd className="num text-right !leading-[18px] text-ink">
              {quote.sizing.size.toLocaleString("en-US", {
                maximumFractionDigits: 2,
              })}{" "}
              SOL · {quote.outcomes.leverage.toFixed(1)}×
            </dd>
            <dt className="text-ink-3">Liquidation stays beyond</dt>
            <dd className="num text-right !leading-[18px] text-ink">
              {fmtPrice(quote.sizing.liqBound)}
            </dd>
            <dt className="text-ink-3">Fees + est. funding</dt>
            <dd className="num text-right !leading-[18px] text-ink">{usd(quote.outcomes.cost)}</dd>
          </dl>
        ) : null}
      </div>
    </section>
  );
}
