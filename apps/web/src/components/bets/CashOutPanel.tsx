"use client";

import { useEffect, useRef } from "react";
import { DEFAULT_CONFIG, feePerSide, REFERENCE_MARKETS } from "@before/core";
import type { BetView } from "@/lib/api/types";
import { level, pct, price, usd, usdSigned } from "@/lib/format";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { Grain } from "../ui/Grain";
import { ArrowUpRight, Close } from "../ui/icons";
import { SupportLink } from "../support/SupportLink";
import { floorOf, holdAverage, liveChanceOf, targetOf, tickOf } from "./bet-math";
import { tugPoster } from "./bits";
import { Nums } from "../ui/Nums";
import type { CashOutState } from "./use-cash-out";

interface PanelProps {
  readonly bet: BetView;
  readonly state: CashOutState;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
  readonly onRetry: () => void;
  /** "3 of 3" when cashing out all. */
  readonly queueLabel?: string | null;
  /** Example (mock) bet preview: nothing can be signed; Confirm only closes the panel. */
  readonly example?: boolean;
  /** Demo bet (user fix #5): demo balance, nothing signed or sent. */
  readonly demo?: boolean;
}

/**
 * Trading fee for closing at the live price, estimated from the bet's size (≈ (back if right − back
 * if wrong) ÷ the price span) × the fee per side (taker + builder). Already inside the cash-out
 * value; shown so fees are never hidden in the number.
 */
export function closeFeeEstimate(bet: BetView, mark: number | null): number | null {
  const span = Math.abs(targetOf(bet) - floorOf(bet));
  const m = REFERENCE_MARKETS[bet.symbol as keyof typeof REFERENCE_MARKETS];
  if (!(span > 0) || mark === null || !m) return null;
  const size = (bet.getBackIfTarget - bet.getBackIfStop) / span;
  if (!(size > 0)) return null;
  return size * mark * feePerSide(m, DEFAULT_CONFIG);
}

/**
 * Trading fee paid to open: the position's notional (sizeEstimate) × the fee per side (Phoenix taker +
 * builder). An estimate ("≈"): the exact fee is in the opening transaction on Solscan.
 */
export function openFeeEstimate(bet: Pick<BetView, "symbol">, notional: number | null): number | null {
  const m = REFERENCE_MARKETS[bet.symbol as keyof typeof REFERENCE_MARKETS];
  if (notional === null || !(notional > 0) || !m) return null;
  return notional * feePerSide(m, DEFAULT_CONFIG);
}

/** "Network fee ≈ 0.000005 SOL from your wallet" (close.lines) → "0.000005 SOL". */
function networkFee(state: CashOutState): string | null {
  const close = "close" in state ? state.close : undefined;
  const line = close?.lines.find((l) => /network fee/i.test(l));
  const m = line?.match(/≈\s*([\d.]+\s*SOL)/);
  return m?.[1] ?? null;
}

function useEscape(open: boolean, locked: boolean, onClose: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, [open, locked, onClose, ref]);
}

