"use client";

import { useRef, useState } from "react";
import type { Candle, Quote } from "@/lib/api/types";
import {
  level,
  pctSigned,
  price as fmtPrice,
  usd,
  usdShort,
  usdSigned,
} from "@/lib/format";
import type { Levels } from "@/lib/levels";
import { Grain } from "../../ui/Grain";
import { LiveChip } from "../../ui/Chips";
import {
  chanceFormula,
  EXAMPLE_STAKE,
  plain,
  utcDay,
  utcTime,
  type QuoteStatus,
  type Replay,
} from "../data";
import {
  DASH,
  FigureCaption,
  Glossary,
  LevelPill,
  PendingValue,
  type GlossaryTerm,
} from "../parts";
import { PriceLine, priceRange, useBox } from "../PriceLine";
import { stakeCaptionText } from "./stake-copy";
import s from "../onboarding.module.css";

/*
 * The 790 × 868 figure panels of 02a/02b/02c. Geometry follows design.pen at 1440 × 900 and
 * scales with the panel: the chart band runs from 110/868 to 750/868 of the height, the right rail
 * sits 58 px in from the right edge, pills end 72 px in. Prices map to the band linearly, and the
 * field shader's level lines get the same positions (u_target / u_floor = 1 − y / height), so the
 * shader's sage and clay lines sit exactly where the chart says.
 */

const CHART_TOP = 110 / 868;
const TIDES_DARK = { u_ink: "#A6A49D" } as const;
const CHART_H = 640 / 868;

/** Glossary copy shared by the three screens, with live numbers. */
export function glossaryDefs(
  mark: number | undefined,
  levels: Levels | null,
  quote: Quote | undefined,
) {
  const T = levels ? level(levels.upper) : DASH;
  const F = levels ? level(levels.lower) : DASH;
  const right = quote?.outcomes.getBackIfTarget;
  const wrong = quote?.outcomes.getBackIfStop;
  return {
    target: {
      text: (
        <>
          The price above today&rsquo;s that wins. If SOL trades at {T} before
          it touches {F}, your {usdShort(EXAMPLE_STAKE)} comes back as{" "}
          {right !== undefined ? `${usd(right)}.` : "the quoted payout."}
        </>
      ),
      foot:
        levels && mark
          ? `${T} · ${pctSigned((levels.upper - mark) / mark)} From ${fmtPrice(mark)}`
          : DASH,
    },
    floor: {
      text: (
        <>
          The price below today&rsquo;s that ends the bet. Touch {F} first and
          you usually lose{" "}
          {wrong !== undefined
            ? usd(Math.max(0, EXAMPLE_STAKE - wrong))
            : `part of your ${usdShort(EXAMPLE_STAKE)}`}
          ; a jump past it costs at most your {usdShort(EXAMPLE_STAKE)} stake.
        </>
      ),
      foot:
        levels && mark
          ? `${F} · ${pctSigned((levels.lower - mark) / mark)} From ${fmtPrice(mark)}`
          : DASH,
    },
    settles: {
      text: (
        <>
          A bet closes the moment SOL&rsquo;s Phoenix mark price touches your
          target or your floor — whichever comes first. No expiry, no one
          decides by hand.
        </>
      ),
      foot: "Source · Phoenix SOL-PERP mark",
    },
  } as const;
}

/** Centre-of-figure note while the chart has no data: loading, or "retrying" after a failed fetch. */
function ChartStatus({ failed }: { failed: boolean }) {
  return (
    <span
      role="status"
      className="absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2"
    >
      <LevelPill
        dot={failed ? "down" : null}
        label={
          failed
            ? "SOL price history unavailable · retrying"
            : "Loading SOL prices…"
        }
      />
    </span>
  );
}

/** Makes sure `price` sits at least `minY` from the top of the band, by raising `hi` if needed. */
function withHeadroom(
  r: { lo: number; hi: number },
  price: number,
  chartTop: number,
  chartH: number,
  minY: number,
) {
  const y = chartTop + ((r.hi - price) / (r.hi - r.lo)) * chartH;
  if (y >= minY) return r;
  const k = Math.min(0.9, Math.max(0.05, (minY - chartTop) / chartH));
  return { lo: r.lo, hi: (price - k * r.lo) / (1 - k) };
}

