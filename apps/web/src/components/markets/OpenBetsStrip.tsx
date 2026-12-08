"use client";

import Link from "next/link";
import { useState } from "react";
import type { BetView, MarketSummary } from "@/lib/api/types";
import { level, pct, pctSigned, price, usd, usdSigned } from "@/lib/format";
import { chance, type Levels } from "@/lib/levels";
import { outcomeCopy } from "@/lib/outcomes";
import { TextArrow } from "../ui/icons";
import { Nums } from "../ui/Nums";
import { Pending, RangeTrack } from "./charts";
import { betHref } from "./FeaturedMarket";
import { COIN_FLIP_DRIFT, coinFlipLevels, sameLevels, straddles } from "./market-utils";
import s from "./markets.module.css";
import { useTenDollarQuote } from "./use-shared-quote";

const TICKS: Readonly<Record<string, number>> = { SOL: 0.01, ETH: 0.1, BTC: 1 };

/** 20 px ink disc with the ticker's initial (display face 11). */
function AssetDisc({ symbol }: { symbol: string }) {
  return (
    <span aria-hidden="true" className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-ink font-display text-[11px] leading-none text-on-ink">
      {symbol.slice(0, 1)}
    </span>
  );
}

/**
 * Open Bets Strip (tDNdn): a paper card (line-2 hairline, r16, padding 20/4, gap 16) with the
 * "Your open bets" header and three 456 px columns split by hairlines.
 */
function Shell({ title, count, link, children }: { title: string; count: string; link: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section aria-labelledby="open-bets-title" className="flex flex-col gap-4 rounded-[16px] border border-line-2 bg-card px-1 py-5">
      <div className="flex flex-wrap items-end justify-between gap-3 px-5 sm:px-7">
        <div className="flex flex-wrap items-end gap-3">
          <h2 id="open-bets-title" className="font-display text-[22px] leading-[1.25] tracking-[-0.9px] text-ink">
            {title}
          </h2>
          <span className="pb-[3px] text-[12px] leading-[15px] text-ink-2">
            <Nums>{count}</Nums>
          </span>
        </div>
        <Link href={link.href} className="pb-0.5 text-[14px] font-medium leading-[17px] text-ink hover:underline">
          {link.label} <TextArrow />
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-0">{children}</div>
    </section>
  );
}

/** Your open bets: the first three open bets with range, values and cash-out. */
export function OpenBetsStrip({
  bets,
  worth,
  markets,
  onCashOut,
  blocked,
  busy,
}: {
  bets: readonly BetView[];
  worth: number;
  markets: readonly MarketSummary[];
  onCashOut: (id: string) => void;
  blocked: string | null;
  busy: boolean;
}) {
  const live = bets.filter((b) => b.mark !== undefined).length;
  return (
    <Shell title="Your open bets" count={`${live} live · ${usd(worth)} now`} link={{ href: "/bets", label: "View all in My bets" }}>
      {bets.slice(0, 3).map((b) => (
        <OpenBetColumn
          key={b.id}
          bet={b}
          tick={markets.find((m) => m.symbol === b.symbol)?.tick ?? TICKS[b.symbol] ?? 0.01}
          onCashOut={onCashOut}
          blocked={blocked}
          busy={busy}
        />
      ))}
    </Shell>
  );
}

function ColumnHead({ symbol, now, status, live }: { symbol: string; now: string; status: string; live: boolean }) {
  return (
    <header className="flex items-center justify-between">
      <span className="flex items-center gap-2">
        <AssetDisc symbol={symbol} />
        <span className="text-[13px] font-semibold leading-4 text-ink">{symbol}</span>
        <span className="num text-[12px] leading-[15px] text-ink-2">{now}</span>
      </span>
      <span className="flex items-center gap-1.5 text-[12px] leading-[15px] text-ink-2">
        <span aria-hidden="true" className={`size-1.5 rounded-full ${live ? "bg-up" : "bg-line-2"}`} /> {status}
      </span>
    </header>
  );
}