function useEnter(ref: React.RefObject<HTMLElement | null>, frames: Keyframe[], duration: number) {
  const reduce = usePrefersReducedMotion();
  useEffect(() => {
    if (reduce) return;
    ref.current?.animate(frames, { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * The average of holding at the live chance, as arithmetic: "$72.00 × 53.7%" (back if right × chance)
 * when nothing comes back at the floor, else "$4.57 + 52.9% × $21.93" (back if wrong + chance × the gap).
 */
function worthFormula(bet: BetView, chance: number | null): string | null {
  if (chance === null) return null;
  if (bet.getBackIfStop < 0.005) return `${usd(bet.getBackIfTarget)} × ${pct(chance)}`;
  return `${usd(bet.getBackIfStop)} + ${pct(chance)} × ${usd(bet.getBackIfTarget - bet.getBackIfStop)}`;
}

/** Brings a just-opened panel fully into view (e.g. the 09 popover under a Cash out button near the fold). */
function useRevealOnOpen(ref: React.RefObject<HTMLElement | null>) {
  const reduce = usePrefersReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top >= 72 && r.bottom <= window.innerHeight - 16) return;
    el.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    // Once, when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Values shown before the close is built come from the bet; once built, from POST /close. */
function valuesOf(bet: BetView, state: CashOutState) {
  const close = "close" in state ? state.close : undefined;
  const value = close?.cashOutValue ?? bet.cashOutValue ?? null;
  const chance = close?.liveChance ?? liveChanceOf(bet);
  const mark = close?.mark ?? bet.mark ?? null;
  const collect = close ? close.mode === "collect" : bet.status === "TRIGGER_STUCK";
  return { value, chance, mark, collect, delta: value !== null ? value - bet.stake : null };
}

function doneMessage(state: Extract<CashOutState, { step: "done" }>, collect: boolean, value: number | null, demo = false): string {
  const r = state.result;
  if (demo) return `Cashed out: ${usd(r.bet?.returned ?? value ?? 0)} is back in your demo balance.`;
  if (r.outcome !== "confirmed") return "Sent. We're still confirming it; your bets update on their own.";
  if (r.bet?.settled && r.status !== "CASHED_OUT") return r.bet.statusLine;
  if (r.bet?.returned != null) return `${collect ? "Collected" : "Cashed out"}: ${usd(r.bet.returned)} is in your Before balance.`;
  return `${collect ? "Collected" : "Cashed out"}. About ${value !== null ? usd(value) : "the value shown"} is on its way to your Before balance.`;
}

/** Status / result / error block shared by both variants (below the numbers). */
function Progress({ state, collect, value, onClose, onRetry, demo = false }: { state: CashOutState; collect: boolean; value: number | null; onClose: () => void; onRetry: () => void; demo?: boolean }) {
  if (state.step === "signing")
    return (
      <p role="status" className="text-[13px] leading-[1.5] text-ink">
        Confirm in your wallet. One signature; nothing else is asked.
      </p>
    );
  if (state.step === "sending")
    return (
      <p role="status" className="animate-pulse text-[13px] leading-[1.5] text-ink">
        {demo ? "Cashing out your demo bet at the live price…" : "Sent. Waiting for Solana to confirm…"}
      </p>
    );
  if (state.step === "done")
    return (
      <div role="status" className="flex flex-col gap-3">
        <p className="font-display text-[20px] leading-[1.25] tracking-[-0.3px] text-ink"><Nums>{doneMessage(state, collect, value, demo)}</Nums></p>
        {state.result.message ? <p className="text-[13px] leading-[1.5] text-ink-2">{state.result.message}</p> : null}
        <div className="flex flex-wrap items-center gap-2.5">
          {state.result.solscanUrl ? (
            <a href={state.result.solscanUrl} target="_blank" rel="noreferrer" className="btn btn-secondary">
              View on Solscan <ArrowUpRight size={13} />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : null}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    );
  if (state.step === "error")
    return (
      <div role="alert" className="flex flex-col gap-3">
        <p className="text-[13px] leading-[1.5] text-ink"><Nums>{state.message}</Nums></p>
        <p className="text-[12px] text-ink-3">
          Stuck? <SupportLink where="cashout">Contact support</SupportLink>
        </p>
        <div className="flex gap-2.5">
          <button type="button" className="btn btn-secondary flex-1" onClick={onClose}>
            Close
          </button>
          {state.retry === "build" ? (
            <button type="button" className="btn btn-primary flex-1" onClick={onRetry}>
              Try again
            </button>
          ) : null}
        </div>
      </div>
    );
  return null;
}

/**
 * 09 "Cash out now?" popover (Cash Out Popover m2yP5): white paper, 14 px, popover shadow, a caret
 * pointing at the button that opened it. Absolutely positioned by the parent (`className`).
 */
export function CashOutPopover({ bet, state, onConfirm, onClose, onRetry, queueLabel, example = false, demo = false, className = "", caretStyle }: PanelProps & { className?: string; caretStyle?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const locked = state.step === "signing" || state.step === "sending";
  useEscape(true, locked, onClose, ref);
  useEnter(ref, [{ opacity: 0, transform: "translateY(-6px) scale(0.98)" }, { opacity: 1, transform: "none" }], 220);
  useRevealOnOpen(ref);
  const { value, mark, collect, delta } = valuesOf(bet, state);
  const fee = networkFee(state);
  const tradeFee = closeFeeEstimate(bet, mark);
  const building = state.step === "building";
  const showNumbers = state.step === "building" || state.step === "review";
  const { chance } = valuesOf(bet, state);
  const formula = worthFormula(bet, chance);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-labelledby={`co-title-${bet.id}`}
      tabIndex={-1}
      className={`z-40 flex w-[344px] max-w-[calc(100vw-32px)] scroll-mb-28 scroll-mt-24 flex-col gap-4 rounded-[14px] border border-line bg-raised px-5 pb-5 pt-[18px] text-left shadow-popover outline-none ${className}`}
    >
      <span aria-hidden="true" className="absolute -top-[6.5px] size-3 rotate-45 rounded-[1.5px] border-l border-t border-line bg-raised" style={caretStyle} />
      <div className="flex items-center justify-between">
        <h2 id={`co-title-${bet.id}`} className="font-display text-[22px] leading-[22px] tracking-[-0.4px] text-ink">
          {collect ? "Collect your win?" : "Cash out now?"}
          {queueLabel ? <span className="num ml-2 text-[12px] tracking-normal text-ink-3">{queueLabel}</span> : null}
        </h2>
        <button type="button" aria-label="Close" disabled={locked} onClick={onClose} className="-m-1 rounded-full p-1 text-ink-3 hover:text-ink disabled:opacity-40">
          <Close size={16} />
        </button>
      </div>
      {showNumbers || state.step === "signing" || state.step === "sending" ? (
        <div className="flex flex-wrap items-end gap-x-1 gap-y-1 whitespace-nowrap border-y border-line py-3.5">
          <span className="pb-1 text-[14px] leading-[17px] text-ink-2">You get now</span>
          {/* Mono is wider than the old serif figure: 24 px (30 px line box) keeps "You get now · value · (Δ) · Fee" on one line in the 344 px popover. */}
          <span className="num text-[24px] leading-[30px] tracking-[-1px] text-ink">{value !== null ? usd(value) : "—"}</span>
          {delta !== null ? <span className={`num pb-1 text-[12px] leading-[15px] tracking-[-0.4px] ${delta >= 0 ? "text-up-text" : "text-down-text"}`}>({usdSigned(delta)})</span> : null}
          {tradeFee !== null ? (
            <span className="pb-1 text-[12px] leading-[15px] text-ink-3" title="Trading fee to close, already inside the amount">
              · Fee <span className="num tracking-[-0.4px]">≈{usd(tradeFee)}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      {showNumbers ? (
        <p className="text-[13px] leading-[1.5] text-ink-2">
          {building ? (
            <span className="animate-pulse">Getting the live value from Phoenix…</span>
          ) : (
            <Nums>
              Closes at the live Phoenix mark{mark !== null ? `, about ${price(mark, tickOf(bet.symbol))}` : ""}, fees in.
              {formula && chance !== null ? ` Holding is worth ${usd(holdAverage(bet, chance))} on average (${formula}).` : ""}{" "}
              {demo ? "Demo: you get exactly the amount shown (if it is over 10 s old, we show the current one first). It goes back to your demo balance; nothing is signed." : `Funds land in your Before balance in seconds${fee ? ` · network fee ≈ ${fee}` : ""}.`}
            </Nums>
          )}
        </p>
      ) : null}
      {showNumbers ? (
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" className="btn btn-secondary h-[39px] px-3 py-0" onClick={onClose}>
            {collect ? "Not now" : "Keep riding"}
          </button>
          <button type="button" className="btn btn-primary h-[39px] px-3 py-0" disabled={building} onClick={onConfirm} title={example ? "Example data: nothing is signed or sent" : undefined}>
            {building ? "Pricing…" : "Confirm"}
          </button>
        </div>
      ) : null}
      <Progress state={state} collect={collect} value={value} onClose={onClose} onRetry={onRetry} demo={demo} />
    </div>
  );
}

/**
 * One "How it's priced" line (M8): name, the arithmetic, "= value", always on one line (a formula
 * broken over two lines is hard to read). Mono 12 fits 44 characters in the 322 px box; up to 48 step
 * down to 11. Callers pass a shorter form when theirs is longer.
 */
const MATH_FITS = 48;
const mathLength = (name: string, formula: string, value: string) => name.length + 2 + formula.length + 3 + value.length;
function MathRow({ name, formula, value }: { name: string; formula: string; value: string }) {
  const small = mathLength(name, formula, value) > 44;
  return (
    <div className={`flex items-center justify-between gap-2 whitespace-nowrap font-mono leading-4 ${small ? "text-[11px]" : "text-[12px]"}`}>
      <span className="min-w-0 text-ink-2">
        {name}&nbsp; {formula}
      </span>
      <span className="shrink-0 text-ink">= {value}</span>
    </div>
  );
}

/** The three M8 lines, each in the mockup's form when it fits one line, else a shorter equivalent. */
function priceLines(bet: BetView, mark: number | null, chance: number | null, value: number | null, tick: number) {
  const target = targetOf(bet);
  const floor = floorOf(bet);
  const span = Math.abs(target - floor);
  const dp = span >= 100 ? 0 : 2;
  const n = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const bare = (s: string) => s.replace(/^\$/, "");
  const lines: { name: string; formula: string; value: string }[] = [];
  const pick = (name: string, value: string, ...forms: string[]) => {
    const formula = forms.find((f) => mathLength(name, f, value) <= MATH_FITS);
    if (formula !== undefined) lines.push({ name, formula, value });
  };
  if (mark !== null && chance !== null) {
    const tS = level(target);
    const fS = level(floor);
    // "(61.83 − 57) ÷ (66 − 57)" reads well for plain levels; "$47.5k"-style levels use the distances.
    // Levels drop trailing zeros here ("55.5", not "55.50") so the price-minus-floor form fits one line.
    const lv = (x: string) => bare(x).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
    const long = /k$/.test(tS) || /k$/.test(fS) ? "" : `(${bare(price(mark, tick))} − ${lv(fS)}) ÷ (${lv(tS)} − ${lv(fS)})`;
    pick("Chance now", pct(chance), ...(long ? [long] : []), `${n(Math.abs(mark - floor))} ÷ ${n(span)}`, "from the live price");
  }
  // "$20 ÷ 27.8% at entry" is exact only when the engine paid stake ÷ chance (nothing back at the floor).
  // Otherwise the value line below works on the gap between the two amounts: show where it comes from.
  const plain = bet.chanceAtEntry > 0 && Math.abs(bet.stake / bet.chanceAtEntry - bet.getBackIfTarget) <= bet.getBackIfTarget * 0.01;
  if (plain) pick("Back if right", usd(bet.getBackIfTarget), `${usd(bet.stake).replace(/\.00$/, "")} ÷ ${pct(bet.chanceAtEntry)} at entry`, "quoted at entry");
  else pick("Right − wrong", usd(bet.getBackIfTarget - bet.getBackIfStop), `${usd(bet.getBackIfTarget)} − ${usd(bet.getBackIfStop)}`, "quoted at entry");
  // The chance-weighted average of the two quoted amounts is what holding is worth on average, so
  // the line says so and its "=" is that sum. The cash-out value itself is the Phoenix position
  // closed at the live mark (core cashOut(), fees in): close to it, never claimed equal.
  if (value !== null && chance !== null) {
    const forms =
      bet.getBackIfStop < 0.005
        ? [`${usd(bet.getBackIfTarget)} × ${pct(chance)}`]
        : [`${usd(bet.getBackIfStop)} + ${pct(chance)} × ${usd(bet.getBackIfTarget - bet.getBackIfStop)}`];
    pick("Hold, avg", usd(holdAverage(bet, chance)), ...forms, "both outcomes by chance");
  }
  return lines;
}

function CompareRow({ label, value, tone = "ink" }: { label: string; value: string; tone?: "ink" | "up" | "down" }) {
  return (
    <div className="flex items-center justify-between border-t border-line py-2.5">
      <span className="text-[15px] leading-[18px] text-ink-2">
        <Nums>{label}</Nums>
      </span>
      <span className={`num whitespace-pre text-[14px] leading-[17px] ${tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}`}>{value}</span>
    </div>
  );
}

/** M8 Cash out sheet (xuNMv): bottom sheet over a dim overlay, phones. */
export function CashOutSheet({ bet, state, onConfirm, onClose, onRetry, queueLabel, example = false, demo = false }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const locked = state.step === "signing" || state.step === "sending";
  useEscape(true, locked, onClose, ref);
  useEnter(ref, [{ transform: "translateY(100%)" }, { transform: "none" }], 320);
  const { value, chance, mark, collect, delta } = valuesOf(bet, state);
  const fee = networkFee(state);
  const tick = tickOf(bet.symbol);
  const target = targetOf(bet);
  const floor = floorOf(bet);
  const building = state.step === "building";
  const showNumbers = state.step === "building" || state.step === "review" || state.step === "signing" || state.step === "sending";
  const entryAt = Math.min(1, Math.max(0, bet.chanceAtEntry));
  const lossIfFloor = bet.getBackIfStop - bet.stake;
  // Geist Mono 11 px ≈ 6.6 px a character: 49 characters + the two 12 px gaps fit the 350 px sheet row.
  const labelsLong = `${level(target)} first · 00.0%│ entry 00.0%00.0% · ${level(floor)} first`.length > 49;

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-night/60" onClick={() => !locked && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`co-sheet-${bet.id}`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[calc(100dvh-24px)] w-full flex-col gap-4 overflow-y-auto rounded-t-[26px] bg-card px-5 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5 shadow-sheet outline-none"
      >
        <div className="flex justify-center">
          <span aria-hidden="true" className="h-[5px] w-9 rounded-[3px] bg-line-2" />
        </div>
        <div className="flex items-center justify-between">
          <p className="flex items-baseline gap-x-[7px] font-display text-[18px] leading-none tracking-[-0.3px]">
            <span className="text-ink-2">{bet.symbol}</span>
            <span className="num text-up">{level(target)}</span>
            <span className="before-word-ui">before</span>
            <span className="num text-down">{level(floor)}</span>
          </p>
          <button type="button" aria-label="Close" disabled={locked} onClick={onClose} className="flex size-[34px] items-center justify-center rounded-full bg-ink-a1 text-ink-2">
            <Close size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <h2 id={`co-sheet-${bet.id}`} className="font-display text-[30px] leading-[1.1] tracking-[-0.9px] text-ink">
            {collect ? "Collect your win?" : "Cash out now?"}
            {queueLabel ? <span className="num ml-2 text-[12px] tracking-normal text-ink-3">{queueLabel}</span> : null}
          </h2>
          {showNumbers ? (
            <>
              <div className="flex items-end gap-3 pt-1.5">
                <span className="num text-[60px] leading-none tracking-[-2px] text-ink">{value !== null ? usd(value) : "—"}</span>
                {delta !== null ? (
                  <span className={`num mb-0.5 rounded-full px-2.5 py-[5px] text-[14px] leading-[17px] ${delta >= 0 ? "bg-up-soft text-up-text" : "bg-down-soft text-down-text"}`}>
                    {usdSigned(delta)}
                  </span>
                ) : null}
              </div>
              <p className="text-[15px] leading-[1.55] text-ink-2">
                <Nums>
                {delta !== null
                  ? `Your ${usd(bet.stake).replace(/\.00$/, "")} stake ${delta >= 0 ? `plus ${usd(delta)} profit` : `less ${usd(-delta)}`}, back in your ${demo ? "demo" : "Before"} balance.`
                  : "The live value comes from Phoenix in a moment."}{" "}
                {bet.entryPrice != null && mark !== null ? `${bet.symbol} moved from ${price(bet.entryPrice, tick)} to ${price(mark, tick)} since you placed it.` : ""}
                </Nums>
              </p>
            </>
          ) : null}
        </div>

        {showNumbers ? (
          <>
            <div className="flex flex-col gap-2">
              <Grain fill="mCashOut.liveChanceTug" uniforms={{ u_chance: chance ?? entryAt }} style={tugPoster(chance ?? entryAt)} className="relative h-11 border border-line">
                <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-ink-a3" style={{ left: `${entryAt * 100}%` }} />
              </Grain>
              {/* "$66 first · 53.7%   │ entry 27.8%   46.3% · $57 first" (M8): the entry note stays in the caption row,
                  never on the bar. With longer levels (more than ≈ 49 mono characters) it gets its own line under the
                  labels, its "│" lined up with the entry tick. */}
              <div className="flex justify-between gap-3 whitespace-nowrap font-mono text-[11px] leading-[14px]">
                <span className="text-up-text">
                  {level(target)} first{chance !== null ? ` · ${pct(chance)}` : ""}
                </span>
                {!labelsLong ? <span className="text-ink-3">│ entry {pct(bet.chanceAtEntry)}</span> : null}
                <span className="text-down-text">
                  {chance !== null ? `${pct(1 - chance)} · ` : ""}
                  {level(floor)} first
                </span>
              </div>
              {labelsLong ? (
                <div className="relative h-[14px] font-mono text-[11px] leading-[14px] text-ink-3">
                  <span
                    className="absolute whitespace-nowrap"
                    style={entryAt > 0.5 ? { right: `calc(${(1 - entryAt) * 100}% - 4px)` } : { left: `calc(${entryAt * 100}% - 4px)` }}
                  >
                    {entryAt > 0.5 ? `entry ${pct(bet.chanceAtEntry)} │` : `│ entry ${pct(bet.chanceAtEntry)}`}
                  </span>
                </div>
              ) : null}

            </div>

            <div className="flex flex-col gap-1.5 rounded-[12px] bg-canvas px-3.5 py-3">
              <p className="text-[13px] font-medium leading-4 text-ink">How it&apos;s priced</p>
              {priceLines(bet, mark, chance, value, tick).map((l) => (
                <MathRow key={l.name} {...l} />
              ))}
              <p className="text-[12px] leading-[15px] text-ink-3">Cash out closes the Phoenix position at the live mark, fees in. Holding still pays funding and a closing fee.</p>
            </div>

            <div className="flex flex-col">
              <CompareRow label={collect ? "Collect now" : "Cash out now"} value={value !== null ? usd(value) : "—"} />
              <CompareRow label={`Hold, ${bet.symbol} hits ${level(target)} first`} value={usd(bet.getBackIfTarget)} tone="up" />
              <CompareRow label={`Hold, ${bet.symbol} hits ${level(floor)} first`} value={`${usd(bet.getBackIfStop)}  (${usdSigned(lossIfFloor)})`} tone="down" />
            </div>
          </>
        ) : null}

        {state.step === "building" || state.step === "review" ? (
          <div className="flex flex-col items-center gap-1">
            <button type="button" className="btn btn-primary btn-xl h-[58px] w-full !font-medium" disabled={building} onClick={onConfirm}>
              <span>
                <Nums>{building ? "Getting the live value…" : `${collect ? "Collect" : "Cash out"} ${value !== null ? usd(value) : ""}`}</Nums>
              </span>
            </button>
            <button type="button" className="h-12 w-full text-[15px] font-medium text-ink" onClick={onClose}>
              {collect ? "Not now" : "Keep my bet running"}
            </button>
            <p className="px-2 text-center text-[12px] leading-[15px] text-ink-3">
              <Nums>
                {example ? "Example data: nothing is signed" : demo ? "Demo · live Phoenix price · nothing is signed" : "Tracks the live Phoenix price"}
                {demo ? "" : ` · ${fee ? `network fee ≈ ${fee}` : "fee shown at signing"}`}
              </Nums>
            </p>
          </div>
        ) : (
          <Progress state={state} collect={collect} value={value} onClose={onClose} onRetry={onRetry} demo={demo} />
        )}
      </div>
    </div>
  );
}