// ------------------------------------------------------------------------------------- 02a

export function TwoPricesPanel({
  closes,
  mark,
  levels,
  quote,
  candlesFailed = false,
  history = "7d",
}: {
  closes: readonly number[];
  mark: number | undefined;
  levels: Levels | null;
  quote: Quote | undefined;
  candlesFailed?: boolean;
  history?: "7d" | "48h" | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { w: W, h: H } = useBox(ref);
  const [term, setTerm] = useState<GlossaryTerm>("target");
  // Phones: the figure is short and narrow — keep the chart clear of the caption, drop the glossary.
  const narrow = W > 0 && W < 600;
  const top = narrow ? 56 : H * CHART_TOP;
  const ch = narrow ? Math.max(120, H - top - 128) : H * CHART_H;
  const ready =
    W > 0 &&
    H > 0 &&
    mark !== undefined &&
    levels !== null &&
    closes.length > 1;
  const r = levels
    ? withHeadroom(
        priceRange(closes, [levels.upper, levels.lower], 0.06),
        levels.upper,
        top,
        ch,
        H * 0.2,
      )
    : { lo: 0, hi: 1 };
  const yOf = (p: number) => top + ((r.hi - p) / (r.hi - r.lo)) * ch;
  const yT = levels ? yOf(levels.upper) : 0;
  const yF = levels ? yOf(levels.lower) : 0;
  const yN = mark !== undefined ? yOf(mark) : 0;
  // Phones: the line runs nearly full width; the level pills sit just off their lines at the right,
  // where recent prices (near the mark, between the levels) leave room.
  const nowAt = narrow ? 0.86 : 0.72;
  const railX = narrow ? W - 18 : W - 58;
  const pillRight = 72;
  // Glossary placement: below the target pill (mockup), above it, or under the floor — whichever
  // keeps the price line (above all its last stretch, by the live dot) and the pills uncovered.
  const tipW = 268;
  const tipH = term === "floor" ? 156 : 138;
  const tipX1 = W - 52;
  const tipX0 = tipX1 - tipW;
  const tip = (() => {
    type Spot = { side: "top" | "bottom"; y0: number; y1: number };
    const spots: Spot[] = [
      { side: "top", y0: yT + 24, y1: yT + 24 + tipH },
      { side: "bottom", y0: yT - 24 - tipH, y1: yT - 24 },
      { side: "top", y0: yF + 24, y1: yF + 24 + tipH },
    ];
    const n = closes.length;
    const score = ({ y0, y1 }: Spot) => {
      if (y0 < 8 || y1 > H - 150) return Number.POSITIVE_INFINITY;
      let hits = 0;
      for (let i = 0; i < n; i++) {
        const v = closes[i];
        if (v === undefined) continue;
        const x = (i / Math.max(1, n - 1)) * W * nowAt;
        const y = yOf(v);
        // The newest points count most: that's where people look.
        if (x >= tipX0 - 8 && x <= tipX1 + 8 && y >= y0 - 10 && y <= y1 + 10)
          hits += i > n * 0.9 ? 4 : 1;
      }
      for (const py of [yT, yN, yF])
        if (py + 16 > y0 && py - 16 < y1) hits += 500;
      return hits;
    };
    let best = spots[0] as Spot;
    let bestScore = score(best);
    for (const sp of spots.slice(1)) {
      const sc = score(sp);
      if (sc < bestScore) {
        best = sp;
        bestScore = sc;
      }
    }
    return best;
  })();
  const defs = glossaryDefs(mark, levels, quote);
  // The rail's distances are the formula's (quote mark, same rounding), so they add up on screen.
  const dist = quote
    ? chanceFormula(
        quote.mark,
        { upper: quote.upper, lower: quote.lower },
        quote.chance,
      )
    : null;
  const uniforms = ready
    ? { u_target: 1 - yT / H, u_floor: 1 - yF / H }
    : { u_target: -1, u_floor: -1 };

  return (
    <div ref={ref} className="absolute inset-0">
      <Grain fill="intro1.levelField" layer uniforms={uniforms} />
      {ready ? (
        <>
          <PriceLine
            className="absolute left-0"
            style={{ top }}
            values={closes}
            lo={r.lo}
            hi={r.hi}
            nowAt={nowAt}
            width={W}
            height={ch}
            lineWidth={1.5}
          />
          {/* Right rail: sage from the target to now, clay from now to the floor, a ring at now. */}
          <span
            aria-hidden="true"
            className="absolute w-0.5 bg-up"
            style={{ left: railX, top: yT, height: Math.max(0, yN - yT) }}
          />
          <span
            aria-hidden="true"
            className="absolute w-0.5 bg-down"
            style={{ left: railX, top: yN, height: Math.max(0, yF - yN) }}
          />
          <span
            aria-hidden="true"
            className="absolute size-[14px] rounded-full border-[1.5px] border-ink bg-card"
            style={{ left: railX - 6, top: yN - 7 }}
          />
          {narrow ? (
            <>
              <LevelPill
                className="absolute -translate-y-full"
                style={{ right: 30, top: yT - 6 }}
                dot="up"
                label={`Target ${level(levels.upper)}`}
                value={pctSigned((levels.upper - mark) / mark)}
                valueTone="up"
              />
              <LevelPill
                className="absolute left-3"
                style={{ top: 14 }}
                dot="up"
                label={`SOL ${fmtPrice(mark)}`}
                value="live"
              />
              <LevelPill
                className="absolute"
                style={{ right: 30, top: yF + 6 }}
                dot="down"
                label={`Floor ${level(levels.lower)}`}
                value={pctSigned((levels.lower - mark) / mark)}
                valueTone="down"
              />
            </>
          ) : (
            <>
              <span
                aria-hidden="true"
                className="absolute font-mono text-[12px] leading-[15px] tracking-[0.2px] text-up-text"
                style={{ left: railX + 9, top: (yT + yN) / 2 - 7 }}
              >
                ${dist ? dist.a : plain(levels.upper - mark)}
              </span>
              <span
                aria-hidden="true"
                className="absolute font-mono text-[12px] leading-[15px] tracking-[0.2px] text-down-text"
                style={{ left: railX + 9, top: (yN + yF) / 2 - 7 }}
              >
                ${dist ? dist.b : plain(mark - levels.lower)}
              </span>
              <LevelPill
                className="absolute -translate-y-1/2"
                style={{ right: pillRight, top: yT }}
                dot="up"
                label={`Target ${level(levels.upper)}`}
                value={pctSigned((levels.upper - mark) / mark)}
                valueTone="up"
              />
              <LevelPill
                className="absolute -translate-y-1/2"
                style={{ right: pillRight, top: yN }}
                dot="up"
                label={`SOL ${fmtPrice(mark)}`}
                value="live"
              />
              <LevelPill
                className="absolute -translate-y-1/2"
                style={{ right: pillRight, top: yF }}
                dot="down"
                label={`Floor ${level(levels.lower)}`}
                value={pctSigned((levels.lower - mark) / mark)}
                valueTone="down"
              />
            </>
          )}
          {narrow ? null : (
            <Glossary
              className={s.fadeIn}
              term={term}
              onTerm={setTerm}
              defs={defs}
              caret={{ side: tip.side, x: 176 }}
              style={
                tip.side === "top"
                  ? { right: 52, top: tip.y0 }
                  : { right: 52, bottom: H - tip.y1 }
              }
            />
          )}
        </>
      ) : (
        <ChartStatus failed={candlesFailed} />
      )}
      <FigureCaption
        className="absolute bottom-9 left-7 right-7"
        text="Green is your target. Clay is your floor. The line is SOL, live."
        meta={`Fig. 1 — SOL, Phoenix mark price, 1H, last ${history === "48h" ? "48 hours" : "7 days"}`}
      />
    </div>
  );
}

// ------------------------------------------------------------------------------------- 02b

export function PriceDecidesPanel({
  candles,
  closes,
  replay,
  quote,
  status,
  candlesFailed = false,
}: {
  candles: readonly Candle[];
  closes: readonly number[];
  replay: Replay | null;
  quote: Quote | undefined;
  status: QuoteStatus;
  candlesFailed?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { w: W, h: H } = useBox(ref);
  const [term, setTerm] = useState<GlossaryTerm>("settles");
  // Phones: the figure is short and narrow — keep the chart clear of the caption, drop the glossary.
  const narrow = W > 0 && W < 600;
  const top = narrow ? 56 : H * CHART_TOP;
  const ch = narrow ? Math.max(120, H - top - 128) : H * CHART_H;
  const nowAt = 0.86;
  const n = closes.length;
  const ready = W > 0 && H > 0 && replay !== null && n > 1;
  const lv = replay?.levels;
  const r = lv
    ? withHeadroom(
        priceRange(closes, [lv.upper, lv.lower], 0.06),
        lv.upper,
        top,
        ch,
        H * 0.34,
      )
    : { lo: 0, hi: 1 };
  const yOf = (p: number) => top + ((r.hi - p) / (r.hi - r.lo)) * ch;
  const xOf = (i: number) => (i / Math.max(1, n - 1)) * W * nowAt;
  const xE = replay ? xOf(replay.entry) : 0;
  const xS = replay ? xOf(replay.settle) : 0;
  const yT = lv ? yOf(lv.upper) : 0;
  const yF = lv ? yOf(lv.lower) : 0;
  const yE = replay ? yOf(replay.entryPrice) : 0;
  const entryT = replay ? (candles[replay.entry]?.time ?? 0) : 0;
  const settleT = replay ? (candles[replay.settle]?.time ?? 0) : 0;
  const back = quote?.outcomes.getBackIfTarget;
  const pillCx = Math.min(W - 20 - 94, Math.max(94, xS + 21));
  const tipLeft = Math.min(W - 268 - 12, Math.max(12, pillCx - 176));
  // Mockup: hit pill top = target − 83; the glossary sits 9 px above it.
  const tipBottom = H - (yT - 85 - 9);
  // Level pills sit left of the entry bracket (mockup) unless the price line runs through them
  // there; then they move to the right of the bracket, whichever side the line crosses less.
  const pillW = 128;
  const crossings = (x0: number, x1: number, y: number) => {
    let hits = 0;
    for (let i = 0; i < n; i++) {
      const x = xOf(i);
      const v = closes[i];
      if (x < x0 || x > x1 || v === undefined) continue;
      if (Math.abs(yOf(v) - y) < 20) hits++;
    }
    return hits;
  };
  // Left (as drawn) unless the line runs through the pill there clearly more than on the right.
  const sideOf = (y: number): "left" | "right" =>
    crossings(xE - 16 - pillW, xE - 16, y) <=
    crossings(xE + 16, xE + 16 + pillW, y) + 2
      ? "left"
      : "right";
  const tSide = ready ? sideOf(yT) : "left";
  const fSide = ready ? sideOf(yF) : "left";
  // Keep the pills inside the figure (phones at 360 px have ~140 px right of the entry).
  const pillPos = (side: "left" | "right", y: number) =>
    side === "left"
      ? { right: Math.min(W - xE + 16, W - 20 - pillW), top: y }
      : { left: Math.max(8, Math.min(xE + 16, W - 20 - pillW)), top: y };
  const uniforms: Record<string, number> = ready
    ? { u_target: 1 - yT / H, u_floor: 1 - yF / H, u_start: xE / W }
    : { u_target: -1, u_floor: -1 };

  return (
    <div ref={ref} className="absolute inset-0">
      <Grain fill="intro2.levelField" layer uniforms={uniforms} />
      {ready && replay && lv ? (
        <>
          {/* The bet is settled the instant SOL touches the target: the path stops on the touch point
              (same x spacing as the full series), so the story reads "touched — settled". */}
          <PriceLine
            className="absolute left-0"
            style={{ top }}
            values={[...closes.slice(0, replay.settle), lv.upper]}
            lo={r.lo}
            hi={r.hi}
            nowAt={(replay.settle / Math.max(1, n - 1)) * nowAt}
            width={W}
            height={ch}
            lineWidth={1.5}
            dot={false}
            // Mockup: the now rule runs from under the "Target hit" pill to just past the floor.
            ruleSpan={[Math.max(0, yT - 85 + 34 - top), Math.min(ch, yF + 20 - top)]}
          />
          {/* Entry bracket + point + label. */}
          <span
            aria-hidden="true"
            className="absolute w-px border-l border-dashed border-ink-3"
            style={{ left: xE, top: yT, height: yF - yT }}
          />
          <span
            aria-hidden="true"
            className="absolute size-2.5 rounded-full border-2 border-ink bg-card"
            style={{ left: xE - 5, top: yE - 5 }}
          />
          <span
            aria-hidden="true"
            className="absolute whitespace-nowrap font-mono text-[11px] uppercase leading-[14px] tracking-[0.4px] text-ink-2"
            style={{
              left: Math.max(8, Math.min(xE + 13, W - 8 - 170)),
              top: yF + (fSide === "right" ? 24 : 12),
            }}
          >
            Placed {utcDay(entryT)} · {fmtPrice(replay.entryPrice)}
          </span>
          {/* The touch. */}
          <span
            aria-hidden="true"
            className="absolute size-7 rounded-full bg-up-soft"
            style={{ left: xS - 14, top: yT - 14 }}
          />
          <span
            aria-hidden="true"
            className="absolute size-3 rounded-full border-2 border-card bg-up"
            style={{ left: xS - 6, top: yT - 6 }}
          />
          <LevelPill
            className="absolute -translate-x-1/2"
            style={{ left: pillCx, top: yT - 85 }}
            dot="up"
            label="Target hit · settled"
            value={
              back !== undefined ? (
                usdSigned(back - EXAMPLE_STAKE)
              ) : (
                <PendingValue status={status} width={44} />
              )
            }
            valueTone="up"
          />
          <LevelPill
            className="absolute -translate-y-1/2"
            style={pillPos(tSide, yT)}
            label={`Target ${level(lv.upper)}`}
            value={pctSigned(replay.up)}
          />
          <LevelPill
            className="absolute -translate-y-1/2"
            style={pillPos(fSide, yF)}
            label={`Floor ${level(lv.lower)}`}
            value={pctSigned(-replay.down)}
          />
          {narrow ? null : (
            <Glossary
              className={s.fadeIn}
              term={term}
              onTerm={setTerm}
              defs={glossaryDefs(replay.entryPrice, lv, quote)}
              dotted
              caret={{ side: "bottom", x: pillCx - tipLeft }}
              style={{ left: tipLeft, bottom: tipBottom }}
            />
          )}
        </>
      ) : n > 1 && !replay ? null : (
        <ChartStatus failed={candlesFailed} />
      )}
      <FigureCaption
        className="absolute bottom-9 left-7 right-7"
        text={
          replay && lv ? (
            <>
              {level(lv.upper)} before {level(lv.lower)}, placed at{" "}
              {fmtPrice(replay.entryPrice)}. SOL touched {level(lv.upper)} first
              — settled.
            </>
          ) : (
            "Two prices. The first one SOL touches settles the bet."
          )
        }
        meta={
          replay
            ? `Fig. 2 — SOL, Phoenix mark price, 1H · Replayed · Settled ${utcDay(settleT)} ${utcTime(settleT)}`
            : "Fig. 2 — SOL, Phoenix mark price, 1H"
        }
      />
    </div>
  );
}

// ------------------------------------------------------------------------------------- 02c

export function StakePanel({
  mark,
  levels,
  quote,
}: {
  mark: number | undefined;
  levels: Levels | null;
  quote: Quote | undefined;
  /** Kept for the caller's shape; the caption has its own no-quote wording. */
  status: QuoteStatus;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { w: W, h: H } = useBox(ref);
  const [term, setTerm] = useState<GlossaryTerm>("floor");
  const wide = W >= 640;
  // Mockup geometry at 868 px tall. On shorter panels (1280 × 720 laptops) the floor moves up just
  // enough that the glossary under it clears the caption.
  const TIP_H = 160;
  // Caption block: 36 px bottom inset + up to two lines of caption text and the meta line.
  const CAPTION = 36 + 104;
  const yT = H * (211 / 868);
  const yF = wide
    ? Math.max(yT + 160, Math.min(H * (561 / 868), H - CAPTION - 14 - TIP_H - 22))
    : H * (561 / 868);
  const yN = yT + (yF - yT) * ((448 - 211) / (561 - 211));
  const right = quote?.outcomes.getBackIfTarget;
  const wrong = quote?.outcomes.getBackIfStop;
  const lost = wrong !== undefined ? EXAMPLE_STAKE - wrong : undefined;

  return (
    <div ref={ref} className="absolute inset-0">
      {/* Dark: the WebGL port renders the centre glow ~20% brighter than design.pen's OjYM0; a
          dimmer shadow tone brings the smudge back to the mockup's muted grey. */}
      <Grain
        fill="intro3.twoTidesField"
        layer
        darkUniforms={TIDES_DARK}
      />
      {W > 0 ? (
        <>
          <svg
            aria-hidden="true"
            className="absolute inset-0"
            width={W}
            height={H}
          >
            <line
              x1={0}
              x2={W}
              y1={yT}
              y2={yT}
              stroke="var(--c-up)"
              strokeWidth={1.5}
              strokeDasharray="6 5"
            />
            <line
              x1={0}
              x2={W}
              y1={yF}
              y2={yF}
              stroke="var(--c-down)"
              strokeWidth={1.5}
              strokeDasharray="6 5"
            />
          </svg>
          <LevelPill
            className="absolute left-7 -translate-y-1/2"
            style={{ top: yT }}
            dot="up"
            label={`Your target ${levels ? level(levels.upper) : DASH}`}
            value={
              right !== undefined
                ? `max win ${usd(right - EXAMPLE_STAKE)}`
                : undefined
            }
            valueTone="up"
            valueFont="sans"
          />
          <span
            className="absolute left-7 -translate-y-1/2"
            style={{ top: yN }}
          >
            <LiveChip>
              SOL{mark !== undefined ? ` ${fmtPrice(mark)}` : ""} · live price
            </LiveChip>
          </span>
          <LevelPill
            className="absolute left-7 -translate-y-1/2"
            style={{ top: yF }}
            dot="down"
            label={`Your floor ${levels ? level(levels.lower) : DASH}`}
            value={`max loss ${usd(EXAMPLE_STAKE)}`}
            valueTone="down"
            valueFont="sans"
          />
          {wide ? (
            <Glossary
              className={s.fadeIn}
              term={term}
              onTerm={setTerm}
              defs={glossaryDefs(mark, levels, quote)}
              dotted
              caret={{ side: "top", x: 60 }}
              style={{ left: 28, top: yF + 22 }}
            />
          ) : null}
        </>
      ) : null}
      <FigureCaption
        className="absolute bottom-9 left-7 right-7"
        text={<StakeCaption lost={lost} />}
        meta={`Fig. 3 — Max loss = stake = ${usd(EXAMPLE_STAKE)} · Fixed at entry`}
      />
      <span className="sr-only">
        {lost !== undefined
          ? `If the floor is touched first you usually get ${usd(wrong ?? 0)} back, a loss of ${usd(lost)}. If the price jumps past the floor you can lose up to your ${usdShort(EXAMPLE_STAKE)} stake, never more.`
          : ""}
      </span>
    </div>
  );
}

function StakeCaption({ lost }: { lost: number | undefined }) {
  return <>{stakeCaptionText(lost, EXAMPLE_STAKE)}</>;
}