function ColumnQuestion({ target, floor }: { target: number; floor: number }) {
  return (
    <p className="flex items-end gap-2 font-display text-[22px] leading-none tracking-[-0.6px] text-ink">
      <span className="num">{level(target)}</span> <span className="before-word">before</span>{" "}
      <span>
        <span className="num">{level(floor)}</span>?
      </span>
    </p>
  );
}

function RangeLabels({ lower, upper, mark, upperWins }: { lower: number; upper: number; mark: number; upperWins: boolean }) {
  return (
    <div className="flex justify-between font-mono text-[11px] leading-[14px]">
      <span className={`whitespace-pre ${upperWins ? "text-down-text" : "text-up-text"}`}>
        {level(lower)}  {pctSigned((lower - mark) / mark)}
      </span>
      <span className={`whitespace-pre ${upperWins ? "text-up-text" : "text-down-text"}`}>
        {pctSigned((upper - mark) / mark)}  {level(upper)}
      </span>
    </div>
  );
}

const PILL =
  "shrink-0 rounded-full border border-line px-3.5 py-[7px] text-[13px] font-medium leading-4 text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-50";

function OpenBetColumn({ bet, tick, onCashOut, blocked, busy }: { bet: BetView; tick: number; onCashOut: (id: string) => void; blocked: string | null; busy: boolean }) {
  const mark = bet.mark ?? bet.entryPrice ?? (bet.upper + bet.lower) / 2;
  const progress = bet.progress ?? (mark - bet.lower) / (bet.upper - bet.lower);
  const worth = bet.cashOutValue;
  const change = worth !== undefined ? worth - bet.stake : undefined;
  // The level the bet wins at is the target; the other one is its floor (stop).
  const target = bet.direction === "up" ? bet.upper : bet.lower;
  const floor = bet.direction === "up" ? bet.lower : bet.upper;
  const can = bet.canCashOut !== false && worth !== undefined && !blocked;
  return (
    <article className={`${s.col} flex flex-col gap-3 px-5 sm:px-7`} aria-label={`${bet.symbol}: ${level(target)} before ${level(floor)}`}>
      <ColumnHead symbol={bet.symbol} now={price(mark, tick)} status="Live" live={bet.mark !== undefined} />
      <ColumnQuestion target={target} floor={floor} />
      <div className="flex flex-col gap-2">
        <RangeTrack progress={progress} target={bet.direction === "up" ? "upper" : "lower"} label={`${pct(progress)} of the way from ${level(bet.lower)} to ${level(bet.upper)}`} />
        <RangeLabels lower={bet.lower} upper={bet.upper} mark={mark} upperWins={bet.direction === "up"} />
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line">
        <dl className="flex gap-[22px]">
          <Value label="Stake" value={usd(bet.stake)} />
          <Value label="Worth now" value={worth !== undefined ? usd(worth) : "…"} />
          <Value label="Change" value={change !== undefined ? usdSigned(change) : "…"} tone={change === undefined ? undefined : change >= 0 ? "up" : "down"} />
        </dl>
        <button type="button" onClick={() => onCashOut(bet.id)} disabled={!can || busy} title={blocked ?? undefined} className={PILL}>
          Cash out <span className="num">{worth !== undefined ? usd(worth) : ""}</span>
        </button>
      </footer>
    </article>
  );
}

function Value({ label, value, tone, sub }: { label: string; value: React.ReactNode; tone?: "up" | "down"; sub?: string | null }) {
  return (
    <div className="flex flex-col gap-[3px]">
      <dt className="text-[12px] leading-[15px] text-ink-2">{label}</dt>
      <dd className={`num text-[14px] leading-[17px] ${tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}`}>{value}</dd>
      {sub ? (
        <dd className="text-[11px] leading-[14px] text-ink-3">
          <Nums>{sub}</Nums>
        </dd>
      ) : null}
    </div>
  );
}

