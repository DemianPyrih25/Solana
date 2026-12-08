"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, price, shortAddress } from "@/lib/format";
import { outcomeCopy } from "@/lib/outcomes";
import { chance as geoChance, type Levels } from "@/lib/levels";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { Art } from "../ui/Art";
import { Grain } from "../ui/Grain";
import { Check, Wallet } from "./icons";
import s from "./landing.module.css";
import { LevelChart, pinnedScale, yFrac, type ChartStatus } from "./LevelChart";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { easeSpec, RevealSection, Rv, useInView } from "./motion";
import { SectionHeader } from "./SectionHeader";

/** Step 1 visual chart (script inputs lo 52 / hi 74 over 168 px: $70 → 30.5, $58 → 122.2). */
const STEP_PIN = { top: 30.55 / 168, bottom: 122.18 / 168 };

interface Props {
  readonly sol: MarketSummary | undefined;
  readonly closes: readonly number[];
  readonly levels: Levels | undefined;
  readonly quote: Quote | undefined;
  readonly chart?: ChartStatus;
}

/**
 * 01 Home — How It Works (rHHFt / dark nnbdR): paper band, 112 × 56 padding, 72 px gaps. Header,
 * four steps (168 px grain visuals with live tags, italic numerals, serif titles) separated by
 * hairlines, then the two Journey panels with the generated artworks and glass chips.
 */
export function HowItWorks({ sol, closes, levels, quote, chart }: Props) {
  const mark = sol?.mark;
  // One mark for every figure here: the chance is the engine's b / (a + b) at the live mark the
  // brackets and labels use (the quote, on its own 5 s snapshot, only supplies payouts).
  const p = mark && levels ? geoChance(mark, levels, "up") : (quote?.chance ?? Number.NaN);
  const wallet = useWallet();
  const address = wallet.status === "connected" ? wallet.account?.address : undefined;
  // One outcome copy (profit / loss + "get back") for every figure in this section.
  const oc = quote ? outcomeCopy(quote.stake, quote.outcomes) : null;
  const U = levels ? level(levels.upper) : "—";
  const L = levels ? level(levels.lower) : "—";

  return (
    <RevealSection id="how-it-works" aria-labelledby="how-title" className="band-paper scroll-mt-16">
      <div className="page flex flex-col gap-14 py-[72px] md:gap-[72px] md:py-[112px]">
        <SectionHeader
          id="how-title"
          eyebrow="How it works"
          title={
            <>
              Two prices. <br className="sm:hidden" />
              One question.
              <br />
              The market answers.
            </>
          }
          intro="You never see leverage, margin or order types. Just a question, a chance and a payout — with a real Phoenix position doing the work underneath."
        />

        <ol className="grid grid-cols-1 gap-12 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0">
          <Step n={0} numeral="i." title="Pick two prices" body="A target above today’s price and a floor below it. Drag them on the chart or tap a preset.">
            <LevelsVisual sol={sol} closes={closes} levels={levels} chart={chart} />
          </Step>
          <Step
            n={1}
            numeral="ii."
            title="Read your real odds"
            body="The chance comes from the distance between your two prices. Fees are shown separately, before you sign."
          >
            <Grain fill="home.stepVisualPaths" className={VISUAL} {...(Number.isFinite(p) ? { uniforms: { u_chance: p } } : {})}>
              <Tag className="left-3 top-3 text-up-text">{Number.isFinite(p) ? `${pct(p)} target first` : "target first"}</Tag>
              <Tag className="bottom-3 left-3 text-down-text">{Number.isFinite(p) ? `${pct(1 - p)} floor first` : "floor first"}</Tag>
            </Grain>
          </Step>
          <Step n={2} numeral="iii." title="Bet in one tap" body="One signature opens the position with both exits attached. You can only lose your stake.">
            <Grain fill="home.stepVisualDepth" className={VISUAL}>
              <Tag className="left-3 top-3 text-up-text">bids</Tag>
              <Tag className="right-3 top-3 text-down-text">asks</Tag>
            </Grain>
          </Step>
          <Step
            n={3}
            numeral="iv."
            title="Let the price decide"
            body="Whichever price is touched first settles the bet. Or cash out early at the live value."
            last
          >
            <TouchVisual>
              <Tag className="left-3 top-3 text-up-text">{levels ? `${U} touched first` : "target touched first"}</Tag>
              {oc ? (
                // The one outcome format (user fix #11): profit / loss, then "get back" under it.
                <span className="absolute bottom-3 left-3 right-3 flex flex-col gap-0.5 font-mono text-[11px] leading-[14px] tracking-[0.2px] text-ink-2">
                  <span>
                    If right <span className="text-up-text">{oc.right}</span> · If wrong <span className="text-down-text">{oc.wrong}</span>
                  </span>
                  {/* Narrow columns wrap at the "·", never inside an amount. */}
                  <span>
                    <span className="inline-block">get back {oc.backRight} if right ·</span>{" "}
                    <span className="inline-block">{oc.backWrong} if wrong</span>
                  </span>
                </span>
              ) : null}
            </TouchVisual>
          </Step>
        </ol>

        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 md:gap-5">
          <Panel
            i={0}
            art="connect"
            tag="Before you bet"
            title="Connect a Solana wallet"
            body="Phantom, Solflare or Backpack. Your bet is a Phoenix position held by your wallet — Before never takes custody of funds."
            chip={
              <>
                <Wallet size={14} className="text-ink-2" />
                {/* Real state only: your address once connected, else the supported wallets (no made-up address or balance). */}
                <span className="text-[13px] font-medium leading-4 text-ink">{address ? "Wallet connected" : "Any Solana wallet"}</span>
                <Divider />
                {address ? (
                  <span className="font-mono text-[12px] leading-[15px] text-ink-2">{shortAddress(address, 3, 4)}</span>
                ) : (
                  <span className="text-[12px] leading-[15px] text-ink-2">Phantom · Solflare · Backpack</span>
                )}
              </>
            }
          />
          <Panel
            i={1}
            art="placed"
            tag="After you bet"
            title="Placed, with both exits attached"
            body={
              <>
                Isolated long, ${quote?.stake ?? 10} margin.{" "}
                {levels ? `Take-profit at ${U} and stop-loss at ${L}` : "Take-profit at your target and stop-loss at your floor"} sit on Phoenix the moment you
                sign.
              </>
            }
            chip={
              <>
                <Check size={14} className="text-up" />
                <span className="text-[13px] font-medium leading-4 text-ink">{levels ? `SOL ${U} before ${L}` : "SOL target before floor"}</span>
                {Number.isFinite(p) ? (
                  <>
                    <Divider />
                    <span className="num text-[12px] leading-[15px] text-ink-2">{pct(p)}</span>
                  </>
                ) : null}
                {oc ? (
                  <>
                    <Divider className="max-sm:hidden" />
                    <span className="num flex flex-col text-ink-2 max-sm:hidden">
                      <span className="text-[12px] leading-[15px]">
                        If right <span className="text-up-text">{oc.right}</span> · If wrong <span className="text-down-text">{oc.wrong}</span>
                      </span>
                      <span className="text-[11px] leading-[14px] text-ink-3">{oc.back}</span>
                    </span>
                  </>
                ) : (
                  <>
                    <Divider className="max-sm:hidden" />
                    <span className="text-[12px] leading-[15px] text-ink-2 max-sm:hidden">both exits attached</span>
                  </>
                )}
              </>
            }
          />
        </div>
      </div>
    </RevealSection>
  );
}

