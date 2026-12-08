"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, pctSigned, price, usd } from "@/lib/format";
import { chance as geoChance, type Levels } from "@/lib/levels";
import { avgBack } from "@/lib/outcomes";
import { Grain } from "../ui/Grain";
import { OutcomeLine } from "../ui/Outcome";
import { WhyChanceTrigger } from "../why";
import s from "./landing.module.css";
import { LevelChart, pinnedScale, yFrac } from "./LevelChart";
import type { Feed } from "./feed";
import { RevealSection, Rv } from "./motion";

/** Fig. 1 chart: 340 × 488 at the diagram's left (script lo 52 / hi 76: $70 → 122, $58 → 366). */
const FIG_PIN = { top: 122 / 488, bottom: 366 / 488 };

interface Props {
  readonly sol: MarketSummary | undefined;
  readonly closes: readonly number[];
  readonly levels: Levels | undefined;
  readonly quote: Quote | undefined;
  readonly feed?: Feed;
}

/** "about 1 in 3" for 31.9 %, "about 2 in 3" for 64 %. */
function inWords(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return "";
  if (p <= 0.5) return `about 1 in ${Math.max(2, Math.round(1 / p))}`;
  const n = Math.round(1 / (1 - p));
  return `about ${n - 1} in ${n}`;
}

/**
 * 01 Home — Fair Odds (p3vAA / dark k6SZP): the night band. Left: "The odds are just geometry.",
 * the live explanation, the b ÷ (a + b) formula and Fig. 2 (44 random paths). Right: Fig. 1, the
 * real SOL line on the level field with the a and b brackets measured from the live mark.
 */
export function FairOdds({ sol, closes, levels, quote, feed = "live" }: Props) {
  const mark = sol?.mark;
  // One mark for every figure here: the chance is the engine's b / (a + b) at the live mark the
  // brackets and labels use (the quote, on its own 5 s snapshot, only supplies payouts).
  const p = mark && levels ? geoChance(mark, levels, "up") : (quote?.chance ?? Number.NaN);
  const U = levels ? level(levels.upper) : "—";
  const L = levels ? level(levels.lower) : "—";
  const m = mark ? price(mark, sol?.tick) : "—";
  // Sentences carry live numbers only when they all exist; otherwise they read without them
  // (never "at —, $10 returns —").
  const live = !!quote && !!mark && !!levels && Number.isFinite(p);

  return (
    <RevealSection id="fair-odds" aria-labelledby="odds-title" className={`band-night scroll-mt-16 ${s.darkRules}`}>
      <div className="page flex flex-col gap-14 py-[72px] md:py-[128px] lg:flex-row lg:items-center lg:gap-24">
        <div className="flex min-w-0 flex-1 flex-col gap-8">
          <Rv i={0} as="p" className="text-[14px] leading-[17px] text-on-night-2">
            Why the odds are fair
          </Rv>
          <Rv i={1} as="h2" id="odds-title" className="t-display-3 text-on-night">
            <span className="block">The odds are</span>
            <span className="block italic text-on-night-2">just geometry.</span>
          </Rv>
          <Rv i={2} as="p" className="max-w-[540px] text-[17px] leading-[27px] text-on-night-2">
            If price moves at random, the chance of touching your target first depends only on how far away each price is. Nobody sets the line. A wrong call
            closes at your floor, so part of the stake comes back — and the payout if right is sized so the two sides balance at that chance.
            {live && quote ? (
              <>
                {" "}
                Here $10 gets back {usd(quote.outcomes.getBackIfTarget)} if right and {usd(quote.outcomes.getBackIfStop)} if wrong. Weighted by the{" "}
                {pct(quote.chance)} chance, that is {usd(avgBack(quote))} back on average: your $10 minus {usd(quote.outcomes.cost)} in trading fees
                (Phoenix&rsquo;s and Before&rsquo;s) and funding, itemised on the ticket. No other cut.
              </>
            ) : null}
          </Rv>
          <Rv i={3} className="flex w-full max-w-[412px] flex-wrap items-center gap-[22px] border-t border-night-line pt-[22px]">
            <span className="text-[15px] leading-[18px] text-on-night-2">Chance of target first =</span>
            <span className="flex flex-col items-center gap-1.5 font-serif text-[18px] italic leading-[18px]">
              <span className="text-down-night">b&nbsp; (distance to floor)</span>
              <span aria-hidden="true" className="h-px w-[220px] bg-on-night-2" />
              <span className="text-on-night">a + b&nbsp; (to target + to floor)</span>
            </span>
          </Rv>
          <Rv i={4} as="figure" className="flex flex-col gap-3 pt-4">
            <Grain fill="home.pathsVisual" className="h-[176px] w-full rounded-[10px]" {...(Number.isFinite(p) ? { uniforms: { u_chance: p } } : {})}>
              <span className="absolute left-4 top-3.5 font-mono text-[11px] leading-[14px] text-up-text">{levels ? `Target ${U}` : "Target"}</span>
              <span className="absolute left-4 top-[143px] font-mono text-[11px] leading-[14px] text-down-text">{levels ? `Floor ${L}` : "Floor"}</span>
              <span
                className="absolute font-mono text-[11px] leading-[14px] text-ink-2"
                style={{
                  left: "calc(16% - 22px)",
                  top: Number.isFinite(p) ? (1 - (0.22 + p * 0.58)) * 176 - 26 : 78,
                }}
              >
                {m}
              </span>
            </Grain>
            <figcaption className="text-[13px] leading-5 text-on-night-2">
              {mark && levels && Number.isFinite(p) ? (
                <>
                  Fig. 2 — 44 random paths from {m}: {inWords(p)} touch {U} before {L}.
                  <br />
                  An illustration of the {pct(p)} chance, not a forecast.
                </>
              ) : (
                <>
                  Fig. 2 — 44 random paths from the live price: the share that touches the target first is the chance.
                  <br />
                  An illustration, not a forecast.
                </>
              )}
            </figcaption>
          </Rv>
        </div>

        <Rv i={2} as="figure" className="flex w-full flex-col gap-3 lg:w-[560px] lg:shrink-0">
          <OddsDiagram sol={sol} closes={closes} levels={levels} quote={quote} p={p} feed={feed} />
          <figcaption className="text-[13px] leading-5 text-on-night-2">
            Fig. 1 — SOL-PERP on Phoenix{mark ? `, mark ${m}` : ""}. The distances a and b set the chance.
          </figcaption>
        </Rv>
      </div>
    </RevealSection>
  );
}