/**
 * Same card before the first bet (not in the mockup, which assumes open bets): the three most
 * balanced questions as suggestions, each one tap from a $10 ticket. Titled as suggestions so
 * nobody mistakes them for bets they already have.
 */
export function StarterStrip({
  markets,
  connected,
  onWhy,
}: {
  markets: readonly MarketSummary[];
  connected: boolean;
  onWhy: (market: MarketSummary, levels: Levels) => void;
}) {
  return (
    <Shell
      title="Start with one of these"
      count="closest to a coin flip · $10 each · no bets yet"
      link={connected ? { href: "/bets", label: "Open My bets" } : { href: "/intro", label: "How it works" }}
    >
      {markets.slice(0, 3).map((m) => (
        <StarterColumn key={m.symbol} market={m} onWhy={onWhy} />
      ))}
    </Shell>
  );
}

/**
 * Coin-flip levels for a suggestion, worked out from the live price (about ±5 %, chance ≈ 50 %) and
 * kept while the price moves within 50 % ± COIN_FLIP_DRIFT, then worked out again: the chance shown
 * always stays near a coin flip without the levels jumping on every tick.
 */
export function useCoinFlipLevels(market: MarketSummary): Levels {
  const [l, setL] = useState(() => coinFlipLevels(market.mark, market.tick));
  const p = chance(market.mark, l, "up");
  if (!straddles(l, market.mark) || !(Math.abs(p - 0.5) <= COIN_FLIP_DRIFT)) {
    const next = coinFlipLevels(market.mark, market.tick);
    if (!sameLevels(next, l)) setL(next);
  }
  return l;
}

function StarterColumn({ market, onWhy }: { market: MarketSummary; onWhy: (market: MarketSummary, levels: Levels) => void }) {
  const l = useCoinFlipLevels(market);
  const p = chance(market.mark, l, "up");
  // Live chance in, so the amounts are asked again as soon as the chance drifts (never a quote behind).
  const o = useTenDollarQuote(market.symbol, l, p)?.outcomes;
  const c = o ? outcomeCopy(10, o) : null;
  const mark = market.mark;
  return (
    <article className={`${s.col} ${s.whyHost} flex flex-col gap-3 px-5 sm:px-7`} aria-label={`Suggestion: ${market.symbol}, ${level(l.upper)} before ${level(l.lower)}`}>
      <ColumnHead symbol={market.symbol} now={price(mark, market.tick)} status="Suggested" live={false} />
      <ColumnQuestion target={l.upper} floor={l.lower} />
      <div className="flex flex-col gap-2">
        <RangeTrack progress={p} label={`${pct(p)} chance ${level(l.upper)} comes first`} />
        <RangeLabels lower={l.lower} upper={l.upper} mark={mark} upperWins />
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line">
        <dl className="flex gap-[22px]">
          <div className="flex flex-col gap-[3px]">
            <dt className="text-[12px] leading-[15px] text-ink-2">Chance</dt>
            <dd className="text-[14px] leading-[17px]">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => onWhy(market, l)}
                className={`${s.why} num block text-[14px] leading-[17px] text-ink`}
                aria-label={`${pct(p)} chance. Why ${pct(p)}?`}
                title={`Why ${pct(p)}? See the chance worked out`}
              >
                {pct(p)}
              </button>
            </dd>
          </div>
          <Value label="If right" value={c ? c.right : <Pending width={46} />} sub={c ? `get back ${c.backRight}` : null} tone="up" />
          <Value label="If wrong" value={c ? c.wrong : <Pending width={50} />} sub={c ? `get back ${c.backWrong}` : null} tone="down" />
        </dl>
        <Link href={betHref(market.symbol, l)} className={PILL}>
          Bet <span className="num">$10</span>
        </Link>
      </footer>
    </article>
  );
}
