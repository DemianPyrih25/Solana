"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { MyBetView } from "@/lib/api-types";
import type { BetView } from "@/lib/api/types";
import { level, pct, price, shortAddress, usd, usdShort } from "@/lib/format";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { useMarkets } from "@/lib/hooks/use-markets";
import { useQuote } from "@/lib/hooks/use-quote";
import { chance as chanceOf, snap, type Direction } from "@/lib/levels";
import { Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { Art } from "../ui/Art";
import { Check, Close, Ticket, Twitter } from "../ui/icons";
import { Arrow, Download, ExternalArrow, LinkIcon, RotateCcw, ShareIcon, SlidersHorizontal } from "./icons";
import { useMyBets } from "../bets/use-my-bets";
import { WhyChanceTrigger } from "../why/WhyChanceTrigger";
import { BlinkStrip, bare, useShareUrl, useCopy, xIntent } from "./share";

/**
 * The touch shader at the mockup's frame: t = 6.9 s is 0.9 s after the touch, with the ripple rings
 * out and the dot haloed (u_freeze; the field still drifts). Live, the 10 s loop spends most of its
 * time before the touch, so the hero rarely matched 12 / M9.
 */
const TOUCH_FROZEN = { u_freeze: 6.9 } as const;
/** Where that frame's path touches the target (u_touchX 0.62 + the cycle-0 jitter), as a share of the width (12: x 884 of 1440). */
const TOUCH_X = 0.614;

const utc = (iso: string | null, withSeconds = false) =>
  iso
    ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", ...(withSeconds ? { second: "2-digit" } : {}), hour12: false, timeZone: "UTC" }) + " UTC"
    : "—";
const time = (iso: string | null, withSeconds = false) =>
  iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", ...(withSeconds ? { second: "2-digit" } : {}), hour12: false, timeZone: "UTC" }) + " UTC" : "";

export interface BetWonProps {
  /** A settled bet whose target came first (status "won"). */
  readonly bet: MyBetView;
  /** Today's mark, for "Bet again on the same levels" (same shape, moved to now). */
  readonly mark: number;
  readonly tick?: number;
  /** Wallet balance before → after, when known. */
  readonly wallet?: { before: number; after: number } | undefined;
  /** Optional strip of the user's other bets (12 "Open bets strip"), rendered by the bets screen. */
  readonly strip?: ReactNode;
  readonly onClose?: () => void;
}

/** "Same shape, moved to today": target and stop keep their distance from entry. */
function again(bet: MyBetView, mark: number, tick: number) {
  const entry = bet.entryPrice ?? (bet.direction === "up" ? bet.lower : bet.upper);
  // Round the distances to a "nice" step (~1 % of the price, a power of ten): $8.17 → $8 on SOL.
  const nice = Math.max(tick, 10 ** Math.round(Math.log10(mark / 100)));
  const round = (d: number) => Math.max(nice, Math.round(Math.abs(d) / nice) * nice) * Math.sign(d);
  // Levels land on the same "nice" grid ($69, $57 — not $69.47, $57.47), so they read like the
  // mockup's round prices and don't shift (and re-quote) on every tick of the live mark.
  const onGrid = (p: number) => snap(Math.round(p / nice) * nice, tick);
  const target = onGrid(mark + round(bet.target - entry));
  const stop = onGrid(mark - round(entry - bet.stop));
  const direction: Direction = bet.direction;
  const levels = { upper: Math.max(target, stop), lower: Math.min(target, stop) };
  return { target, stop, levels, direction, chance: chanceOf(mark, levels, direction), href: `/m/${bet.symbol}?u=${levels.upper}&l=${levels.lower}&d=${direction}&s=${bet.stake}` };
}

/** 12 "Bet Won" (X1pZRS / eq53S) and M9 (y1f2M). Paid automatically: nothing to claim. */
export function BetWon(props: BetWonProps) {
  const desktop = useMediaQuery("(min-width: 768px)", true);
  return desktop ? <Desktop {...props} /> : <Phone {...props} />;
}

/**
 * Today's live mark for "Bet again" (falls back to the prop). The engine quotes at the live price, so
 * the shifted levels must straddle it — a stale mark would ask for levels the quote rejects and
 * leave If right / If wrong empty.
 */
function useLiveMark(symbol: string, fallback: number): number {
  return useLiveMarkState(symbol, fallback).mark;
}

/** The mark plus whether it is final for quoting: the live one, or the fallback once markets answered without it. */
function useLiveMarkState(symbol: string, fallback: number): { mark: number; settled: boolean } {
  const markets = useMarkets();
  const m = markets.data?.markets.find((x) => x.symbol === symbol)?.mark;
  const live = typeof m === "number" && Number.isFinite(m) && m > 0;
  return { mark: live ? m : fallback, settled: live || !markets.loading };
}

function Desktop({ bet, mark: markProp, tick = 0.01, wallet, strip }: BetWonProps) {
  const paid = bet.returned ?? bet.getBackIfTarget;
  const profit = bet.result ?? paid - bet.stake;
  const url = useShareUrl(bet.code);
  const [copied, copy] = useCopy();
  const live = useLiveMarkState(bet.symbol, markProp);
  const mark = live.mark;
  const a = again(bet, mark, tick);
  // Quote only once today's mark is known: levels shifted from a stale mark may not straddle the
  // live price, and the engine would answer 422 before the retry with the live mark succeeds.
  const quote = useQuote(live.settled ? { symbol: bet.symbol, direction: a.direction, upper: a.levels.upper, lower: a.levels.lower, stake: bet.stake } : null);
  const q = quote.data;
  const solscan = bet.closeUrl ?? bet.openUrl;
  const sig = bet.closeSig ?? bet.openSig;
  const text = `I called ${bet.symbol} ${level(bet.target)} before ${level(bet.stop)} at ${pct(bet.chanceAtEntry)} and won ${usd(profit)} on Before.`;
  const side = bet.direction === "up" ? "long" : "short";
  return (
    <div className="flex flex-col">
      {/* Hero: the path touching the target */}
      <Grain fill="won.touchHero" uniforms={TOUCH_FROZEN} radius={0} className="h-[360px] w-full">
        <p className="absolute left-[72px] top-6 flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-[12px] font-medium leading-[15px] text-ink-2">
          <span className="size-1.5 rounded-full bg-up" /> Settled · target hit
        </p>
        <p className="absolute left-[72px] top-[72px] font-mono text-[12px] leading-4 text-up-text">{price(bet.target, tick)}&nbsp;&nbsp;target</p>
        <p className="absolute top-[72px] font-mono text-[12px] leading-4 text-ink" style={{ left: `calc(${TOUCH_X * 100}% + 33px)` }}>
          Touched {price(bet.target, tick)} · {time(bet.settledAt, true)}
        </p>
        {bet.entryPrice !== null ? (
          <p className="absolute left-[72px] top-[226px] font-mono text-[12px] text-ink-2">
            Placed at {price(bet.entryPrice, tick)} · {time(bet.openedAt)}
          </p>
        ) : null}
        <p className="absolute left-[72px] top-[282px] font-mono text-[12px] text-down-text">{price(bet.stop, tick)}&nbsp;&nbsp;floor</p>
        <p className="absolute bottom-10 right-[126px] text-[12px] leading-[15px] text-ink-2">
          Phoenix {bet.symbol} mark price{bet.settledAt ? `, ${new Date(bet.settledAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : ""} · settles on first touch
        </p>
      </Grain>

      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-12 px-8 py-9 xl:px-[72px]">
        <div className="flex flex-col gap-12 lg:flex-row">
          {/* Left */}
          <div className="flex min-w-0 flex-1 flex-col gap-[22px]">
            <p className="flex items-center gap-2.5 text-[12px] leading-[15px] text-ink-2 tabular-nums">
              <span className="flex size-[22px] items-center justify-center rounded-full bg-up text-on-ink">
                <Check size={12} />
              </span>
              Bet won · {utc(bet.settledAt)}
              <span className="text-ink-3">
                ·&nbsp; you took a <span className="num">{pct(bet.chanceAtEntry)}</span> shot
              </span>
            </p>
            <h1 className="font-display text-[54px] leading-[1.05] tracking-[-1.8px] text-ink">
              {bet.symbol} touched <span className="num">{level(bet.target)}</span>
              <br />
              <span className="before-word">before</span> <span className="num">{level(bet.stop)}</span>.
            </h1>
            <p className="flex items-center gap-3">
              <span className="num text-[26px] leading-[31px] text-ink">{usd(paid)}</span>
              <span className="text-[16px] text-ink-2">paid to your Before balance</span>
              <span className="num rounded-full bg-up-soft px-2.5 py-1 text-[14px] leading-[17px] text-up-text">+{usd(profit)}</span>
            </p>
            <p className="max-w-[460px] text-[15px] leading-[1.55] text-ink-2">
              Your <span className="num">{usdShort(bet.stake)}</span> stake came back as <span className="num">{usd(paid)}</span> the moment {bet.symbol}&apos;s Phoenix mark touched{" "}
              <span className="num">{level(bet.target)}</span>. Nothing to claim; it is already in your balance.
            </p>
            <div className="flex items-center gap-5 pt-1.5">
              <Link href={a.href} className="btn btn-primary h-[46px] px-[26px] py-0 text-[15px]">
                Bet again
              </Link>
              {solscan ? (
                <a href={solscan} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-[14px] font-medium text-ink hover:underline">
                  View on Solscan <ExternalArrow size={13} />
                </a>
              ) : null}
            </div>
          </div>

          {/* How it settled */}
          <section aria-labelledby="settled-title" className="flex w-full flex-col lg:w-[372px] lg:shrink-0">
            <h2 id="settled-title" className="text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-3">
              How it settled
            </h2>
            <dl>
              <Fact k="Your bet" v={`${level(bet.target)} before ${level(bet.stop)}`} />
              <Fact k="Entry" v={`${bet.entryPrice !== null ? price(bet.entryPrice, tick) : "—"} · ${pct(bet.chanceAtEntry)} chance`} />
              <Fact k="Stake" v={usd(bet.stake)} />
              <Fact k="Settled by" v={`Phoenix ${bet.symbol} mark ${price(bet.target, tick)}`} />
              <Fact k="Touched at" v={utc(bet.settledAt, true)} />
              <Fact k="Position" v={`isolated ${side} · closed at TP ${level(bet.target)}`} />
              <Fact k="Paid out" v={`${usd(paid)} (+${usd(profit)})`} tone="up" />
              {wallet ? <Fact k="Wallet" v={<><span className="num">{usd(wallet.before)}</span> <Arrow /> <span className="num">{usd(wallet.after)}</span></>} /> : null}
              <Fact k="Transaction" v={sig ? shortAddress(sig) : "—"} mono />
            </dl>
          </section>

          {/* Share this win */}
          <section aria-labelledby="share-win" className="flex w-full flex-col gap-3.5 lg:w-[340px] lg:shrink-0">
            <h2 id="share-win" className="text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-3">
              Share this win
            </h2>
            <figure className="overflow-hidden rounded-btn border border-line bg-card">
              <div className="relative h-[150px]">
                <Art name="share" small className="absolute inset-0 size-full object-cover" />
                <span className="absolute left-3 top-3 rounded-full bg-ink px-2.5 py-1 text-[12px] font-medium leading-[15px] tracking-[0.12px] text-on-ink">
                  Won · <span className="num">+{usd(profit)}</span>
                </span>
              </div>
              <figcaption className="flex flex-col gap-1.5 px-4 pb-4 pt-3.5">
                <p className="font-display text-[20px] leading-6 tracking-[-0.4px] text-ink">
                  I called {bet.symbol} <span className="num">{level(bet.target)}</span> before <span className="num">{level(bet.stop)}</span>.
                </p>
                <p className="text-[12px] leading-[15px] text-ink-2">
                  <Nums>
                    Taken at {pct(bet.chanceAtEntry)} · {usdShort(bet.stake)} <Arrow /> {usd(paid)}
                  </Nums>
                </p>
                <p className="font-mono text-[12px] leading-4 text-ink-3">{bare(url)}</p>
              </figcaption>
            </figure>
            <div className="flex gap-2">
              <a href={xIntent(text, url)} target="_blank" rel="noreferrer" className="flex h-9 flex-1 items-center justify-center gap-2 rounded-full border border-line-2 text-[13px] font-medium text-ink hover:bg-ink-a1">
                <Twitter size={14} /> Post
              </a>
              <button type="button" onClick={() => copy(url)} className="flex h-9 flex-1 items-center justify-center gap-2 rounded-full border border-line-2 text-[13px] font-medium text-ink hover:bg-ink-a1">
                <LinkIcon size={14} /> {copied ? "Copied" : "Copy link"}
              </button>
              <a href={`/api/og/${bet.code}`} download={`before-${bet.code}.png`} className="flex h-9 flex-1 items-center justify-center gap-2 rounded-full border border-line-2 text-[13px] font-medium text-ink hover:bg-ink-a1">
                <Download size={14} /> Save image
              </a>
            </div>
          </section>
        </div>

        {/* After: receipt + bet again */}
        <div className="flex flex-col gap-8 lg:flex-row">
          <section aria-labelledby="receipt-settled" className="flex w-full flex-col gap-3 lg:w-[600px] lg:shrink-0">
            <div className="flex items-center justify-between text-ink-3">
              <h2 id="receipt-settled" className="text-[12px] font-medium leading-[15px] tracking-[0.12px]">
                Receipt · Settled
              </h2>
              <span className="font-mono text-[12px] leading-4">{sig ? `tx ${shortAddress(sig)} · finalized` : "finalized"}</span>
            </div>
            <Grain fill="won.receiptImage" className="h-[300px] w-full border border-line">
              <p className="absolute bottom-[27px] left-5 flex items-center gap-2 rounded-full border border-line bg-glass px-3 py-[7px] text-[12px] leading-[15px] text-ink tabular-nums">
                <span className="size-1.5 rounded-full bg-up" />{" "}
                <span>
                  <Nums>
                    {usd(bet.stake)} in · {usd(paid)} out · {utc(bet.settledAt, true)}
                  </Nums>
                </span>
              </p>
            </Grain>
          </section>
          <section aria-labelledby="bet-again" className="flex min-w-0 flex-1 flex-col gap-3">
            <h2 id="bet-again" className="text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-3">
              Bet again on the same levels
            </h2>
            <div className="flex flex-1 flex-col gap-[18px] rounded-card border border-line bg-card px-[26px] py-6">
              <p className="font-display text-[32px] leading-[1.1] tracking-[-0.8px] text-ink">
                Will {bet.symbol} hit <span className="num text-up">{level(a.target)}</span> <span className="before-word">before</span>{" "}
                <span className="text-down">
                  <span className="num">{level(a.stop)}</span>?
                </span>
              </p>
              <p className="text-[14px] leading-[1.5] text-ink-2">
                <Nums>
                Same shape as the bet you just won, moved to today&apos;s {price(mark, tick)}: {usdShort(Math.abs(a.target - mark))} {a.target >= mark ? "up" : "down"} to the target, {usdShort(Math.abs(mark - a.stop))} {a.stop < mark ? "down" : "up"} to the {a.direction === "up" ? "floor" : "ceiling"}.
                </Nums>
              </p>
              {/* Chance and both payouts come from the same live quote, so they appear (or stay pending) together. */}
              <dl className="grid grid-cols-3 gap-4" aria-busy={!q}>
                <Num k="Chance" v={q ? pct(q.chance) : quote.error ? "—" : null} />
                <Num k="If right" v={q ? usd(q.outcomes.getBackIfTarget) : quote.error ? "—" : null} tone="up" />
                <Num k="If wrong" v={q ? `−${usd(bet.stake - q.outcomes.getBackIfStop)}` : quote.error ? "—" : null} tone="down" />
              </dl>
              <div className="mt-auto flex flex-wrap items-center gap-4">
                <Link href={a.href} className="btn btn-primary h-[43px] px-6 py-0 text-[14px]">
                  <span>
                    Bet <span className="num">{usdShort(bet.stake)}</span> · <span className="num">{level(a.target)}</span> before{" "}
                    <span className="num">{level(a.stop)}</span>
                  </span>
                </Link>
                <Link href={a.href} className="flex items-center gap-1.5 text-[14px] font-medium text-ink hover:underline">
                  Adjust levels <SlidersHorizontal size={14} />
                </Link>
                {/* The formula is itself the "Why X%?" trigger (req. C) — no extra link beside it, as in 12. */}
                <WhyChanceTrigger symbol={bet.symbol} direction={a.direction} upper={a.levels.upper} lower={a.levels.lower} stake={bet.stake} chance={q?.chance ?? a.chance} quote={q} ctaHref={a.href} ctaLabel={`Bet ${usdShort(bet.stake)} on these levels`}>
                  {(open) => (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`Why ${pct(q?.chance ?? a.chance)}? ${fmtGap(mark - a.stop)} divided by ${fmtGap(a.target - mark)} plus ${fmtGap(mark - a.stop)}`}
                      title="Why this chance?"
                      onClick={open}
                      className="ml-auto rounded-xs font-mono text-[12px] leading-4 text-ink-3 underline decoration-transparent underline-offset-4 transition-colors hover:text-ink hover:decoration-line-2"
                    >
                      {fmtGap(mark - a.stop)} ÷ ({fmtGap(a.target - mark)} + {fmtGap(mark - a.stop)})
                    </button>
                  )}
                </WhyChanceTrigger>
              </div>
            </div>
          </section>
        </div>

        {strip ?? <OtherBets exclude={bet.id} />}
      </div>
    </div>
  );
}

const fmtGap = (d: number) => Math.abs(d).toLocaleString("en-US", { maximumFractionDigits: 2 });

function Fact({ k, v, tone, mono = false }: { k: string; v: ReactNode; tone?: "up"; mono?: boolean }) {
  return (
    <div className="flex h-9 items-center justify-between gap-3 border-b border-line">
      <dt className="text-[13px] leading-4 text-ink-3">{k}</dt>
      <dd className={`${mono ? "font-mono text-[12.5px]" : "text-[13px] tabular-nums"} leading-4 ${tone === "up" ? "text-up-text" : "text-ink"}`}>{mono ? v : <Nums>{v}</Nums>}</dd>
    </div>
  );
}

function Num({ k, v, tone }: { k: string; v: string | null; tone?: "up" | "down" }) {
  const quiet = v === "—";
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[12px] leading-[15px] text-ink-3">{k}</dt>
      <dd className={`num font-medium tracking-[-0.24px] ${quiet ? "text-[24px] leading-[29px] text-ink-3" : `text-[24px] leading-[29px] ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}`}>
        {v === null ? <span className="inline-block h-[22px] w-20 animate-pulse rounded-xs bg-ink-a1 align-middle" aria-label="Loading" /> : v}
      </dd>
    </div>
  );
}

const OPEN_STATUSES = new Set<BetView["status"]>(["OPEN", "NEAR_TARGET", "NEAR_STOP", "TRIGGER_STUCK", "LIQ_RISK", "LONG_OPEN"]);
const SETTLED_STATUSES = new Set<BetView["status"]>(["WON", "LOST_STOP", "LOST_LIQUIDATED", "CASHED_OUT", "CLOSED_EXTERNALLY", "CLOSED_BY_EXCHANGE"]);
const levelsOf = (b: BetView) => (b.direction === "up" ? `${level(b.upper)} before ${level(b.lower)}` : `${level(b.lower)} before ${level(b.upper)}`);

/** 12 "Open bets strip": Still open … | Also settled … | My bets →, from the wallet's own bets. */
function OtherBets({ exclude }: { exclude: string }) {
  const { bets } = useMyBets();
  const all = (bets.data?.bets ?? []).filter((b) => b.id !== exclude);
  const open = all.filter((b) => OPEN_STATUSES.has(b.status)).slice(0, 2);
  const settled = all.filter((b) => SETTLED_STATUSES.has(b.status)).slice(0, open.length ? 1 : 2);
  return (
    <nav aria-label="Your other bets" className="flex min-h-[46px] flex-wrap items-center gap-x-5 gap-y-2 rounded-btn border border-line bg-card px-5 py-3">
      {open.length ? (
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] leading-4">
          <li className="text-ink-3">Still open</li>
          {open.map((b) => (
            <li key={b.id} className="flex items-center gap-2">
              <span className="font-medium text-ink">{b.symbol}</span>
              <span className="text-ink-2">
                <Nums>{levelsOf(b)}</Nums>
              </span>
              {b.cashOutValue !== undefined ? <span className="num text-ink">{usd(b.cashOutValue)}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {open.length && settled.length ? <span aria-hidden="true" className="h-4 w-px bg-line-2" /> : null}
      {settled.length ? (
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] leading-4">
          <li className="text-ink-3">Also settled</li>
          {settled.map((b) => {
            const back = b.returned ?? null;
            const won = back !== null && back >= b.stake;
            return (
              <li key={b.id} className="flex items-center gap-2">
                <span className="font-medium text-ink">{b.symbol}</span>
                <span className="text-ink-2">
                  <Nums>{levelsOf(b)}</Nums>
                </span>
                {back !== null ? (
                  <span className={won ? "text-up-text" : "text-down-text"}>
                    <Nums>{won ? `paid ${usd(back)}` : `−${usd(b.stake - back)}`}</Nums>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {!open.length && !settled.length ? (
        <p className="text-[13px] leading-4 text-ink-3">{bets.loading ? "Loading your other bets…" : "No other bets right now."}</p>
      ) : null}
      <span className="ml-auto flex items-center gap-5">
        {!open.length && !bets.loading ? (
          <Link href="/markets" className="text-[13px] font-medium text-ink-2 hover:text-ink hover:underline">
            Browse markets
          </Link>
        ) : null}
        <Link href="/bets" className="flex items-center gap-1 text-[13px] font-medium text-ink hover:underline">
          My bets <Arrow spoken="" />
        </Link>
      </span>
    </nav>
  );
}

// ------------------------------------------------------------------------------- phone (M9)

function Phone({ bet, mark: markProp, tick = 0.01, onClose }: BetWonProps) {
  const paid = bet.returned ?? bet.getBackIfTarget;
  const profit = bet.result ?? paid - bet.stake;
  const url = useShareUrl(bet.code);
  const a = again(bet, useLiveMark(bet.symbol, markProp), tick);
  const [, copy] = useCopy();
  const text = `I called ${bet.symbol} ${level(bet.target)} before ${level(bet.stop)} at ${pct(bet.chanceAtEntry)} and won ${usd(profit)} on Before.`;
  const share = () => {
    if (typeof navigator.share === "function") void navigator.share({ title: bet.question, text, url }).catch(() => undefined);
    else copy(url);
  };
  return (
    <div className="flex min-h-[100dvh] flex-col pb-[30px]">
      <div className="flex flex-col gap-[22px] px-5 pt-[max(4px,env(safe-area-inset-top))]">
        <div className="flex h-10 items-center justify-between">
          <p className="text-[12px] leading-[15px] text-ink-3">Paid automatically · nothing to claim</p>
          {onClose ? (
            <button type="button" aria-label="Close" onClick={onClose} className="flex size-10 items-center justify-center rounded-full border border-line-2 text-ink">
              <Close size={18} />
            </button>
          ) : (
            <Link href="/bets" aria-label="Close, back to my bets" className="flex size-10 items-center justify-center rounded-full border border-line-2 text-ink">
              <Close size={18} />
            </Link>
          )}
        </div>
        <div className="flex flex-col gap-2.5">
          <Grain fill="mWon.touchSettlement" uniforms={TOUCH_FROZEN} className="h-[196px] w-full border border-line" radius={14}>
            <span className="absolute left-3 top-10 text-[12px] font-medium leading-[15px] tracking-[0.12px] text-up-text">
              <span className="num">{level(bet.target)}</span> · Target
            </span>
            <span className="absolute left-3 top-[156px] text-[12px] font-medium leading-[15px] tracking-[0.12px] text-down-text">
              <span className="num">{level(bet.stop)}</span> · Floor
            </span>
          </Grain>
          <h1 className="font-display text-[32px] leading-[1.25] tracking-[-0.4px] text-ink">
            {bet.symbol} touched <span className="num">{level(bet.target)}</span> first.
          </h1>
          <p className="flex items-center gap-2.5">
            <span className="font-display text-[26px] leading-[26px] text-up">
              <span className="num">{usd(paid)}</span> paid
            </span>
            <span className="num rounded-sm bg-up-soft px-2 py-1 text-[14px] leading-[17px] text-up-text">+{usd(profit)}</span>
          </p>
        </div>
        <section aria-label="Your bet" className="flex flex-col gap-4 rounded-card border border-line bg-card p-[18px]">
          <div className="flex items-center justify-between">
            <p className="font-display text-[22px] leading-none tracking-[-0.4px] text-ink">
              {bet.symbol} <span className="num text-up">{level(bet.target)}</span> <span className="before-word">before</span>{" "}
              <span className="num text-down">{level(bet.stop)}</span>
            </p>
            <span className="flex h-[25px] items-center gap-1.5 rounded-full bg-up-soft px-2.5 text-[12px] font-medium leading-[15px] text-up-text">
              <span className="size-1.5 rounded-full bg-up" /> Won
            </span>
          </div>
          <dl className="grid grid-cols-3 border-t border-line pt-3.5">
            <WonStat k="Stake" v={usdShort(bet.stake)} />
            <WonStat k="Chance taken" v={pct(bet.chanceAtEntry)} />
            <WonStat k="Paid" v={usd(paid)} tone="up" />
          </dl>
        </section>
        <BlinkStrip title={<>{bet.symbol} hit <span className="num">{level(bet.target)}</span> <span className="before-word-ui">before</span> <span className="num">{level(bet.stop)}</span>.</>} body="Post the call · friends take the next one" url={url} />
      </div>
      <div className="mt-auto flex flex-col gap-2.5 px-5 pt-3">
        <button type="button" onClick={share} className="btn btn-primary btn-xl h-[58px] w-full gap-2.5 py-0 text-[17px]">
          <ShareIcon size={18} /> Share the win
        </button>
        <div className="flex gap-2.5">
          <Link href={a.href} className="btn btn-secondary h-[50px] flex-1 gap-2 py-0 text-[15px]">
            <RotateCcw size={16} /> Bet again
          </Link>
          <Link href="/bets" className="btn btn-secondary h-[50px] flex-1 gap-2 py-0 text-[15px]">
            <Ticket size={16} /> View my bets
          </Link>
        </div>
      </div>
    </div>
  );
}

function WonStat({ k, v, tone }: { k: string; v: string; tone?: "up" }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[12px] leading-[15px] text-ink-3">{k}</dt>
      <dd className={`num text-[24px] font-medium leading-6 tracking-[-0.24px] ${tone === "up" ? "text-up" : "text-ink"}`}>{v}</dd>
    </div>
  );
}
