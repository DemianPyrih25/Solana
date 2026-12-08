"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react";
import type { Quote } from "@/lib/api/types";
import { displayDecimals, level, pct, price as fmtPrice, usd } from "@/lib/format";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { useMediaQuery, usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { useQuote } from "@/lib/hooks/use-quote";
import { constrainLevel, levelIssues, niceStepFor, presetLevels, snap, type Direction, type Levels, type Preset } from "@/lib/levels";
import { Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { ArrowRight, Check, Close, Info, Minus, Plus, RotateCcw, SlidersHorizontal } from "../ui/icons";
import { DEFAULT_N, DEFAULT_SEED, nextSeed, simulate } from "./why-sim";
import { WhyPaths, type Tally } from "./WhyPaths";
import s from "./why.module.css";

/** What the explainer explains: the same bet the opener shows (its live /api/quote, when it has one). */
export interface WhyBet {
  readonly symbol: string;
  readonly direction: Direction;
  readonly upper: number;
  readonly lower: number;
  /** Stake in USDC (the footer's "Back to bet · $10" and the If right / If wrong amounts). */
  readonly stake: number;
  /** The opener's live quote for these levels: shown at once, and the explainer then needs no quote of its own. */
  readonly quote?: Quote | undefined;
  /**
   * The price the opener's chance was worked out at (a market's live mark, a placed bet's last mark).
   * Pass it only when the opener shows b / (a + b) at this mark: the run then starts here, so the
   * explainer's title is the exact number on the button. Without it the quote's own mark is used.
   */
  readonly mark?: number | undefined;
  /** The market's price tick (price formatting until a quote arrives). */
  readonly tick?: number | undefined;
  /**
   * The bet's own get-back amounts, for a bet that is already placed (bet detail, open-bet rows):
   * the footer's If right / If wrong then show what THIS bet pays, not a fresh quote's amounts.
   */
  readonly outcomes?: { readonly getBackIfTarget: number; readonly getBackIfStop: number } | undefined;
}

export interface WhyExplainerProps extends WhyBet {
  readonly open: boolean;
  readonly onClose: () => void;
  /** The chance the opener shows (0–1): the title until the explainer has numbers of its own. */
  readonly chance?: number | undefined;
  /**
   * Called with the levels tried in "Try other prices" when the person takes them back to the bet.
   * Without it the CTA only closes the explainer.
   */
  readonly onUsePrices?: (levels: Levels) => void;
  /** Turn the CTA into a link (e.g. to the market page from the home hero card). */
  readonly ctaHref?: string;
  /** CTA text; default "Back to bet · $10". */
  readonly ctaLabel?: string;
  /**
   * Called with the chance the explainer is explaining for the opener's own prices (its title), or
   * null while it explains tried prices. Openers hold their own "Why X%?" / chance figures on it while
   * open, so the screen shows one number (the title) and a replay at a new price moves them together.
   */
  readonly onExplained?: (chance: number | null) => void;
}

/** The ticket's quick shapes (05 "Presets"): distance to the target and to the other price. */
const PRESETS: readonly Preset[] = [
  { id: "coin-flip", label: "Coin flip ±3%", toTarget: 0.03, toStop: 0.03 },
  { id: "tight", label: "Tight", toTarget: 0.06, toStop: 0.03 },
  { id: "wide", label: "Wide", toTarget: 0.13, toStop: 0.06 },
];

/**
 * "Price moved · Replay" once the live price has moved enough to change the chance by at least this
 * share of the range (half a point): a normal 5 s tick (0.1–0.3 pt on SOL) never nags, but once the
 * opener's live chance (on a card above the M11 sheet, the ticket behind the modal) reads visibly
 * differently from the title, the explainer names that number and offers to explain it. A smaller
 * drift is still explained by the caption under the paths ("…from $61.05, where this run began").
 */
const MOVED_SHARE = 0.005;

/**
 * A settled run "matches the formula" when it lands within the Monte Carlo error of b / (a + b):
 * 1,000 antithetic paths land within about ±1.7 pt 9 times in 10, so 2 pt. Requiring the same
 * 0.1 pt would almost never show the mockup's settled state and would undersell the proof.
 */
const MATCH_PTS = 0.02;

/** The live "So far" share only shows once this many paths have landed (the first few swing 0 % ↔ 100 %). */
const SO_FAR_MIN = 30;

/** One press of the +/− buttons: a 1-2-5 amount near 0.5 % of the price (SOL ≈ $62 → $0.50). */
function bumpFor(mark: number, step: number): number {
  const raw = Math.max(mark * 0.005, step);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const nice = [1, 2, 5, 10].map((k) => k * mag).find((v) => v >= raw - 1e-12) ?? 10 * mag;
  return Math.max(step, snap(nice, step));
}

/**
 * "Why X%?" explainer (DESIGN-PORT §9): the 17 Why modal on desktop (hoyVE / AUr8v) and the M11 Why
 * bottom sheet on phones (zvcv5). 1,000 seeded, driftless price paths launch from the live price and
 * run until each touches the target or the other price; the hits count up into the chance. Every
 * number comes from the live /api/quote; the simulation only illustrates it and says so.
 */
export function WhyExplainer(props: WhyExplainerProps) {
  if (!props.open || typeof document === "undefined") return null;
  // Portalled to <body> so a trigger inside a link or card never receives the dialog's clicks.
  return createPortal(<WhyDialog {...props} />, document.body);
}

/** What one run explains: a price and the two levels, and the engine chance there (b / (a + b)). */
interface Run {
  readonly mark: number;
  readonly upper: number;
  readonly lower: number;
  readonly chance: number;
}

/** Whether a quote / run is for these levels (the server snaps levels to its tick, so allow half a tick). */
const sameLevels = (q: { readonly upper: number; readonly lower: number } | undefined, l: Levels, tick: number) => {
  if (!q) return false;
  const tol = Math.max(tick, 1e-9) / 2 + 1e-9;
  return Math.abs(q.upper - l.upper) <= tol && Math.abs(q.lower - l.lower) <= tol;
};

/**
 * The run whose chance is exactly `chance` on these levels: b / (a + b) solved for the price. The engine's
 * chance is b / (a + b) at the mark it was worked out at, so this is that mark: the explainer's title is
 * then the very number on the button that opened it, whichever mark (quote, market feed, bet) it came from.
 */
const runForChance = (chance: number, upper: number, lower: number, direction: Direction): Run => ({
  mark: direction === "up" ? lower + chance * (upper - lower) : upper - chance * (upper - lower),
  upper,
  lower,
  chance,
});

const runOf = (q: Quote): Run => ({ mark: q.mark, upper: q.upper, lower: q.lower, chance: q.chance });

/** The engine's chance at `mark` (packages/core probability: driftless first touch, b / (a + b)). */
const runAt = (mark: number, upper: number, lower: number, direction: Direction): Run => ({
  mark,
  upper,
  lower,
  chance: direction === "up" ? (mark - lower) / (upper - lower) : (upper - mark) / (upper - lower),
});

function WhyDialog({
  symbol,
  direction,
  upper,
  lower,
  stake,
  quote: openerQuote,
  mark: openerMark,
  tick: openerTick,
  chance: openerChance,
  outcomes,
  onClose,
  onUsePrices,
  ctaHref,
  ctaLabel,
  onExplained,
}: WhyExplainerProps) {
  const desktop = useMediaQuery("(min-width: 768px)", true);
  const reduced = usePrefersReducedMotion();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const baseTick = openerTick ?? openerQuote?.tick ?? 0.01;

  // ---- levels ("Try other prices") and the live quote for them
  const [levels, setLevels] = useState<Levels>({ upper, lower });
  // The opener's prices changed while open (a bet refreshed, the ticket edited behind): follow them
  // unless the person is trying prices of their own (render-time adjustment, no effect).
  const [propLevels, setPropLevels] = useState<Levels>({ upper, lower });
  if (propLevels.upper !== upper || propLevels.lower !== lower) {
    setPropLevels({ upper, lower });
    if (levels.upper === propLevels.upper && levels.lower === propLevels.lower) setLevels({ upper, lower });
  }
  const changed = Math.abs(levels.upper - upper) > 1e-9 || Math.abs(levels.lower - lower) > 1e-9;
  const asked = useDebounced(levels, 250);
  // The opener already polls a quote for its own prices: only fetch (and poll) when it has none for
  // the prices shown, so opening the explainer never doubles the quote traffic.
  const needOwn = !sameLevels(openerQuote, asked, baseTick);
  const live = useQuote(needOwn ? { symbol, direction, upper: asked.upper, lower: asked.lower, stake } : null);
  const openerQ = sameLevels(openerQuote, levels, baseTick) ? openerQuote : undefined;
  const ownQ = sameLevels(live.data, levels, baseTick) ? live.data : undefined;
  /** The freshest real quote for the prices shown. */
  const quoteNow = openerQ ?? ownQ;
  const tick = quoteNow?.tick ?? baseTick;
  const markOk = !changed && openerMark !== undefined && openerMark > lower && openerMark < upper;
  const chanceOk = !changed && openerChance !== undefined && openerChance > 0 && openerChance < 1;
  /**
   * What a new run would explain: the number on the opener's button first (so "Why 27.5%?" always opens
   * "Why 27.5%?"), then the opener's mark, then a quote for the tried prices.
   */
  const nextRun: Run | undefined = chanceOk
    ? runForChance(openerChance, upper, lower, direction)
    : markOk
      ? runAt(openerMark, upper, lower, direction)
      : quoteNow
        ? runOf(quoteNow)
        : undefined;

  // The run: frozen while it plays, so the paths, chips and steps always agree.
  const [run, setRun] = useState<Run | undefined>(undefined);
  const [seed, setSeed] = useState(DEFAULT_SEED);
  const [playKey, setPlayKey] = useState(0);
  const [startAt, setStartAt] = useState(0);
  // Adopt the first numbers, then the numbers for newly tried levels (render-time adjustment, no effect).
  // A new mark for the same levels never restarts the run: the "Price moved · Replay" row offers it.
  if (nextRun && !run) setRun(nextRun);
  else if (nextRun && run && !sameLevels(run, levels, tick)) {
    setRun(nextRun);
    setStartAt(0.35);
  }

  // Tell the opener which chance the title explains for its prices (null for tried prices).
  const explained = run && sameLevels(run, { upper, lower }, tick) ? run.chance : null;
  const explainedRef = useRef(onExplained);
  useEffect(() => {
    explainedRef.current = onExplained;
  });
  useEffect(() => {
    explainedRef.current?.(explained);
  }, [explained]);

  // Antithetic pairs: a 1,000-path run lands within about ±1.7 pt of the formula 9 times in 10.
  const sim = useMemo(
    () => (run ? simulate({ price: run.mark, upper: run.upper, lower: run.lower, n: DEFAULT_N, seed, antithetic: true }) : null),
    [run, seed],
  );
  const [tally, setTally] = useState<Tally>({ target: 0, other: 0, open: DEFAULT_N, done: false });
  const [tallyKey, setTallyKey] = useState("");
  const runKey = `${sim?.seed}:${run?.mark}:${run?.upper}:${run?.lower}:${playKey}`;
  if (runKey !== tallyKey) {
    setTallyKey(runKey);
    setTally({ target: 0, other: 0, open: DEFAULT_N, done: false });
  }

  // The live price: the freshest quote, else the opener's mark.
  const liveMark = quoteNow?.mark ?? (markOk ? openerMark : undefined) ?? run?.mark;
  // Offer a replay at the live price only when it moved enough to change the chance by ≥ 0.5 point.
  const moved =
    run && liveMark !== undefined && liveMark > run.lower && liveMark < run.upper && Math.abs(liveMark - run.mark) / (run.upper - run.lower) >= MOVED_SHARE
      ? liveMark
      : null;

  // Replay: a new seed; at the live price when it has moved (the run's own price otherwise).
  const movedRun = moved !== null && run ? (quoteNow ? runOf(quoteNow) : runAt(moved, run.upper, run.lower, direction)) : null;
  const movedRef = useRef(movedRun);
  useEffect(() => {
    movedRef.current = movedRun;
  });
  const replay = useCallback(() => {
    if (movedRef.current) setRun(movedRef.current);
    setSeed((x) => nextSeed(x));
    setStartAt(0.35);
    setPlayKey((k) => k + 1);
  }, []);

  // ---- dialog lifecycle: showModal (inert page = focus trap), Esc closes, focus returns to the opener
  useEffect(() => {
    const d = dialogRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (d && !d.open) {
      d.showModal();
      // Focus the dialog itself (no ring on the close button); Tab then walks its controls.
      d.focus({ preventScroll: true });
    }
    return () => {
      if (d?.open) d.close();
      opener?.focus({ preventScroll: true });
    };
  }, []);

  // R replays (not while typing in a price field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "r" && e.key !== "R") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      replay();
    };
    const d = dialogRef.current;
    d?.addEventListener("keydown", onKey);
    return () => d?.removeEventListener("keydown", onKey);
  }, [replay]);

  const swipe = useSwipeToClose(dialogRef, onClose, !desktop, reduced);

  const [editing, setEditing] = useState(false);
  const [presetId, setPresetId] = useState<string | null>(null);
  const step = niceStepFor(symbol, run?.mark ?? liveMark ?? 1, tick);
  const bump = bumpFor(run?.mark ?? liveMark ?? 1, step);

  // A placed bet keeps its own amounts while its prices are the ones being explained.
  const amounts = (outcomes && !changed ? outcomes : undefined) ?? quoteNow?.outcomes;
  const m = run && sim ? model(run, tally, symbol, direction, stake, tick, amounts, quoteNow?.outcomes.cost) : null;

  const up = direction === "up";
  const shownLevels = run ?? levels;
  const head = {
    target: level(up ? shownLevels.upper : shownLevels.lower),
    other: level(up ? shownLevels.lower : shownLevels.upper),
  };
  const titleChance = run ? run.chance : !changed && openerChance !== undefined && Number.isFinite(openerChance) ? openerChance : undefined;

  const cta = {
    label: onUsePrices && changed ? `Use these prices · ${usdShortish(stake)}` : (ctaLabel ?? `Back to bet · ${usdShortish(stake)}`),
    href: onUsePrices && changed ? undefined : ctaHref,
    onClick: () => {
      if (onUsePrices && changed) onUsePrices(levels);
      onClose();
    },
  };

  const editorMark = liveMark ?? run?.mark;
  const shared: LayoutProps = {
    titleId,
    title: `Why ${titleChance !== undefined ? pct(titleChance) : "this chance"}?`,
    head,
    symbol,
    direction,
    run,
    m,
    sim,
    reduced,
    playKey,
    startAt,
    onTally: setTally,
    onClose,
    onReplay: replay,
    liveMark,
    moved,
    movedChance: movedRun?.chance ?? null,
    tick,
    editing,
    onToggleEdit: () => setEditing((v) => !v),
    editor:
      editorMark !== undefined ? (
        <PriceEditor
          symbol={symbol}
          direction={direction}
          mark={editorMark}
          step={step}
          bump={bump}
          tick={tick}
          changed={changed}
          onReset={() => {
            setLevels({ upper, lower });
            setPresetId(null);
          }}
          levels={levels}
          presetId={presetId}
          onLevels={(l, id) => {
            setLevels(l);
            setPresetId(id ?? null);
          }}
          busy={needOwn && !sameLevels(live.data, levels, baseTick) && !live.error}
          error={needOwn && live.error && !sameLevels(live.data, levels, baseTick) ? live.error.message : null}
          compact={!desktop}
        />
      ) : null,
    cta,
    error: !run && live.error ? live.error.message : null,
    onRetry: live.reload,
    mock: live.source === "mock",
    swipe,
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-modal="true"
      tabIndex={-1}
      className={`${s.dialog} ${desktop ? s.modal : s.sheet}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === dialogRef.current) onClose();
      }}
    >
      {desktop ? <ModalLayout {...shared} /> : <SheetLayout {...shared} />}
    </dialog>
  );
}

/**
 * M11 sheet: drag the grabber / header down to dismiss (the ✕, Esc and a backdrop tap still close it).
 * Moves the dialog itself with the finger; past a quarter of its height (or a quick flick) it slides
 * out and closes, otherwise it springs back.
 */
function useSwipeToClose(ref: RefObject<HTMLDialogElement | null>, onClose: () => void, enabled: boolean, reduced: boolean): SwipeHandlers | null {
  const drag = useRef<{ id: number; y0: number; t0: number; dy: number } | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  return useMemo(() => {
    if (!enabled) return null;
    const end = (e: PointerEvent<HTMLElement>) => {
      const g = drag.current;
      const d = ref.current;
      if (!g || g.id !== e.pointerId || !d) return;
      drag.current = null;
      const ms = Math.max(1, performance.now() - g.t0);
      const far = g.dy > Math.min(160, d.getBoundingClientRect().height * 0.25);
      const flick = g.dy > 32 && g.dy / ms > 0.5;
      if (far || flick) {
        if (reduced) {
          closeRef.current();
          return;
        }
        d.style.transition = "transform 180ms cubic-bezier(0.4, 0, 1, 1)";
        d.style.transform = "translateY(100%)";
        window.setTimeout(() => closeRef.current(), 170);
      } else {
        d.style.transition = reduced ? "none" : "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)";
        d.style.transform = "";
      }
    };
    return {
      onPointerDown: (e) => {
        const d = ref.current;
        if (!d || e.button !== 0 || (e.target as Element).closest("button, a, input")) return;
        drag.current = { id: e.pointerId, y0: e.clientY, t0: performance.now(), dy: 0 };
        e.currentTarget.setPointerCapture(e.pointerId);
        // The slide-in keyframes would override an inline transform.
        d.style.animation = "none";
        d.style.transition = "none";
      },
      onPointerMove: (e) => {
        const g = drag.current;
        const d = ref.current;
        if (!g || g.id !== e.pointerId || !d) return;
        g.dy = Math.max(0, e.clientY - g.y0);
        d.style.transform = g.dy > 0 ? `translateY(${g.dy}px)` : "";
      },
      onPointerUp: end,
      onPointerCancel: end,
    };
  }, [enabled, reduced, ref]);
}

interface SwipeHandlers {
  readonly onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
}

function usdShortish(v: number): string {
  return Number.isInteger(v) ? `$${v.toLocaleString("en-US")}` : usd(v);
}

// ------------------------------------------------------------------ copy model

interface Model {
  readonly chance: number;
  readonly mark: string;
  readonly target: string;
  readonly other: string;
  /** "Floor" / "Ceiling". */
  readonly otherName: string;
  readonly targetIsUpper: boolean;
  /** Distances in USD. */
  readonly a: number;
  readonly b: number;
  readonly aText: string;
  readonly bText: string;
  readonly formula: string;
  /** Undefined until a quote (or the placed bet) supplies the amounts. */
  readonly ifRight: string | undefined;
  readonly ifWrong: string | undefined;
  readonly fees: string | undefined;
  readonly upperPrice: string;
  readonly lowerPrice: string;
  readonly upperDist: string;
  readonly lowerDist: string;
  /** Live tally mapped to the lines. */
  readonly upperCount: number;
  readonly lowerCount: number;
  readonly targetCount: number;
  readonly otherCount: number;
  readonly decided: number;
  readonly done: boolean;
  readonly simShare: number;
  readonly matches: boolean;
  /** Step 2. */
  readonly closer: { readonly line: string; readonly sentence: string; readonly short: string };
  readonly step1: string;
  readonly step1Short: string;
  readonly summary: string;
}

/** Distances: cents below $1,000, whole dollars above ("$6,544", not "$6,544.00") so BTC reads cleanly. */
const num = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const dist = (v: number) => (Math.abs(v) >= 1000 ? `$${num(v)}` : usd(v));
const count = (v: number) => v.toLocaleString("en-US");

/** "2×", "2.5×", "4×" (only used from 1.4× up, so it never reads "about 1× closer"). */
function ratioText(r: number): string {
  const v = r < 3 ? Math.max(1.5, Math.round(r * 2) / 2) : Math.round(r);
  return `${v.toLocaleString("en-US")}×`;
}

/** Width of the sheet's step text on a 390 px phone (350 px sheet − the 22 px badge and 10 px gap). */
const SHEET_LINE_PX = 318;
let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Figures inside sheet prose, split the way <Nums> sets them (mono when they carry $, % or a decimal). */
const FIGURE = /([−+-]?\$?\d(?:[\d,]*\d)?(?:\.\d+)?(?:[kKmM](?![A-Za-z]))?%?)/;
let measureFonts: { sans: string; mono: string } | undefined;
/** Rendered width of one line of sheet step text (Inter 13/400, figures in Geist Mono via <Nums>); a character estimate on the server. */
function lineWidth(text: string): number {
  if (typeof document === "undefined") return text.length * 6.6;
  if (measureCtx === undefined) {
    measureCtx = document.createElement("canvas").getContext("2d");
    const root = getComputedStyle(document.documentElement);
    measureFonts = {
      sans: `400 13px ${getComputedStyle(document.body).fontFamily || "Inter, sans-serif"}`,
      mono: `400 13px ${root.getPropertyValue("--font-geist-mono").trim() || "ui-monospace"}, monospace`,
    };
  }
  const ctx = measureCtx;
  const fonts = measureFonts;
  if (!ctx || !fonts) return text.length * 6.6;
  return text.split(FIGURE).reduce((w, part, i) => {
    ctx.font = i % 2 === 1 && /[$%.]/.test(part) ? fonts.mono : fonts.sans;
    return w + ctx.measureText(part).width;
  }, 0);
}
/** The first wording that keeps the sheet's step 2 on one line (as in the mockup); the shortest otherwise. */
const fitLine = (...variants: string[]) => variants.find((v) => lineWidth(v) <= SHEET_LINE_PX) ?? variants[variants.length - 1]!;
/** The first wording that fits on one line, or null (the caller then lets its long form wrap). */
const fitLineOrNull = (...variants: string[]) => variants.find((v) => lineWidth(v) <= SHEET_LINE_PX) ?? null;

function model(
  q: Run,
  t: Tally,
  symbol: string,
  direction: Direction,
  stake: number,
  tick: number,
  amounts: { readonly getBackIfTarget: number; readonly getBackIfStop: number } | undefined,
  cost: number | undefined,
): Model {
  const up = direction === "up";
  const targetP = up ? q.upper : q.lower;
  const otherP = up ? q.lower : q.upper;
  const a = Math.abs(targetP - q.mark);
  const b = Math.abs(q.mark - otherP);
  const target = level(targetP);
  const other = level(otherP);
  const otherName = up ? "Floor" : "Ceiling";
  const chance = q.chance;
  const decided = t.target + t.other;
  const simShare = decided > 0 ? t.target / decided : Number.NaN;
  const matches = t.done && Number.isFinite(simShare) && Math.abs(simShare - chance) <= MATCH_PTS + 1e-9;

  const targetCount = t.target;
  const otherCount = t.other;
  const upperCount = up ? targetCount : otherCount;
  const lowerCount = up ? otherCount : targetCount;

  // Step 2: the closer price wins more often.
  const near = Math.min(a, b);
  const far = Math.max(a, b);
  const closerIsTarget = a < b;
  const closerP = closerIsTarget ? target : other;
  const fartherP = closerIsTarget ? other : target;
  const closerCount = closerIsTarget ? targetCount : otherCount;
  const fartherCount = closerIsTarget ? otherCount : targetCount;
  const r = near > 0 ? far / near : Number.POSITIVE_INFINITY;
  // The split is evidence only once the run has landed: "0 vs 0" mid-run would read as a claim.
  const vs = t.done ? `: ${count(closerCount)} vs ${count(fartherCount)}.` : ".";
  const x = ratioText(r);
  const closer =
    r < 1.1
      ? {
          line: `${closerP} and ${fartherP} are about the same distance away`,
          sentence: `${target} and ${other} are about the same distance from ${symbol}, so each is touched first about equally often${vs}`,
          short: fitLine(`Similar distances, so each wins about equally often.`, `Similar distances: each wins about as often.`),
        }
      : r < 1.4
        ? {
            line: `${closerP} is a bit closer`,
            sentence: `${closerP} is a bit closer than ${fartherP}, so ${symbol} touches it first a bit more often${vs}`,
            short: fitLine(`${closerP} is a bit closer, so it wins a bit more often.`, `${closerP} is a bit closer: it wins a bit more often.`, `${closerP} is a bit closer, so it wins more often.`),
          }
        : {
            line: `${closerP} is about ${x} closer`,
            sentence: `${closerP} is about ${x} closer than ${fartherP}, so ${symbol} touches it first about ${x} as often${vs}`,
            // "about" stays on both ratios (2.42 reads "about 2.5×", never an exact claim); the long form wraps if nothing fits.
            short:
              fitLineOrNull(`${closerP} is about ${x} closer, so it wins about ${x} as often.`, `${closerP} is about ${x} closer: it wins about ${x} as often.`) ??
              `${closerP} is about ${x} closer, so it wins about ${x} as often.`,
          };

  const aText = dist(a);
  const bText = dist(b);
  const step1 = up
    ? `${symbol} is ${aText} below ${target} and ${bText} above ${other}.`
    : `${symbol} is ${aText} above ${target} and ${bText} below ${other}.`;
  const step1Short = up ? `${aText} up to ${target}, ${bText} down to ${other}.` : `${aText} down to ${target}, ${bText} up to ${other}.`;
  const loss = amounts ? Math.max(0, stake - amounts.getBackIfStop) : 0;

  return {
    chance,
    mark: fmtPrice(q.mark, tick),
    target,
    other,
    otherName,
    targetIsUpper: up,
    a,
    b,
    aText,
    bText,
    formula: `${num(b)} ÷ (${num(a)} + ${num(b)}) = ${pct(chance)}`,
    ifRight: amounts ? usd(amounts.getBackIfTarget) : undefined,
    ifWrong: amounts ? (loss > 0 ? `−${usd(loss)}` : usd(0)) : undefined,
    fees: cost !== undefined ? usd(cost) : undefined,
    upperPrice: level(q.upper),
    lowerPrice: level(q.lower),
    upperDist: dist(q.upper - q.mark),
    lowerDist: dist(q.mark - q.lower),
    upperCount,
    lowerCount,
    targetCount,
    otherCount,
    decided,
    done: t.done,
    simShare,
    matches,
    closer,
    step1,
    step1Short,
    summary: `${count(targetCount)} of ${count(DEFAULT_N)} simulated paths touched ${target} first (${pct(simShare)}). The quoted chance is ${pct(chance)}.`,
  };
}

// ------------------------------------------------------------------ layouts

interface LayoutProps {
  readonly titleId: string;
  /** "Why 31.9%?" (the opener's number until the explainer has its own). */
  readonly title: string;
  /** The two prices for the header, known even before (or without) a quote. */
  readonly head: { readonly target: string; readonly other: string };
  readonly symbol: string;
  readonly direction: Direction;
  readonly run: Run | undefined;
  readonly m: Model | null;
  readonly sim: ReturnType<typeof simulate> | null;
  readonly reduced: boolean;
  readonly playKey: number;
  readonly startAt: number;
  readonly onTally: (t: Tally) => void;
  readonly onClose: () => void;
  readonly onReplay: () => void;
  readonly liveMark: number | undefined;
  readonly moved: number | null;
  /** The engine chance at the moved price (b / (a + b) there). */
  readonly movedChance: number | null;
  readonly tick: number;
  readonly editing: boolean;
  readonly onToggleEdit: () => void;
  readonly editor: ReactNode;
  readonly cta: { readonly label: string; readonly href: string | undefined; readonly onClick: () => void };
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly mock: boolean;
  readonly swipe: SwipeHandlers | null;
}

/** "Chance SOL hits $70 before $58" with the prices in sage / clay (600). */
function Question({ symbol, head, lead, children }: { symbol: string; head: LayoutProps["head"]; lead?: string; children?: ReactNode }) {
  return (
    <>
      {lead ? `${lead} ` : ""}
      {symbol} hits <span className="num font-semibold text-up-text">{head.target}</span> <span className="before-word-ui">before</span>{" "}
      <span className="num font-semibold text-down-text">{head.other}</span>
      {children}
    </>
  );
}

function Disc({ symbol, size }: { symbol: string; size: 44 | 36 }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-ink font-display leading-none text-on-ink"
      style={{ width: size, height: size, fontSize: size === 44 ? 22 : 18 }}
    >
      {symbol.slice(0, 1)}
    </span>
  );
}

function CloseButton({ onClose, size }: { onClose: () => void; size: 36 | 34 }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-ink-a1 text-ink-2 transition-colors hover:bg-ink-a2 hover:text-ink"
      style={{ width: size, height: size }}
    >
      <Close size={16} />
    </button>
  );
}

function GlassChip({ className = "", children, small }: { className?: string; children: ReactNode; small?: boolean }) {
  return (
    <span
      className={`${s.chip} absolute inline-flex items-center whitespace-nowrap rounded-sm bg-glass ${small ? "gap-1 px-[7px] py-[3px] text-[12px] leading-[15px]" : "gap-[5px] px-2 py-1 text-[12px] leading-[15px]"} text-ink-2 ${className}`}
    >
      {children}
    </span>
  );
}

const upperTone = (m: Model | null) => (m && !m.targetIsUpper ? "text-down-text" : "text-up-text");
const lowerTone = (m: Model | null) => (m && !m.targetIsUpper ? "text-up-text" : "text-down-text");

/** Paths hero: grain field + the simulation canvas + glass chips. Lines sit `pad` px in from the edges. */
function PathsHero({
  p,
  compact,
}: {
  p: LayoutProps;
  compact: boolean;
}) {
  const { m, sim, run } = p;
  const H = compact ? 262 : 420;
  const pad = compact ? 36 : 44;
  const originX = compact ? 20 : 30;
  const yNow = run ? pad + ((run.upper - run.mark) / (run.upper - run.lower)) * (H - 2 * pad) : H / 2;
  const swap = !!m && !m.targetIsUpper;
  const flip = swap ? { u_up: "#B5654A", u_down: "#4E7A5D" } : undefined;
  const flipDark = swap ? { u_up: "#E0937A", u_down: "#8DB89A" } : undefined;
  const upName = m ? (m.targetIsUpper ? "Target" : m.otherName) : "Target";
  const loName = m ? (m.targetIsUpper ? m.otherName : "Target") : "Floor";
  const priceCls = compact ? "num font-semibold text-[12px] leading-[15px]" : "num font-semibold text-[13px] leading-4";

  return (
    <Grain
      fill={compact ? "why.sheetPathsHero" : "why.pathsHero"}
      {...(flip ? { uniforms: flip } : {})}
      {...(flipDark ? { darkUniforms: flipDark } : {})}
      className="relative w-full shrink-0 border border-line"
      style={{ height: H }}
    >
      {sim && m ? (
        <WhyPaths
          sim={sim}
          targetIsUpper={m.targetIsUpper}
          playKey={p.playKey}
          startAt={p.startAt}
          reduced={p.reduced}
          originX={originX}
          padTop={pad}
          padBottom={pad}
          padRight={compact ? 10 : 14}
          opacity={compact ? { light: 0.13, dark: 0.12 } : { light: 0.12, dark: 0.11 }}
          highlight={compact ? 1 : 2}
          onTally={p.onTally}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          {p.error ? null : <span className="rounded-sm bg-glass px-3 py-1.5 text-[13px] text-ink-2">Getting a live quote…</span>}
        </div>
      )}
      {m ? (
        <>
          <GlassChip small={compact} className={compact ? "left-2 top-1.5" : "left-3 top-2.5"}>
            <span className={`${priceCls} ${upperTone(m)}`}>{m.upperPrice}</span>
            <span>
              <Nums>{compact ? upName.toLowerCase() : `${upName} · ${m.upperDist} above`}</Nums>
            </span>
          </GlassChip>
          <GlassChip small={compact} className={compact ? "bottom-[7px] left-2" : "bottom-2.5 left-3"}>
            <span className={`${priceCls} ${lowerTone(m)}`}>{m.lowerPrice}</span>
            <span>
              <Nums>{compact ? loName.toLowerCase() : `${loName} · ${m.lowerDist} below`}</Nums>
            </span>
          </GlassChip>
          <GlassChip small={compact} className={compact ? "right-2 top-1.5" : "right-3 top-2.5"}>
            <span className={`${priceCls} ${upperTone(m)}`}>{count(m.upperCount)}</span>
            <span>
              <Nums>{compact ? `hit ${m.upperPrice} first` : `touched ${m.upperPrice} first`}</Nums>
            </span>
          </GlassChip>
          <GlassChip small={compact} className={compact ? "bottom-[7px] right-2" : "bottom-2.5 right-3"}>
            <span className={`${priceCls} ${lowerTone(m)}`}>{count(m.lowerCount)}</span>
            <span>
              <Nums>{compact ? `hit ${m.lowerPrice} first` : `touched ${m.lowerPrice} first`}</Nums>
            </span>
          </GlassChip>
          {!compact ? (
            <span
              className={`${s.chip} absolute inline-flex items-center gap-[5px] rounded-[5px] bg-ink px-[7px] py-[3px] font-mono text-[11px] leading-[14px] text-on-ink`}
              style={{ left: originX - 16, top: Math.max(40, yNow - 40) }}
            >
              <span className="text-on-ink-2">Now</span>
              {m.mark}
            </span>
          ) : null}
        </>
      ) : null}
    </Grain>
  );
}

/** Split bar: target share in sage, then (while running) the paths still in flight, then the other side in clay. */
function SplitBar({ m, h, gap }: { m: Model | null; h: number; gap: number }) {
  const n = DEFAULT_N;
  const t = m ? m.targetCount / n : 0;
  const o = m ? m.otherCount / n : 0;
  const open = 1 - t - o;
  return (
    <div className="flex w-full" style={{ height: h, gap }} aria-hidden="true">
      {t > 0 ? <span className={`${s.bar} rounded-full bg-up`} style={{ width: `${t * 100}%` }} /> : null}
      {open > 0.0005 ? <span className={`${s.bar} rounded-full bg-ink-a1`} style={{ width: `${open * 100}%` }} /> : null}
      {o > 0 ? <span className={`${s.bar} rounded-full bg-down`} style={{ width: `${o * 100}%` }} /> : null}
    </div>
  );
}

/**
 * While the run plays the counter is the simulated share ("So far"); once it lands it settles on the
 * quoted chance ("Chance", as in the mockup) and the note under it reports what this run gave.
 */
function counterValue(m: Model | null): string {
  if (m?.done) return pct(m.chance);
  if (!m || !Number.isFinite(m.simShare) || m.decided < SO_FAR_MIN) return "—";
  return pct(m.simShare);
}

/** The running share is set in ink-3 (it is not the chance yet) and settles into ink once the run lands. */
const counterTone = (m: Model | null) => (m?.done ? `${s.settle} text-ink` : "text-ink-3");

function counterLabel(m: Model | null): string {
  return m?.done ? "Chance" : "So far";
}

function MatchNote({ m, compact }: { m: Model | null; compact: boolean }) {
  if (!m) return <span />;
  if (!m.done) {
    return (
      <span className={`min-w-0 tabular-nums ${compact ? "text-[12px] leading-[15px]" : "text-[13px] leading-4"} text-ink-2`}>
        Simulating · {count(m.decided)} of {count(DEFAULT_N)} landed
      </span>
    );
  }
  const text = m.matches
    ? compact
      ? "Matches the formula"
      : `Simulated ${pct(m.simShare)} · matches the formula`
    : `Simulated ${pct(m.simShare)} · formula ${pct(m.chance)}`;
  return (
    // Never truncated: this is the reassurance the run is for. Long prices wrap the legend row instead.
    <span className={`${s.settle} inline-flex tabular-nums min-w-0 items-start ${compact ? "gap-[5px] text-[12px] leading-[15px]" : "gap-1.5 text-[13px] leading-4"} text-ink-2`}>
      <Check size={compact ? 13 : 14} className="mt-px shrink-0 text-up" />
      <span className="min-w-0">
        <Nums>{text}</Nums>
      </span>
    </span>
  );
}

/**
 * The live price moved enough to change the chance by ≥ 0.5 point since this run started: say so under
 * the paths (never over them: the lines, touch dots and chips stay clear) and offer a replay there.
 */
function MovedRow({ p, compact = false }: { p: LayoutProps; compact?: boolean }) {
  if (p.moved === null) return null;
  return (
    <div
      className={`${s.replayChip} flex items-center justify-between gap-3 ${compact ? "rounded-md bg-ink-a1 py-1.5 pl-3 pr-1.5 text-[12px] leading-[15px]" : "text-[13px] leading-4"}`}
    >
      <p className="min-w-0 text-ink-2">
        Price moved to <span className="num font-semibold text-ink">{fmtPrice(p.moved, p.tick)}</span>
        {p.movedChance !== null ? (
          <>
            {" · chance now "}
            <span className="num font-semibold text-ink">{pct(p.movedChance)}</span>
          </>
        ) : compact ? (
          ""
        ) : (
          " since this run started"
        )}
        .
      </p>
      <button
        type="button"
        onClick={p.onReplay}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium text-ink transition-colors hover:bg-ink-a1 ${compact ? "px-2.5 py-1.5" : "-my-1 px-2.5 py-1"}`}
      >
        <RotateCcw size={14} />
        Replay at this price
      </button>
    </div>
  );
}