function OddsDiagram({ sol, closes, levels, quote, p, feed }: Props & { p: number }) {
  const mark = sol?.mark;
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(560);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setW(el.clientWidth || 560);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const k = W / 560;
  const CH = W - 72; // chart height above the 72 px result bar (488 at 560)
  const values = useMemo(() => (closes.length > 1 && mark ? [...closes.slice(0, -1), mark] : closes), [closes, mark]);
  const scale = useMemo(
    () => (levels && values.length > 1 ? pinnedScale(values, levels.upper, levels.lower, FIG_PIN.top, FIG_PIN.bottom) : null),
    [levels, values],
  );
  const yU = levels && scale ? yFrac(levels.upper, scale) * CH : Number.NaN;
  const yL = levels && scale ? yFrac(levels.lower, scale) * CH : Number.NaN;
  const yN = mark && scale ? yFrac(mark, scale) * CH : Number.NaN;
  const uniforms = Number.isFinite(yU) && Number.isFinite(yL) ? { u_target: 1 - yU / W, u_floor: 1 - yL / W } : undefined;

  const a = mark && levels ? levels.upper - mark : Number.NaN;
  const b = mark && levels ? mark - levels.lower : Number.NaN;
  const ok = Number.isFinite(yU) && Number.isFinite(yL) && Number.isFinite(yN) && mark && levels;
  const bx = 396 * k;
  const letter = W < 480 ? "text-[22px] leading-[22px]" : "text-[30px] leading-[30px]";

  return (
    <div ref={box}>
      <Grain fill="home.oddsDiagram" className="w-full rounded-[10px]" style={{ height: W }} {...(uniforms ? { uniforms } : {})}>
        <div className="absolute left-[24px] top-0" style={{ width: 340 * k, height: CH }}>
          <LevelChart className="size-full" values={values} mark={mark} scale={scale} nowAt={1} area={false} />
        </div>
        {ok ? (
          <>
            <Bracket x={bx} y0={yU} y1={yN} tone="var(--c-up)" />
            <Bracket x={bx} y0={yN} y1={yL} tone="var(--c-down)" />
            <span className="absolute flex -translate-y-1/2 flex-col gap-1" style={{ left: bx + 24 * k, top: (yU + yN) / 2 }}>
              <span className={`whitespace-nowrap font-serif italic text-up ${letter}`}>a&nbsp; {pctSigned(a / mark)}</span>
              <span className="whitespace-nowrap font-mono text-[11px] leading-[14px] text-ink-2">
                {usd(a)} to {level(levels.upper)}
              </span>
            </span>
            <span className="absolute flex -translate-y-1/2 flex-col gap-1" style={{ left: bx + 24 * k, top: (yN + yL) / 2 }}>
              <span className={`whitespace-nowrap font-serif italic text-down ${letter}`}>b&nbsp; {pctSigned(-b / mark)}</span>
              <span className="whitespace-nowrap font-mono text-[11px] leading-[14px] text-ink-2">
                {usd(b)} to {level(levels.lower)}
              </span>
            </span>
            <span className="absolute left-7 text-[12px] leading-[15px] text-up-text" style={{ top: yU + 2 }}>
              Target {level(levels.upper)}
            </span>
            <span className="absolute left-7 text-[12px] leading-[15px] text-down-text" style={{ top: yL - 22 }}>
              Floor {level(levels.lower)}
            </span>
          </>
        ) : null}
        {!ok && (feed === "offline" || feed === "loading") ? (
          <span role="status" className="live-chip absolute left-1/2 top-[42%] z-[1] -translate-x-1/2 whitespace-nowrap">
            <span aria-hidden="true" className={`size-1.5 rounded-full ${feed === "offline" ? "bg-down" : "bg-ink-3"}`} />
            {feed === "offline" ? "Phoenix isn’t answering · retrying" : "Loading SOL from Phoenix…"}
          </span>
        ) : null}
        <div className="absolute inset-x-0 bottom-0 flex h-[72px] items-center justify-between gap-4 whitespace-nowrap border-t border-line bg-card px-4 sm:px-6">
          <span className="flex items-center gap-2.5">
            <span className="text-[13px] leading-4 text-ink-3">Chance</span>
            <span className="font-mono text-[13px] leading-4 text-ink">
              {Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(p) ? (
                <>
                  <span className="max-sm:hidden">{`${b.toFixed(2)} ÷ ${(a + b).toFixed(2)} = `}</span>
                  {levels ? (
                    <WhyChanceTrigger symbol="SOL" direction="up" upper={levels.upper} lower={levels.lower} stake={10} chance={p} mark={mark} tick={sol?.tick} quote={quote} ctaHref={`/m/SOL?u=${levels.upper}&l=${levels.lower}&s=10`} ctaLabel={`Bet $10 on ${level(levels.upper)} first`}>
                      {(open) => (
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={open}
                          title={`Why ${pct(p)}? Watch 1,000 paths`}
                          className="rounded-xs underline decoration-line-2 decoration-dotted underline-offset-4 transition-colors hover:decoration-ink"
                        >
                          {pct(p)}
                        </button>
                      )}
                    </WhyChanceTrigger>
                  ) : (
                    pct(p)
                  )}
                </>
              ) : (
                "—"
              )}
            </span>
          </span>
          {/* What Before pays on the same prices, after fees: both engine amounts, profit / loss first. */}
          <span className="flex flex-col items-end gap-1">
            <span className="text-[13px] leading-4 text-ink-3 max-sm:hidden">$10 on {levels ? level(levels.upper) : "the target"} first</span>
            {/* Narrow figure: the line wraps and the get-back amounts stay in the paragraph beside it. */}
            <OutcomeLine stake={10} outcomes={quote?.outcomes} back={W >= 480} wrap={W < 480} className="num items-end text-right" />
          </span>
        </div>
      </Grain>
    </div>
  );
}

/** The mockup's bracket: a 5 px tick at each end of a vertical rule (stroke 1.3). */
function Bracket({ x, y0, y1, tone }: { x: number; y0: number; y1: number; tone: string }) {
  const h = Math.max(0, y1 - y0);
  return (
    <svg className="absolute overflow-visible" style={{ left: x, top: y0 }} width="10" height={h} aria-hidden="true">
      <path d={`M0 0 h5 v${h.toFixed(1)} h-5`} fill="none" stroke={tone} strokeWidth="1.3" />
    </svg>
  );
}
