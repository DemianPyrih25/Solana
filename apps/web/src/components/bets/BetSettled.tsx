"use client";

import { Shimmer } from "@/components/skeleton/Skeletons";
import Link from "next/link";
import { useState } from "react";
import type { BetView } from "@/lib/api/types";
import { isSettled } from "@/lib/bet-status";
import { level, pct, price, usd, usdSigned } from "@/lib/format";
import { useMarkets } from "@/lib/hooks/use-markets";
import { useQuote } from "@/lib/hooks/use-quote";
import { GRAIN_FILLS } from "@/lib/grain-fills";
import { outcomeCopy } from "@/lib/outcomes";
import { Art } from "../ui/Art";
import { Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { ArrowRight, ArrowUpRight, Check, Twitter } from "../ui/icons";
import { chanceAt, dayTimeUtc, floorOf, resultOf, settledKind, shortSig, sizeEstimate, targetOf, tickOf } from "./bet-math";
import { sameShapeLevels } from "@/lib/levels";
import { BetQuestionText, ExampleBadge } from "./bits";
import { Download, Link2, SlidersH } from "./icons";
import { ReplaySimulationButton, useDemoSimulation } from "./FastForward";

const solscanTx = (sig: string) => `https://solscan.io/tx/${encodeURIComponent(sig)}`;
const two = (n: number) => String(n).padStart(2, "0");
const hms = (iso: string) => {
  const d = new Date(iso);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
};
const hm = (iso: string) => hms(iso).slice(0, 5);

/** Swap sage and clay so the touch shader's touched line is the floor (lost bets). */
function swapped(which: "light" | "dark") {
  const u = GRAIN_FILLS["won.touchHero"][which] as Record<string, unknown>;
  return { u_up: u["u_down"] as string, u_down: u["u_up"] as string };
}

/**
 * The touch hero held at the mockup's frame (12 / M9): t = 6.9 s, 0.9 s after the touch, with the
 * ripple rings out around the dot — the moment of the result reads at a glance instead of a 10 s loop
 * that mostly shows the path still on its way. Lost bets mirror the lines (the path falls to the
 * bottom line, drawn in clay) so the touched line is the floor.
 */
const HERO_WON = { uniforms: { u_freeze: 6.9 } } as const;
/** Cashed out: no level was touched, so the frame stops with the path still on its way (no touch, no rings). */
const HERO_CASHED = { uniforms: { u_freeze: 4.0 } } as const;
/**
 * Cashed out at a loss: the same stopped frame, mirrored like a lost bet, so the path heads toward
 * the floor (the way the price went) instead of rising toward the target.
 */
const HERO_CASHED_DOWN = {
  uniforms: { ...swapped("light"), u_freeze: 4.0, u_target: 0.24, u_floor: 0.72 },
  darkUniforms: swapped("dark"),
} as const;
const HERO_LOST = {
  uniforms: { ...swapped("light"), u_freeze: 6.9, u_target: 0.24, u_floor: 0.72 },
  darkUniforms: swapped("dark"),
} as const;
/** Where that frame's path meets the line, as a share of the hero's width (12: x 884 of 1440). */
const TOUCH_X = 0.614;

/**
 * 12 App — Bet Won (X1pZRS) for every settled bet: the touch hero (target or floor touched), the
 * result with how it settled, share, receipt, bet again on the same shape at today's price, and the
 * strip of other bets. Lost and cashed-out bets use the same layout with their own words.
 */
export function BetSettled({ bet, all, suffix, mock, demo = false }: { bet: BetView; all: readonly BetView[]; suffix: string; mock: boolean; demo?: boolean }) {
  const simulated = useDemoSimulation(bet.id) !== null;
  const kind = settledKind(bet);
  const balanceName = demo ? "demo balance" : "Before balance";
  const markets = useMarkets();
  const market = markets.data?.markets.find((m) => m.symbol === bet.symbol) ?? null;
  const tick = tickOf(bet.symbol, market?.tick);
  const t = targetOf(bet);
  const f = floorOf(bet);
  const r = resultOf(bet);
  const back = bet.returned ?? null;
  const when = bet.settledAt ?? bet.openedAt;
  const won = kind === "won";
  const lost = kind === "lost";
  const touched = won ? t : lost ? f : null;
  const size = sizeEstimate(bet);
  const [copied, setCopied] = useState(false);
  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/b/${bet.code}` : `/b/${bet.code}`;
  const heroSwap = lost ? { uniforms: { ...swapped("light"), u_target: 0.25, u_floor: 0.7 }, darkUniforms: swapped("dark") } : {};
  const chip = won ? "Settled · target hit" : lost ? (bet.status === "LOST_LIQUIDATED" ? "Settled · closed by Phoenix" : "Settled · floor hit") : kind === "cashed" ? "Settled · cashed out" : "Not placed";
  const others = all.filter((b) => b.id !== bet.id);
  const stillOpen = others.filter((b) => !isSettled(b.status)).slice(0, 2);
  const alsoSettled = others.filter((b) => isSettled(b.status) && b.status !== "FAILED_OPEN").slice(0, 1);

  return (
    <div className="flex flex-col">
      {mock ? <ExampleBadge text="Example data for design review, not a real position" /> : null}

      {/* Touch Hero */}
      <section aria-label="How the price settled it" className="relative isolate h-[300px] border-b border-line md:h-[360px]">
        <Grain
          fill="won.touchHero"
          layer
          radius={0}
          {...(lost ? HERO_LOST : kind === "cashed" ? (back !== null && back < bet.stake ? HERO_CASHED_DOWN : HERO_CASHED) : HERO_WON)}
        />
        <div className="relative mx-auto h-full max-w-[1440px] px-5 md:px-[72px]">
          <span className="absolute left-5 top-6 inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-[12px] font-medium leading-[15px] text-ink-2 md:left-[72px]">
            <span aria-hidden="true" className={`size-[7px] rounded-full ${lost ? "bg-down" : kind === "cashed" ? "bg-ink-3" : "bg-up"}`} />
            {demo ? `Demo · ${chip}` : chip}
          </span>
          <span className="absolute top-[20%] whitespace-pre font-mono text-[12px] leading-4 text-up-text">
            {price(t, tick)}
            {"  "}target
          </span>
          <span className="absolute top-[78.3%] whitespace-pre font-mono text-[12px] leading-4 text-down-text">
            {price(f, tick)}
            {"  "}floor
          </span>
          {bet.entryPrice != null ? (
            <span className="absolute top-[62.8%] font-mono text-[12px] leading-4 text-ink-2">
              Placed at {price(bet.entryPrice, tick)} · {hm(bet.openedAt)} UTC
            </span>
          ) : null}
          {/* The path is an illustration (a shader), not the recorded price: say so. The labelled prices and times are the bet's real values. */}
          <span className="absolute bottom-4 right-5 max-w-[calc(100%-40px)] text-right text-[12px] leading-[15px] text-ink-2 md:bottom-10 md:right-[72px]">
            Illustrated path, not the recorded {bet.symbol} price · levels, entry and times are your bet&apos;s real values
          </span>
        </div>
        {touched !== null ? (
          // A child of the full-width hero (not the 1440 container), so it sits 33 px right of the touch dot at any width.
          <span
            className={`absolute right-5 font-mono text-[12px] leading-4 text-ink md:right-auto md:left-[var(--touch-x)] ${lost ? "top-[78.3%]" : "top-[20%]"}`}
            style={{ ["--touch-x" as string]: `calc(${TOUCH_X * 100}% + 33px)` }}
          >
            Touched {price(touched, tick)} · {hms(when)} UTC
          </span>
        ) : null}
      </section>

      {/* Won Body */}
      <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-12 px-5 py-9 md:px-[72px] lg:grid-cols-[minmax(0,488fr)_372px_340px]">
        <div className="flex flex-col gap-[22px]">
          <p className="flex flex-wrap items-center gap-2.5">
            <span aria-hidden="true" className={`flex size-[22px] items-center justify-center rounded-full ${lost ? "bg-down" : kind === "cashed" ? "bg-ink-3" : "bg-up"} text-on-ink`}>
              <Check size={12} strokeWidth={2.5} />
            </span>
            <span className="text-[12px] leading-[15px] text-ink-2 tabular-nums">
              {won ? "Bet won" : lost ? "Bet lost" : kind === "cashed" ? "Cashed out" : "Not placed"} · {dayTimeUtc(when)} UTC
            </span>
            <span className="text-[12px] leading-[15px] text-ink-3">
              ·&nbsp; you took a <span className="num">{pct(bet.chanceAtEntry)}</span> shot
            </span>
          </p>
          <h1 className="font-display text-[40px] leading-[1.05] tracking-[-1.8px] text-ink md:text-[54px]">
            <Nums>{won ? `${bet.symbol} touched ${level(t)}` : lost ? `${bet.symbol} touched ${level(f)}` : `${bet.symbol} ${level(t)}`}</Nums>
            <br />
            <span className="before-word">before</span>
            <span className="ml-3.5">
              <Nums>{won ? `${level(f)}.` : lost ? `${level(t)}.` : `${level(f)}?`}</Nums>
            </span>
          </h1>
          {back !== null ? (
            <p className="flex flex-wrap items-center gap-3">
              <span className="num text-[26px] leading-[32px] tracking-[-0.01em] text-ink">{usd(back)}</span>
              <span className="text-[16px] leading-[19px] text-ink-2">{won ? `paid to your ${balanceName}` : `back in your ${balanceName}`}</span>
              {r !== null ? (
                <span className={`num rounded-full px-2.5 py-1 text-[14px] leading-[17px] ${r >= 0 ? "bg-up-soft text-up-text" : "bg-down-soft text-down-text"}`}>{usdSigned(r)}</span>
              ) : null}
            </p>
          ) : null}
          <p className="max-w-[460px] text-[15px] leading-[1.55] text-ink-2">
            <Nums>
              {bet.statusLine ??
                (won
                  ? `Your ${usd(bet.stake).replace(/\.00$/, "")} stake came back as ${back !== null ? usd(back) : "the amount above"} the moment ${bet.symbol}'s Phoenix mark touched ${level(t)}. Nothing to claim; it is already in your balance.`
                  : "")}
            </Nums>
          </p>
          <div className="flex flex-wrap items-center gap-5 pt-1.5">
            <Link href={`/m/${bet.symbol}?u=${bet.upper}&l=${bet.lower}&d=${bet.direction}&s=${Math.round(bet.stake)}`} className="btn btn-primary px-[26px] py-[14px] text-[15px] leading-[18px]">
              Bet again
            </Link>
            {!demo && (bet.closeSig || bet.openSig) ? (
              <a
                href={bet.closeUrl ?? (bet.closeSig ? solscanTx(bet.closeSig) : (bet.openUrl ?? solscanTx(bet.openSig ?? "")))}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 text-[14px] font-medium leading-[17px] text-ink hover:underline hover:underline-offset-4"
              >
                View on Solscan <ArrowUpRight size={14} />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            ) : null}
          </div>
        </div>

        <section aria-labelledby="facts-title" className="flex flex-col">
          <h2 id="facts-title" className="t-label">
            How it settled
          </h2>
          <dl>
            <Fact k="Your bet" v={`${level(t)} before ${level(f)}`} />
            <Fact k="Entry" v={`${bet.entryPrice != null ? `${price(bet.entryPrice, tick)} · ` : ""}${pct(bet.chanceAtEntry)} chance`} />
            <Fact k="Stake" v={usd(bet.stake)} />
            <Fact k="Settled by" v={touched !== null && simulated ? `Simulated path ${price(touched, tick)} (demo)` : touched !== null ? `Phoenix ${bet.symbol} mark ${price(touched, tick)}` : kind === "cashed" ? "Your cash-out" : "—"} />
            <Fact k={touched !== null ? "Touched at" : "Closed at"} v={`${dayTimeUtc(when)}:${hms(when).slice(6)} UTC`} />
            <Fact
              k="Position"
              v={`isolated ${bet.direction === "up" ? "long" : "short"}${won ? ` · closed at TP ${level(t)}` : lost && bet.status === "LOST_STOP" ? ` · closed at SL ${level(f)}` : ""}${size ? ` · ≈${size.leverage.toFixed(1)}×` : ""}`}
            />
            <Fact k="Paid out" v={back !== null ? `${usd(back)} (${usdSigned(back - bet.stake)})` : "—"} tone={r === null ? undefined : r >= 0 ? "up" : "down"} />
            {bet.closeSig ? (
              <Fact
                k="Transaction"
                v={
                  <a href={bet.closeUrl ?? solscanTx(bet.closeSig)} target="_blank" rel="noreferrer" className="font-mono text-[12.5px] hover:underline hover:underline-offset-4">
                    {shortSig(bet.closeSig)}
                  </a>
                }
              />
            ) : null}
          </dl>
        </section>

        {demo ? (
          <section aria-labelledby="demo-note-title" className="flex flex-col gap-3 self-start rounded-[12px] border border-line bg-card p-5">
            <h2 id="demo-note-title" className="t-label">
              Demo bet
            </h2>
            <p className="font-display text-[20px] leading-6 tracking-[-0.4px] text-ink">
              {simulated ? "Settled by a Fast-forward simulation, with demo money." : "Settled on the live Phoenix price, with demo money."}
            </p>
            <p className="text-[13px] leading-[1.5] text-ink-2">
              Nothing was signed or sent on-chain, so there is no receipt or share link. Demo bets never show on the proof page and are not ranked on the leaderboard.
              {simulated ? " The path was one simulated random walk from the live price with the asset's real volatility, not real prices." : ""}
            </p>
            <ReplaySimulationButton betId={bet.id} />
          </section>
        ) : (
        <section aria-labelledby="share-title" className="flex flex-col gap-3.5">
          <h2 id="share-title" className="t-label">
            {won ? "Share this win" : "Share this call"}
          </h2>
          <Link href={`/b/${bet.code}`} className="flex flex-col overflow-hidden rounded-[12px] border border-line bg-card">
            <span className="relative block h-[150px]">
              <Art name="share" small className="absolute inset-0 size-full" />
              <span className="absolute left-3 top-3 rounded-full bg-ink px-2.5 py-1 text-[12px] font-medium leading-[15px] tracking-[0.01em] text-on-ink">
                <Nums>
                  {won ? "Won" : lost ? "Lost" : "Settled"}
                  {r !== null ? ` · ${usdSigned(r)}` : ""}
                </Nums>
              </span>
            </span>
            <span className="flex flex-col gap-1.5 px-4 pb-4 pt-3.5">
              <span className="font-display text-[20px] leading-6 tracking-[-0.4px] text-ink">
                I called {bet.symbol} <span className="num">{level(t)}</span> before <span className="num">{level(f)}</span>.
              </span>
              <span className="text-[12px] leading-[15px] text-ink-2">
                <Nums>
                  Taken at {pct(bet.chanceAtEntry)} · {usd(bet.stake).replace(/\.00$/, "")} → {back !== null ? usd(back) : "—"}
                </Nums>
              </span>
              <span className="truncate font-mono text-[12px] leading-4 text-ink-3">{shareUrl.replace(/^https?:\/\//, "")}</span>
            </span>
          </Link>
          <div className="grid grid-cols-3 gap-2">
            <a
              href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(`I called ${bet.symbol} ${level(t)} before ${level(f)}.`)}&url=${encodeURIComponent(shareUrl)}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-9 items-center justify-center gap-2 rounded-full text-[13px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1"
            >
              <Twitter size={14} /> Post
            </a>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(shareUrl).then(() => setCopied(true));
              }}
              className="flex h-9 items-center justify-center gap-2 rounded-full text-[13px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1"
            >
              <Link2 size={14} /> {copied ? "Copied" : "Copy link"}
            </button>
            <a
              href={`/api/og?code=${encodeURIComponent(bet.code)}`}
              download={`before-${bet.code}.png`}
              className="flex h-9 items-center justify-center gap-2 rounded-full text-[13px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1"
            >
              <Download size={14} /> Save image
            </a>
          </div>
        </section>
        )}
      </div>

      {/* After Row */}
      <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-8 px-5 pb-10 pt-2 md:px-[72px] lg:grid-cols-[600fr_664fr]">
        <section aria-labelledby="receipt-title" className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="receipt-title" className="t-label">
              {demo ? "Summary · Demo" : "Receipt · Settled"}
            </h2>
            {bet.closeSig ? <span className="font-mono text-[12px] leading-4 text-ink-3">tx {shortSig(bet.closeSig)} · finalized</span> : null}
          </div>
          <Grain fill="won.receiptImage" className="relative h-[300px] border border-line" {...heroSwap}>
            <span className="absolute bottom-[28px] left-5 inline-flex max-w-[calc(100%-40px)] items-center gap-2 rounded-full border border-line bg-glass px-3 py-[7px] text-[12px] leading-[15px] text-ink">
              <span aria-hidden="true" className={`size-[7px] shrink-0 rounded-full ${lost ? "bg-down" : "bg-up"}`} />
              <span className="truncate tabular-nums">
                <Nums>
                  {usd(bet.stake)} in · {back !== null ? usd(back) : "—"} out · {dayTimeUtc(when)}:{hms(when).slice(6)} UTC
                </Nums>
              </span>
            </span>
          </Grain>
        </section>
        {market ? <BetAgain bet={bet} mark={market.mark} tick={market.tick} /> : <Shimmer className="h-[328px] rounded-[14px]" />}
      </div>

      {stillOpen.length || alsoSettled.length ? (
        <div className="mx-auto w-full max-w-[1440px] px-5 pb-8 md:px-[72px]">
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-2 rounded-[12px] border border-line bg-card px-5 py-3.5">
            {stillOpen.length ? <span className="t-label">Still open</span> : null}
            {stillOpen.map((b) => (
              <StripItem key={b.id} b={b} suffix={suffix} value={b.cashOutValue != null ? usd(b.cashOutValue) : "—"} />
            ))}
            {stillOpen.length && alsoSettled.length ? <span aria-hidden="true" className="h-[18px] w-px bg-line" /> : null}
            {alsoSettled.length ? <span className="t-label">Also settled</span> : null}
            {alsoSettled.map((b) => (
              <StripItem key={b.id} b={b} suffix={suffix} value={b.returned != null ? `paid ${usd(b.returned)}` : "—"} tone={(resultOf(b) ?? 0) >= 0 ? "up" : "down"} />
            ))}
            <span className="flex-1" />
            <Link href={`/bets${suffix}`} className="flex items-center gap-1 text-[13px] font-medium leading-4 text-ink hover:underline hover:underline-offset-4">
              My bets <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Fact({ k, v, tone }: { k: string; v: React.ReactNode; tone?: "up" | "down" }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-2.5">
      <dt className="text-[13px] leading-4 text-ink-3">{k}</dt>
      <dd className={`text-right text-[13px] leading-4 tabular-nums ${tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}`}>
        <Nums>{v}</Nums>
      </dd>
    </div>
  );
}

function StripItem({ b, suffix, value, tone }: { b: BetView; suffix: string; value: string; tone?: "up" | "down" }) {
  return (
    <Link href={`/bets/${encodeURIComponent(b.id)}${suffix}`} className="flex items-center gap-2 hover:opacity-80">
      <span className="text-[13px] font-medium leading-4 text-ink">{b.symbol}</span>
      <span className="text-[12px] leading-[15px] text-ink-2">
        <span className="num">{level(targetOf(b))}</span> before <span className="num">{level(floorOf(b))}</span>
      </span>
      <span className={`text-[12px] leading-[15px] ${tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}`}>
        <Nums>{value}</Nums>
      </span>
    </Link>
  );
}

/** "Bet again on the same levels": the same distances, moved to today's price, with a live quote. */
function BetAgain({ bet, mark, tick }: { bet: BetView; mark: number; tick: number }) {
  // Same distances from entry, moved to today's mark on a round grid ($53,000 / $44,000, not $53,058 / $44,058).
  const { upper, lower } = sameShapeLevels(bet.entryPrice ?? mark, bet.upper, bet.lower, mark, tick);
  const levels = { direction: bet.direction, upper, lower };
  const q = useQuote(upper > mark && lower < mark ? { symbol: bet.symbol, direction: bet.direction, upper, lower, stake: 10 } : null);
  const c = q.data?.chance ?? chanceAt(levels, mark);
  const out = q.data?.outcomes;
  // One outcome format (user fix #11): profit / loss first, "get back" under it.
  const copy = out ? outcomeCopy(10, out) : null;
  const t = targetOf(levels);
  const f = floorOf(levels);
  const href = `/m/${bet.symbol}?u=${upper}&l=${lower}&d=${bet.direction}&s=10`;
  return (
    <section aria-labelledby="again-title" className="flex flex-col gap-3.5">
      <h2 id="again-title" className="t-label">
        Bet again on the same levels
      </h2>
      <div className="flex min-h-[300px] flex-col gap-[18px] rounded-[14px] border border-line bg-card px-[26px] py-6">
        <p className="flex flex-wrap items-end gap-x-[9px] font-display text-[32px] leading-[1.1] tracking-[-0.8px]">
          <span className="text-ink">Will {bet.symbol} hit</span>
          <BetQuestionText bet={levels} size={32} tracking={-0.8} gap={9} lineHeight={1.1} tinted />
        </p>
        <p className="text-[14px] leading-[1.5] text-ink-2">
          <Nums>
            Same shape as this bet, moved to today&apos;s {price(mark, tick)}: {price(Math.abs(t - mark), tick).replace(/\.00$/, "")} {t >= mark ? "up" : "down"} to the target,{" "}
            {price(Math.abs(mark - f), tick).replace(/\.00$/, "")} {f < mark ? "down" : "up"} to the {bet.direction === "up" ? "floor" : "ceiling"}.
          </Nums>
        </p>
        <dl className="grid grid-cols-3">
          {/* Chance and both payouts from the same live quote: shown together, or all pending / all "—". */}
          <Num k="Chance" v={out ? pct(c) : q.error ? "—" : "…"} />
          <Num k="If right" v={copy ? copy.right : q.error ? "—" : "…"} sub={copy ? `get back ${copy.backRight}` : undefined} tone="up" />
          <Num k="If wrong" v={copy ? copy.wrong : q.error ? "—" : "…"} sub={copy ? `get back ${copy.backWrong}` : undefined} tone="down" />
        </dl>
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-4">
          <Link href={href} className="btn btn-primary px-6 py-[13px]">
            <span>
              <Nums>
                Bet $10 · {level(t)} before {level(f)}
              </Nums>
            </span>
          </Link>
          <Link href={href} className="flex items-center gap-1.5 text-[14px] font-medium leading-[17px] text-ink hover:underline hover:underline-offset-4">
            Adjust levels <SlidersH size={14} />
          </Link>
          <span className="flex-1" />
          <span className="font-mono text-[12px] leading-4 text-ink-3">
            {Math.abs(mark - f).toFixed(2)} ÷ ({Math.abs(t - mark).toFixed(2)} + {Math.abs(mark - f).toFixed(2)})
          </span>
        </div>
      </div>
    </section>
  );
}

function Num({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[12px] leading-[15px] text-ink-3">{k}</dt>
      <dd className={`t-kpi ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{v}</dd>
      {sub ? (
        <dd className="text-[12px] leading-[15px] text-ink-3">
          <Nums>{sub}</Nums>
        </dd>
      ) : null}
    </div>
  );
}