function ModalLayout(p: LayoutProps) {
  const { m, symbol } = p;
  return (
    <div className="flex max-h-[calc(100dvh-32px)] flex-col">
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-line pb-[17px] pl-7 pr-6 pt-[18px]">
        <div className="flex min-w-0 items-center gap-3.5">
          <Disc symbol={symbol} size={44} />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id={p.titleId} className="font-display text-[28px] leading-[1.15] tracking-[-0.5px] text-ink">
              <Nums>{p.title}</Nums>
            </h2>
            <span className="text-[14px] leading-[17px] text-ink-2">
              <Question symbol={symbol} head={p.head} lead="Chance" />
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          {p.liveMark !== undefined ? (
            <span className="inline-flex items-center gap-[7px] rounded-full border border-line-2 px-3 py-[7px] text-[13px] leading-4">
              <span aria-hidden="true" className={`${s.liveDot} inline-block size-[7px] rounded-full bg-up`} />
              {p.run && p.moved !== null ? (
                <>
                  {/* Everything below describes the run's price; once the live price has moved enough to change
                      the chance (the "Price moved · Replay" row), the chip says so. A smaller tick keeps the
                      mockup's "● Live price" and the caption names the run's own price. */}
                  <span className="text-ink-2">Explained at</span>
                  <span className="num font-semibold text-ink">{fmtPrice(p.run.mark, p.tick)}</span>
                  <span className="text-ink-3">
                    · live <span className="num">{fmtPrice(p.liveMark, p.tick)}</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="text-ink-2">Live price</span>
                  <span className="num font-semibold text-ink">{fmtPrice(p.liveMark, p.tick)}</span>
                </>
              )}
            </span>
          ) : null}
          <CloseButton onClose={p.onClose} size={36} />
        </div>
      </header>

      {/* Body */}
      <div className="flex min-h-0 flex-1 gap-8 overflow-y-auto overscroll-contain px-7 py-6 [scrollbar-width:thin]">
        <div className="flex min-w-0 flex-[0_1_572px] flex-col gap-3.5">
          <PathsHero p={p} compact={false} />
          {p.moved !== null ? (
            <MovedRow p={p} />
          ) : (
            <div className="flex items-baseline justify-between gap-4">
              <p className="text-[13px] leading-4 text-ink-2">
                <Nums>
                  {m && p.liveMark !== undefined && fmtPrice(p.liveMark, p.tick) !== m.mark
                    ? `Each line is one possible future from ${m.mark}, where this run began.`
                    : `Each line is one possible future for ${symbol}, starting at ${m?.mark ?? "the live price"}.`}
                </Nums>
              </p>
              <span className="shrink-0 font-mono text-[11px] leading-[14px] text-ink-2">simulated time →</span>
            </div>
          )}
          <div className="flex items-end gap-6 pt-1.5">
            <div className="flex min-w-[122px] flex-col gap-0.5">
              <span className="text-[13px] leading-4 text-ink-2">{counterLabel(m)}</span>
              <span className={`num text-[48px] leading-none tracking-[-1px] transition-colors ${counterTone(m)}`}>{counterValue(m)}</span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2 pb-1">
              <p className="text-[16px] leading-[19px] text-ink tabular-nums">
                <span className="font-semibold text-up-text">{count(m?.targetCount ?? 0)}</span> of {count(DEFAULT_N)} paths touched{" "}
                <span className="num font-semibold text-up-text">{m?.target ?? ""}</span> first
              </p>
              <SplitBar m={m} h={8} gap={3} />
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <MatchNote m={m} compact={false} />
                <span className="ml-auto shrink-0 whitespace-nowrap text-[13px] font-medium leading-4 text-down-text tabular-nums">
                  {count(m?.otherCount ?? 0)} touched <span className="num">{m?.other ?? ""}</span> first
                </span>
              </div>
            </div>
          </div>
        </div>

        <ExplainColumn p={p} />
      </div>

      {p.editing ? <div className="shrink-0 border-t border-line px-7 py-2.5">{p.editor}</div> : null}

      {/* Footer */}
      <footer className="flex shrink-0 items-center justify-between gap-4 border-t border-line px-7 pb-5 pt-[15px]">
        <div className="flex items-center gap-2.5">
          <PillButton onClick={p.onReplay} icon={<RotateCcw size={16} />} ariaKeyshortcuts="R">
            Replay
            <kbd className="ml-0 inline-flex h-4 items-center rounded-xs border border-line-2 px-[5px] font-mono text-[11px] font-normal leading-[14px] text-ink-2">R</kbd>
          </PillButton>
          <PillButton onClick={p.onToggleEdit} icon={<SlidersHorizontal size={16} />} pressed={p.editing}>
            Try other prices
          </PillButton>
        </div>
        <div className="flex items-center gap-6">
          <Amount label="If right" value={m?.ifRight} tone="up" />
          <Amount label="If wrong" value={m?.ifWrong} tone="down" />
          <Cta cta={p.cta} className="px-[22px] py-[13px] text-[15px] leading-[18px]" />
        </div>
      </footer>
      <LiveSummary m={m} mock={p.mock} />
    </div>
  );
}