/** The mockup's resting frame of the touch shader (u_offset 6.9: the path has just touched, rings spreading). */
const TOUCH_REST = 6.9;
const TOUCH_FROM = 2.2;
const TOUCH_MS = 2600;

/**
 * Step iv: the finished path touching the target with sage rings around the touch, as the mockup
 * shows it. Scrolled into view, the path draws once (shader time 2.2 → 6.9 over 2.6 s) and holds
 * that frame (u_freeze), instead of looping with a blank gap. Reduced motion: the frame at once.
 */
function TouchVisual({ children }: { children: ReactNode }) {
  const reduced = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>();
  const [t, setT] = useState(TOUCH_FROM);
  useEffect(() => {
    if (!inView) return;
    let raf = 0;
    if (reduced) {
      raf = requestAnimationFrame(() => setT(TOUCH_REST));
      return () => cancelAnimationFrame(raf);
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / TOUCH_MS);
      setT(TOUCH_FROM + (TOUCH_REST - TOUCH_FROM) * easeSpec(k));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [inView, reduced]);
  const uniforms = useMemo(() => ({ u_freeze: t }), [t]);
  return (
    <div ref={ref}>
      <Grain fill="home.stepVisualTouch" className={VISUAL} uniforms={uniforms}>
        {children}
      </Grain>
    </div>
  );
}

const VISUAL = "h-[168px] w-full rounded-[6px] outline outline-1 -outline-offset-1 outline-line";

function Tag({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <span className={`absolute whitespace-nowrap font-mono text-[11px] leading-[14px] tracking-[0.2px] ${className}`} style={style}>
      {children}
    </span>
  );
}

function Divider({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`h-3.5 w-px shrink-0 bg-line-2 ${className}`} />;
}

function Step({
  n,
  numeral,
  title,
  body,
  children,
  last = false,
}: {
  n: number;
  numeral: string;
  title: string;
  body: string;
  children: ReactNode;
  last?: boolean;
}) {
  const pad = n === 0 ? "lg:pr-8" : last ? "lg:pl-8" : "lg:px-8";
  return (
    <li className={`flex min-w-0 flex-col gap-7 ${pad} ${n > 0 ? "lg:border-l lg:border-line" : ""}`}>
      <Rv i={n}>{children}</Rv>
      <span
        aria-hidden="true"
        className={`${s.numeral} font-serif text-[56px] font-normal italic leading-[56px] text-ink-2`}
        style={{ "--i": n } as CSSProperties}
      >
        {numeral}
      </span>
      <Rv i={n + 1} className="flex flex-col gap-2.5">
        <h3 className="font-serif text-[28px] leading-[31px] text-ink">{title}</h3>
        <p className="text-[15px] leading-[23px] text-ink-2">{body}</p>
      </Rv>
    </li>
  );
}

/** Step 1: the real SOL line over the level field, with the two levels and now tagged. */
function LevelsVisual({
  sol,
  closes,
  levels,
  chart,
}: {
  sol: MarketSummary | undefined;
  closes: readonly number[];
  levels: Levels | undefined;
  chart: ChartStatus | undefined;
}) {
  const mark = sol?.mark;
  // No history (failed fetch): the live mark alone still places the now-dot between the levels.
  const values = useMemo(
    () => (closes.length > 1 && mark ? [...closes.slice(0, -1), mark] : chart === "failed" && mark ? [mark] : closes),
    [closes, mark, chart],
  );
  const scale = useMemo(
    () => (levels && values.length > 0 ? pinnedScale(values, levels.upper, levels.lower, STEP_PIN.top, STEP_PIN.bottom) : null),
    [levels, values],
  );
  const H = 168;
  const yU = levels && scale ? yFrac(levels.upper, scale) * H : Number.NaN;
  const yL = levels && scale ? yFrac(levels.lower, scale) * H : Number.NaN;
  const uniforms = Number.isFinite(yU) && Number.isFinite(yL) ? { u_target: 1 - yU / H, u_floor: 1 - yL / H } : undefined;
  const [now, setNow] = useState<{ x: number; y: number } | null>(null);
  const onNow = useCallback((x: number, y: number) => setNow({ x, y }), []);
  return (
    <Grain fill="home.stepVisualLevels" className={VISUAL} {...(uniforms ? { uniforms } : {})}>
      <LevelChart className="absolute inset-0" values={values} mark={mark} scale={scale} nowAt={0.78} area={false} lineWidth={1.25} onNow={onNow} />
      {levels && Number.isFinite(yU) ? (
        <>
          <Tag className="right-3.5 text-up-text" style={{ top: yU - 16.5 }}>
            {level(levels.upper)} target
          </Tag>
          <Tag className="left-3 text-down-text" style={{ top: yL + 6 }}>
            {level(levels.lower)} floor
          </Tag>
        </>
      ) : (
        // No prices yet: the field's own lines (fill defaults) stay labelled, plus what is going on.
        <>
          <Tag className="right-3.5 text-up-text" style={{ top: 14 }}>
            target
          </Tag>
          <Tag className="left-3 text-down-text" style={{ top: 128 }}>
            floor
          </Tag>
          <Tag className="left-1/2 top-[66px] -translate-x-1/2 text-ink-2">
            {chart === "failed" ? "Phoenix isn’t answering · retrying" : "Loading SOL…"}
          </Tag>
        </>
      )}
      {now && mark ? (
        <Tag className="text-ink-2" style={{ left: now.x + 10, top: now.y - 15 }}>
          {price(mark, sol?.tick)}
        </Tag>
      ) : null}
    </Grain>
  );
}

function Panel({ i, art, tag, title, body, chip }: { i: number; art: "connect" | "placed"; tag: string; title: string; body: ReactNode; chip: ReactNode }) {
  return (
    <Rv i={i} className="flex flex-col gap-5">
      <div className="relative flex h-[280px] flex-col justify-end overflow-hidden rounded-[14px] border border-line p-5 md:h-[356px]">
        <Art name={art} className="absolute inset-0 size-full" />
        <div className="relative inline-flex max-w-full items-center gap-3 self-start overflow-hidden whitespace-nowrap rounded-[10px] border border-line bg-glass px-[14px] py-[10px] backdrop-blur-[6px]">
          {chip}
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:gap-10">
        <p className="w-[140px] shrink-0 pt-1 text-[11px] font-semibold uppercase leading-[14px] tracking-[0.08em] text-ink-3">{tag}</p>
        <div className="flex flex-col gap-2">
          <h3 className="font-serif text-[24px] leading-[30px] tracking-[-0.4px] text-ink">{title}</h3>
          <p className="text-[14px] leading-[22px] text-ink-2">{body}</p>
        </div>
      </div>
    </Rv>
  );
}