function ExplainColumn({ p }: { p: LayoutProps }) {
  const { m } = p;
  if (p.error) {
    return (
      <div className="flex w-[300px] shrink-0 flex-col gap-3">
        <h3 className="font-display text-[24px] leading-[1.2] tracking-[-0.3px] text-ink">Couldn’t get a live quote</h3>
        <p className="text-[14px] leading-[1.45] text-ink-2">
          The chance that <Question symbol={p.symbol} head={p.head} /> depends on where the price is now, and we couldn’t read it. {p.error}
        </p>
        <button type="button" onClick={p.onRetry} className="btn btn-secondary btn-compact self-start">
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="flex w-[300px] shrink-0 flex-col gap-[18px]">
      <h3 className="font-display text-[24px] leading-[1.2] tracking-[-0.3px] text-ink">
        Why it’s <span className="num">{m ? pct(m.chance) : "…"}</span>
      </h3>
      <Step n={1} title="Measure both distances">
        <p>
          <Nums>{m?.step1 ?? "…"}</Nums>
        </p>
        {m && p.run ? <DistanceBar m={m} q={p.run} /> : null}
      </Step>
      <Step n={2} title="The closer price is hit first more often">
        <p>
          <Nums>{m?.closer.sentence ?? "…"}</Nums>
        </p>
      </Step>
      <Step n={3} title={`Chance = ${m ? m.otherName.toLowerCase() : "floor"} distance ÷ range`}>
        <p>Your chance is the share of the range that sits on the {m ? m.otherName.toLowerCase() : "floor"} side.</p>
        <p className="num rounded-md bg-ink-a1 px-3 py-[9px] font-mono text-[13px] leading-[17px] text-ink">{m?.formula ?? "…"}</p>
      </Step>
      <div className="flex gap-2.5 border-t border-line pt-3.5">
        <Info size={16} className="mt-px shrink-0 text-ink-2" />
        <p className="text-[13px] leading-[1.45] text-ink-2">
          No direction assumed: up and down moves are equally likely (no drift), so only distance matters. Fees and funding (
          <Nums>{m?.fees ?? "…"}</Nums>) come
          out of your stake and are shown in your ticket. They never change the chance.
        </p>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-line-2 text-[12px] font-semibold leading-[15px] text-ink">
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5 text-[14px] leading-[1.45] text-ink tabular-nums">
        <h4 className="text-[15px] font-semibold leading-[1.3] text-ink">{title}</h4>
        {children}
      </div>
    </div>
  );
}

/** Step 1's bar: lower price | now dot | upper price, segments to scale, gaps labelled. */
function DistanceBar({ m, q }: { m: Model; q: Run }) {
  const W = 264;
  const inner = W - 6;
  const lowW = Math.round(inner * ((q.mark - q.lower) / (q.upper - q.lower)));
  const dotX = lowW + 3;
  const nowCenter = Math.min(W - 44, Math.max(44, dotX));
  const lowTone = m.targetIsUpper ? "down" : "up";
  const highTone = m.targetIsUpper ? "up" : "down";
  return (
    <div className="relative h-12 w-full max-w-[264px]" aria-hidden="true">
      <span
        className={`num absolute top-0 -translate-x-1/2 text-[12px] font-semibold leading-[15px] ${lowTone === "up" ? "text-up-text" : "text-down-text"}`}
        style={{ left: Math.max(18, lowW / 2) }}
      >
        {m.lowerDist}
      </span>
      <span
        className={`num absolute top-0 -translate-x-1/2 text-[12px] font-semibold leading-[15px] ${highTone === "up" ? "text-up-text" : "text-down-text"}`}
        style={{ left: Math.min(W - 18, dotX + 3 + (W - dotX - 3) / 2) }}
      >
        {m.upperDist}
      </span>
      <span className={`absolute top-[22px] h-1 rounded-[2px] ${lowTone === "up" ? "bg-up" : "bg-down"}`} style={{ left: 0, width: Math.max(0, lowW - 1) }} />
      <span className={`absolute top-[22px] h-1 rounded-[2px] ${highTone === "up" ? "bg-up" : "bg-down"}`} style={{ left: dotX + 4, right: 0 }} />
      <span className="absolute top-[19px] size-2.5 -translate-x-1/2 rounded-full border-2 border-card bg-ink" style={{ left: dotX }} />
      <span className="num absolute left-0 top-[33px] font-mono text-[11px] leading-[14px] text-ink-2">{m.lowerPrice}</span>
      <span className="num absolute top-[33px] -translate-x-1/2 font-mono text-[11px] leading-[14px] text-ink" style={{ left: nowCenter }}>
        {m.mark}
      </span>
      <span className="num absolute right-0 top-[33px] font-mono text-[11px] leading-[14px] text-ink-2">{m.upperPrice}</span>
    </div>
  );
}

function PillButton({
  onClick,
  icon,
  children,
  pressed,
  ariaKeyshortcuts,
  compact,
}: {
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
  pressed?: boolean;
  ariaKeyshortcuts?: string;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      aria-keyshortcuts={ariaKeyshortcuts}
      className={`inline-flex shrink-0 items-center rounded-full border text-[14px] font-medium leading-[17px] text-ink transition-colors hover:border-ink ${
        pressed ? "border-ink bg-raised" : "border-line-2"
      } ${compact ? "gap-1.5 px-3.5 py-[12px]" : "h-[37px] gap-2 px-4"}`}
    >
      {icon}
      {children}
    </button>
  );
}

function Amount({ label, value, tone }: { label: string; value: string | undefined; tone: "up" | "down" }) {
  return (
    <div className="flex flex-col items-end gap-px">
      <span className="text-[12px] leading-[15px] text-ink-2">{label}</span>
      <span className={`num text-[16px] font-semibold leading-[19px] ${tone === "up" ? "text-up-text" : "text-down-text"}`}>{value ?? "…"}</span>
    </div>
  );
}

function Cta({ cta, className = "" }: { cta: LayoutProps["cta"]; className?: string }) {
  const inner = (
    <>
      <span>
        <Nums>{cta.label}</Nums>
      </span>
      <ArrowRight size={16} />
    </>
  );
  const cls = `btn btn-primary gap-2 ${className}`;
  return cta.href ? (
    <Link href={cta.href} onClick={cta.onClick} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={cta.onClick} className={cls}>
      {inner}
    </button>
  );
}

/** Screen-reader result, announced once per run when it settles. */
function LiveSummary({ m, mock }: { m: Model | null; mock: boolean }) {
  return (
    <p className="sr-only" aria-live="polite" role="status">
      {m?.done ? m.summary : ""}
      {mock ? " Sample data: the live quote is unavailable." : ""}
    </p>
  );
}

function SheetLayout(p: LayoutProps) {
  const { m, symbol } = p;
  // "Prices" opens the editor under the steps: bring it into view (the footer stays pinned).
  const editorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (p.editing) editorRef.current?.scrollIntoView({ block: "nearest", behavior: p.reduced ? "auto" : "smooth" });
  }, [p.editing, p.reduced]);
  return (
    <div className="flex h-full min-w-0 flex-col">
      {/* Grabber + header: drag down to dismiss. */}
      <div className="shrink-0 touch-none select-none px-5 pb-3.5 pt-2.5" {...(p.swipe ?? {})}>
        <div className="flex justify-center pb-3.5" aria-hidden="true">
          <span className="h-[5px] w-9 rounded-[3px] bg-line-2" />
        </div>
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Disc symbol={symbol} size={36} />
            <div className="flex min-w-0 flex-col gap-px">
              <h2 id={p.titleId} className="font-display text-[26px] leading-[1.15] tracking-[-0.5px] text-ink">
                <Nums>{p.title}</Nums>
              </h2>
              <span className="text-[13px] leading-4 text-ink-2">
                <Question symbol={symbol} head={p.head}>
                  <Nums>{p.liveMark !== undefined ? ` · now ${fmtPrice(p.liveMark, p.tick)}` : ""}</Nums>
                </Question>
              </span>
            </div>
          </div>
          <CloseButton onClose={p.onClose} size={34} />
        </header>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 [scrollbar-width:thin]">
        <div className="flex min-w-0 flex-col gap-3.5 pb-4">
          <PathsHero p={p} compact />
          <MovedRow p={p} compact />

          <div className="flex items-center gap-4">
            {/* M11 has no label over the figure; "So far" / "Chance" is still read out. */}
            <span className="flex min-w-[102px] flex-col">
              <span className="sr-only">{counterLabel(m)} </span>
              <span className={`num text-[40px] leading-none tracking-[-0.8px] transition-colors ${counterTone(m)}`}>{counterValue(m)}</span>
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
              <p className="text-[14px] font-medium leading-[1.4] text-ink tabular-nums">
                {count(m?.targetCount ?? 0)} of {count(DEFAULT_N)} paths hit <span className="num">{m?.target ?? ""}</span> first
              </p>
              <SplitBar m={m} h={6} gap={2} />
              <MatchNote m={m} compact />
            </div>
          </div>

          {p.error ? (
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <p className="text-[14px] font-semibold text-ink">Couldn’t get a live quote</p>
              <p className="text-[13px] leading-[1.4] text-ink-2">
                The chance depends on where {symbol} is now, and we couldn’t read it. {p.error}
              </p>
              <button type="button" onClick={p.onRetry} className="btn btn-secondary btn-compact self-start">
                Try again
              </button>
            </div>
          ) : (
            <ol className="flex flex-col gap-2.5 border-t border-line pt-3">
              <SheetStep n={1} title="Measure both distances" body={m?.step1Short ?? "…"} />
              <SheetStep n={2} title="The closer price is hit first more often" body={m?.closer.short ?? "…"} />
              <SheetStep n={3} title={`Chance = ${m ? m.otherName.toLowerCase() : "floor"} distance ÷ range`} body={m?.formula ?? "…"} mono />
            </ol>
          )}

          <p className="text-[12px] leading-[1.4] text-ink-2">
            No direction assumed (no drift). Fees and funding (<Nums>{m?.fees ?? "…"}</Nums>) are shown separately and never change the chance.
          </p>

          {p.editing ? (
            <div ref={editorRef} className="scroll-mb-4 border-t border-line pt-3">
              {p.editor}
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 flex-col gap-3.5 px-5 pb-[26px] pt-3">
        <div className="flex items-center gap-2.5">
          <PillButton onClick={p.onReplay} icon={<RotateCcw size={16} />} compact ariaKeyshortcuts="R">
            Replay
          </PillButton>
          <PillButton onClick={p.onToggleEdit} icon={<SlidersHorizontal size={16} />} pressed={p.editing} compact>
            Prices
          </PillButton>
          <Cta cta={{ ...p.cta, label: p.cta.label.replace(/ · \$[\d,.]+$/, "") }} className="h-[46px] min-w-0 flex-1 px-4 text-[15px] leading-[18px]" />
        </div>
        <p className="text-center text-[12px] leading-[15px] text-ink-2">
          If right <span className="num font-semibold text-up-text">{m?.ifRight ?? "…"}</span> · If wrong{" "}
          <span className="num font-semibold text-down-text">{m?.ifWrong ?? "…"}</span>
        </p>
      </div>
      <LiveSummary m={m} mock={p.mock} />
    </div>
  );
}

function SheetStep({ n, title, body, mono }: { n: number; title: string; body: string; mono?: boolean }) {
  return (
    <li className="flex gap-2.5">
      <span className="inline-flex size-[22px] shrink-0 items-center justify-center rounded-full border border-line-2 text-[12px] font-semibold leading-[15px] text-ink">
        {n}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
        <span className="text-[14px] font-semibold leading-[1.4] text-ink">{title}</span>
        {/* Prose in Inter with mono figures (<Nums>): fitLine measures it that way, so step 2 stays on one line. */}
        <span className={`text-[13px] leading-[1.4] text-ink-2 ${mono ? "num font-mono" : ""}`}>{mono ? body : <Nums>{body}</Nums>}</span>
      </div>
    </li>
  );
}

// ------------------------------------------------------------------ "Try other prices"

function PriceEditor({
  symbol,
  direction,
  mark,
  step,
  bump,
  tick,
  levels,
  presetId,
  onLevels,
  changed,
  onReset,
  busy,
  error,
  compact,
}: {
  symbol: string;
  direction: Direction;
  mark: number;
  /** Snap for typed prices and presets (SOL $0.10). */
  step: number;
  /** One +/− press (SOL ≈ $0.50: $70 → $75 in ten presses). */
  bump: number;
  tick: number;
  levels: Levels;
  /** The preset last picked (the live mark moves, so presets are remembered, not re-derived). */
  presetId: string | null;
  onLevels: (l: Levels, presetId?: string) => void;
  /** The prices differ from the bet's own. */
  changed: boolean;
  onReset: () => void;
  busy: boolean;
  error: string | null;
  compact: boolean;
}) {
  const up = direction === "up";
  const preset = PRESETS.find((pr) => pr.id === presetId);
  const issue = levelIssues(symbol, mark, levels)[0];
  const set = (which: "upper" | "lower", v: number) => onLevels({ ...levels, [which]: constrainLevel(which, v, mark, step) });
  const fields = (
    [
      ["upper", up ? "Target" : "Ceiling", up ? "up" : "down"],
      ["lower", up ? "Floor" : "Target", up ? "down" : "up"],
    ] as const
  ).map(([which, label, tone]) => (
    <Stepper
      key={which}
      label={label}
      tone={tone}
      value={levels[which]}
      step={step}
      bump={bump}
      decimals={displayDecimals(tick)}
      onChange={(v) => set(which, v)}
      compact={compact}
    />
  ));
  const status = issue ? issue.message : error ? error : busy ? "Getting a quote…" : null;
  // Desktop: one calm row (presets · steppers · status / reset); the status wraps in its own slot, so
  // an error never reflows the presets. Phone: presets, then the two steppers side by side in the sheet.
  return (
    <div className={`flex ${compact ? "min-w-0 flex-col gap-2.5" : "items-center gap-4"}`}>
      <div className={`flex items-center gap-1.5 ${compact ? "flex-wrap" : "shrink-0 flex-nowrap"}`} role="group" aria-label="Preset prices">
        {PRESETS.map((pr) => {
          const on = preset?.id === pr.id;
          return (
            <button
              key={pr.id}
              type="button"
              aria-pressed={on}
              onClick={() => onLevels(presetLevels(mark, pr, direction, step), pr.id)}
              className={`inline-flex items-center gap-[5px] whitespace-nowrap rounded-full border px-[11px] text-[12px] leading-[15px] transition-colors ${compact ? "h-9" : "h-8"} ${
                on ? "border-ink bg-raised font-medium text-ink" : "border-line-2 text-ink-2 hover:border-ink hover:text-ink"
              }`}
            >
              {on ? <Check size={12} /> : null}
              <span>
                <Nums>{pr.label}</Nums>
              </span>
            </button>
          );
        })}
        <span
          className={`inline-flex items-center gap-[5px] whitespace-nowrap rounded-full border px-[11px] text-[12px] leading-[15px] ${compact ? "h-9" : "h-8"} ${
            !preset ? "border-ink bg-raised font-medium text-ink" : "border-line-2 text-ink-3"
          }`}
        >
          {!preset ? <Check size={12} /> : null}
          Custom
        </span>
      </div>
      <div className={compact ? "grid grid-cols-2 gap-2" : "flex shrink-0 items-center gap-2"}>{fields}</div>
      <div className={`flex min-w-0 items-center gap-3 ${compact ? "justify-between" : "flex-1 justify-end"}`}>
        <p
          className={`min-w-0 text-[12px] leading-[15px] ${compact ? "" : "line-clamp-2"} ${issue || error ? "text-down-text" : "text-ink-2"}`}
          role="status"
          aria-live="polite"
        >
          {status ? <Nums>{status}</Nums> : <span className="sr-only">Live quote for these prices.</span>}
        </p>
        {changed ? (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium leading-[15px] text-ink-2 transition-colors hover:bg-ink-a1 hover:text-ink"
          >
            <RotateCcw size={13} />
            Reset
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The next / previous multiple of `bump` from `value` (70.10 → 70.50 / 70.00), snapped to `step`. */
function bumped(value: number, bump: number, step: number, dir: 1 | -1): number {
  const k = value / bump;
  const next = dir > 0 ? Math.floor(k + 1e-9) + 1 : Math.ceil(k - 1e-9) - 1;
  return snap(next * bump, step);
}

function Stepper({
  label,
  tone,
  value,
  step,
  bump,
  decimals,
  onChange,
  compact,
}: {
  label: string;
  tone: "up" | "down";
  value: number;
  step: number;
  bump: number;
  decimals: number;
  onChange: (v: number) => void;
  compact: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft.replace(/[$,\s]/g, ""));
    setDraft(null);
    if (Number.isFinite(v) && v > 0) onChange(snap(v, step));
  };
  const id = useId();
  const shown = value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: Math.max(decimals, 6) });
  const nudge = (dir: 1 | -1) => {
    setDraft(null);
    onChange(bumped(value, bump, step, dir));
  };
  const bumpText = Number.isInteger(bump) ? `$${bump.toLocaleString("en-US")}` : `$${bump.toFixed(2)}`;
  const input = (
    <span className={`flex min-w-0 items-center ${compact ? "flex-1 justify-center" : ""}`}>
      <span aria-hidden="true" className="num text-[14px] leading-[17px] text-ink-2">
        $
      </span>
      <input
        id={id}
        inputMode="decimal"
        value={draft ?? shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            nudge(e.key === "ArrowUp" ? 1 : -1);
          }
        }}
        aria-describedby={`${id}-hint`}
        // Phone: as wide as the value, so "$70.00" sits centred as one word in the cell.
        style={compact ? { width: `${Math.max(4, (draft ?? shown).length) + 0.6}ch` } : undefined}
        className={`num min-w-0 bg-transparent text-[14px] font-medium leading-[17px] text-ink outline-none ${compact ? "max-w-[96px]" : "w-[64px]"}`}
      />
      <span id={`${id}-hint`} className="sr-only">
        Arrow keys or the buttons move it by {bumpText}.
      </span>
    </span>
  );
  // 44 px touch targets on phones; on desktop 36 px buttons with a 44 px hit area.
  const btn = `relative inline-flex shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-ink-a1 hover:text-ink ${
    compact ? "size-11" : `size-9 ${s.hit}`
  }`;
  const minus = (
    <button type="button" aria-label={`${label} down ${bumpText}`} title={`−${bumpText}`} onClick={() => nudge(-1)} className={btn}>
      <Minus size={16} />
    </button>
  );
  const plus = (
    <button type="button" aria-label={`${label} up ${bumpText}`} title={`+${bumpText}`} onClick={() => nudge(1)} className={btn}>
      <Plus size={16} />
    </button>
  );
  const name = (
    <label htmlFor={id} className="inline-flex items-center gap-1.5 text-[12px] font-medium leading-[15px] text-ink-2">
      <span aria-hidden="true" className={`h-0.5 w-2 rounded-full ${tone === "up" ? "bg-up" : "bg-down"}`} />
      {label}
    </label>
  );
  if (compact) {
    // Phone: the name on top, then − value + across the half-width cell (fits the 350 px sheet).
    return (
      <div className="flex min-w-0 flex-col gap-0.5 rounded-field border border-line-2 bg-raised px-0.5 pb-0.5 pt-1.5">
        <span className="px-2">{name}</span>
        <div className="flex min-w-0 items-center">
          {minus}
          {input}
          {plus}
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-11 items-center gap-0.5 rounded-field border border-line-2 bg-raised pl-3 pr-1">
      <span className="mr-2 inline-flex">{name}</span>
      {input}
      {minus}
      {plus}
    </div>
  );
}
