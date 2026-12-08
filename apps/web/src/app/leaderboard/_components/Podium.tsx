"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { CallQ } from "@/components/proof/CallQ";
import { Grain } from "@/components/ui/Grain";
import { level, pct, price, usdSigned } from "@/lib/format";
import { useCandles, useMarkets } from "@/lib/hooks/use-markets";
import type { GrainFillName } from "@/lib/grain-fills";
import type { Caller } from "../board";
import { winStatsLine } from "@/lib/win-rate";

/**
 * Podium order and look per place (design.pen 10 › Podium uo3Ma: No. 2 · No. 1 · No. 3, bottoms
 * aligned, gap 20). No. 1 sets its handle at 38 and its P&L in Newsreader 34; the others 32 and
 * Inter 24/500 (daily-use pass).
 */
const PLACES: Record<1 | 2 | 3, { fill: GrainFillName; h: number; handle: number; fade: string; uniforms?: Record<string, number> }> = {
  1: { fill: "leaderboard.levelField", h: 440, handle: 38, fade: "transparent 50%, color-mix(in srgb, var(--c-card) 90%, transparent) 63%, var(--c-card) 100%" },
  2: { fill: "leaderboard.contourField", h: 380, handle: 32, fade: "transparent 42%, color-mix(in srgb, var(--c-card) 88%, transparent) 66%, var(--c-card) 100%" },
  // The tides' per-pixel hash grain at 0.18 beats against the canvas resampling into a faint
  // cross-hatch on 1–1.5× screens; 0.08 (the dark fill's value) reads as the mockup's smooth fine grain.
  3: { fill: "leaderboard.twoTidesField", h: 340, handle: 32, fade: "transparent 42%, color-mix(in srgb, var(--c-card) 88%, transparent) 66%, var(--c-card) 100%", uniforms: { u_grain: 0.08 } },
};

export function Podium({ callers, allTimeHref }: { callers: readonly Caller[]; allTimeHref?: string }) {
  const by = (r: number) => callers.find((c) => c.rank === r) ?? null;
  if (callers.length === 0) return <OpenSeats allTimeHref={allTimeHref} />;
  return (
    <section aria-label="Top three players" className="flex flex-col gap-5 lg:flex-row lg:items-end">
      <PodiumCard place={2} caller={by(2)} className="order-2 lg:order-1" />
      <PodiumCard place={1} caller={by(1)} className="order-1 lg:order-2" />
      <PodiumCard place={3} caller={by(3)} className="order-3" />
    </section>
  );
}

/**
 * Nobody settled a bet in this window (real players exist in others): one compact row instead of
 * three tall empty cards, so phones reach the table and the feed at once.
 */
function OpenSeats({ allTimeHref }: { allTimeHref?: string | undefined }) {
  return (
    <section
      aria-label="Top three players"
      className="relative isolate flex flex-col gap-4 overflow-hidden rounded-card border border-line bg-card px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7"
    >
      <Grain fill="leaderboard.contourField" layer radius={0} />
      <div aria-hidden="true" className="absolute inset-0 -z-[1]" style={{ background: "linear-gradient(90deg, var(--c-card) 30%, color-mix(in srgb, var(--c-card) 70%, transparent))" }} />
      <div className="flex min-w-0 items-center gap-4">
        <span aria-hidden="true" className="flex shrink-0 -space-x-2">
          {[1, 2, 3].map((n) => (
            <span key={n} className="flex size-9 items-center justify-center rounded-full border border-dashed border-line-2 bg-card font-display text-[14px] text-ink-3">
              {n}
            </span>
          ))}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-display text-[18px] leading-[1.15] tracking-[-0.3px] text-ink md:text-[22px]">Podium seats are open</p>
          <p className="t-body-sm text-ink-2">No bet settled in this window yet. The first three to settle in profit take No. 1–3.</p>
        </div>
      </div>
      {allTimeHref ? (
        <Link href={allTimeHref} className="btn btn-secondary btn-sm shrink-0 self-start sm:self-auto">
          See all time
        </Link>
      ) : null}
    </section>
  );
}

function PodiumCard({ place, caller, className = "" }: { place: 1 | 2 | 3; caller: Caller | null; className?: string }) {
  const p = PLACES[place];
  // The No. 1 chart band ends above the name block (mockup: y 48–280 of 440). On narrow podium cards
  // (1024–1300 px windows) the name / P&L and stats rows wrap and grow, so measure the block and
  // shrink the chart to fit instead of letting the floor line and the path run through the name.
  const content = useRef<HTMLDivElement>(null);
  const [reserve, setReserve] = useState(0);
  useLayoutEffect(() => {
    const el = content.current;
    if (place !== 1 || !el) return;
    const measure = () => setReserve(Math.ceil(el.offsetHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [place]);
  const chart = place === 1 ? <PodiumChart height={p.h} chartH={reserve ? Math.max(110, Math.min(CH_H, p.h - CH_TOP - reserve - 16)) : CH_H} /> : null;
  const pnlTone = caller ? (caller.pnl < 0 ? "text-down" : "text-up") : "text-ink-3";
  return (
    <article
      className={`relative isolate flex min-w-0 shrink-0 flex-col justify-end gap-2.5 overflow-hidden rounded-card border border-line bg-card p-5 sm:p-7 lg:flex-1 ${className}`}
      style={{ height: p.h }}
    >
      {chart ?? <Grain fill={p.fill} layer radius={0} {...(p.uniforms ? { uniforms: p.uniforms } : {})} />}
      <div aria-hidden="true" className="absolute inset-0 -z-[1]" style={{ background: `linear-gradient(180deg, ${p.fade})` }} />
      <div ref={content} className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 max-w-full flex-col gap-1.5">
          <p className="font-display text-[18px] leading-[19px] text-ink-2">No. {place}</p>
          <p
            className={`truncate font-display leading-none tracking-[-1px] ${caller ? "text-ink" : "text-ink-3"}`}
            style={{ fontSize: `clamp(26px, 7.4vw, ${p.handle}px)`, paddingBlock: 3, marginBlock: -3 }}
          >
            {caller ? (caller.handle ?? caller.wallet) : "Open seat"}
          </p>
          {caller?.handle ? (
            <p className="t-mono-sm text-ink-3">{caller.wallet}</p>
          ) : (
            <p className="text-[12px] leading-[15px] font-sans text-ink-3">{caller ? winStatsLine(caller) : "Waiting for a settled bet"}</p>
          )}
        </div>
        <div className="ml-auto flex shrink-0 flex-col items-end gap-1">
          <p className="text-[12px] leading-[15px] font-sans text-ink-3">P&amp;L</p>
          {!caller ? (
            <p className="font-display text-[22px] leading-none text-ink-3" aria-label="No P&L yet">
              —
            </p>
          ) : place === 1 ? (
            <p className={`num leading-none tracking-[-0.8px] ${pnlTone}`} style={{ fontSize: "clamp(28px, 7.6vw, 34px)" }}>
              {usdSigned(caller.pnl)}
            </p>
          ) : (
            <p className={`num text-[24px] font-medium leading-none tracking-[-0.24px] ${pnlTone}`}>{caller ? usdSigned(caller.pnl) : "—"}</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2.5 border-t border-line pt-3.5">
        <Stat label="Win rate" value={caller?.winRate != null ? pct(caller.winRate, 0) : "—"} />
        <Stat label="Bets" value={caller ? String(caller.bets) : "—"} />
        <div className="ml-auto flex min-w-0 flex-col items-end gap-[3px]">
          {caller?.best ? (
            <>
              <p className="text-[12px] leading-[15px] font-sans truncate text-ink-3">
                Best bet · {caller.best.symbol} · <span className="num">{usdSigned(caller.best.result)}</span>
              </p>
              <CallQ target={caller.best.target} stop={caller.best.stop} size={17} className="text-ink" />
            </>
          ) : (
            <>
              <p className="text-[12px] leading-[15px] font-sans text-ink-3">Best bet</p>
              <p className="font-display text-[17px] leading-none text-ink-3">—</p>
            </>
          )}
        </div>
      </div>
      </div>
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-[3px]">
      <p className="text-[12px] leading-[15px] font-sans whitespace-nowrap text-ink-3">{label}</p>
      <p className="num text-[14px] leading-[17px] text-ink">{value}</p>
    </div>
  );
}

const NO_POSTER = { "--grain-pl": "none", "--grain-pd": "none" } as CSSProperties;

/** Chart band of the No. 1 card: y 48–280 of the 440 px field (design.pen script wMKTV). */
const CH_TOP = 48;
const CH_H = 232;
const NOW_AT = 0.72;

/**
 * The live SOL chart over the level field (design.pen "Live SOL Chart (Phoenix)" + field shader):
 * real hourly Phoenix closes as a crisp ink line, the field's sage target / clay floor drawn by the
 * shader at the same heights as the tags, a dot at now. Levels are the default question shape
 * (≈ +13 % / −6 %, snapped to the market step), like "$70 before $58" at $61.83.
 */
function PodiumChart({ height, chartH = CH_H }: { height: number; chartH?: number }) {
  const markets = useMarkets();
  const sol = markets.data?.markets.find((m) => m.symbol === "SOL") ?? markets.data?.markets[0] ?? null;
  const candles = useCandles(sol?.symbol ?? null, "1h");
  const hourly = candles.data?.candles.map((c) => c.close) ?? [];
  const closes = sol ? [...(hourly.length > 24 ? hourly : sol.closes), sol.mark] : [];
  if (!sol || closes.length < 2) {
    // First paint, before the Phoenix mark arrives: the field with a "fetching" chip in the live chip's place, so the card never looks broken.
    return (
      <>
        <Grain fill="leaderboard.levelField" layer radius={0} />
        <span role="status" className="absolute left-5 top-[18px] -z-[1] flex items-center gap-[7px] rounded-sm border border-line bg-glass px-[9px] py-[5px] font-mono text-[11px] leading-[14px] text-ink-2 backdrop-blur-md">
          <span className="size-1.5 rounded-full bg-ink-3 motion-safe:animate-pulse" aria-hidden="true" />
          Fetching the live SOL price…
        </span>
      </>
    );
  }
  const step = Math.max(sol.niceStep || 0, 10 ** (Math.floor(Math.log10(sol.mark)) - 1));
  const target = Math.round((sol.mark * 1.13) / step) * step;
  const floor = Math.round((sol.mark * 0.94) / step) * step;
  const mn = Math.min(...closes, floor);
  const mx = Math.max(...closes, target);
  const pad = (mx - mn) * 0.14 || 1;
  const lo = mn - pad;
  const hi = mx + pad;
  const yOf = (v: number) => ((hi - v) / (hi - lo)) * chartH;
  // Shader levels are fractions of the field height from the bottom.
  const u = (v: number) => 1 - (CH_TOP + yOf(v)) / height;
  const pts = closes.map((c, i) => [(i / (closes.length - 1)) * NOW_AT * 1000, yOf(c)] as const);
  const d = `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L")}`;
  const last = pts[pts.length - 1]!;
  const tag = (v: number): CSSProperties => ({ top: CH_TOP + yOf(v) - 10 });
  return (
    <>
      {/* No poster still here: it bakes the default level bands, which sit ~20 px off the live crisp
          $target/$floor lines and would flash as doubled lines until the first WebGL frame. */}
      <Grain fill="leaderboard.levelField" layer radius={0} uniforms={{ u_target: u(target), u_floor: u(floor) }} style={NO_POSTER} />
      {/* The mockup's "now" guide (VHh9f): a barely-there dotted hairline from the card top through the live dot, fading out with the chart. */}
      <span
        aria-hidden="true"
        className="absolute top-0 -z-[1] w-px opacity-60"
        style={{
          left: `${NOW_AT * 100}%`,
          height: CH_TOP + chartH,
          backgroundImage: "repeating-linear-gradient(180deg, var(--c-ink-a2) 0 2px, transparent 2px 6px)",
          maskImage: "linear-gradient(180deg, #000 70%, transparent)",
        }}
      />
      <div aria-hidden="true" className="absolute inset-x-0 -z-[1]" style={{ top: CH_TOP, height: chartH }}>
        <svg viewBox={`0 0 1000 ${chartH}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <path d={d} fill="none" stroke="var(--c-ink)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="absolute size-7 -translate-1/2 rounded-full bg-ink-a1" style={{ left: `${NOW_AT * 100}%`, top: last[1] }} />
        <span className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-canvas bg-ink" style={{ left: `${NOW_AT * 100}%`, top: last[1] }} />
      </div>
      <span className="absolute left-5 top-[18px] -z-[1] flex items-center gap-[7px] rounded-sm border border-line bg-glass px-[9px] py-[5px] font-mono text-[11px] leading-[14px] text-ink backdrop-blur-md">
        <span className="size-1.5 rounded-full bg-up" aria-hidden="true" />
        <span className="num">
          {sol.symbol} {price(sol.mark, sol.tick)} · live price
        </span>
      </span>
      <LevelTag tone="up" style={tag(target)}>
        {level(target).length < 7 ? price(target, sol.tick) : level(target)}
      </LevelTag>
      <LevelTag tone="down" style={tag(floor)}>
        {level(floor).length < 7 ? price(floor, sol.tick) : level(floor)}
      </LevelTag>
    </>
  );
}

function LevelTag({ tone, style, children }: { tone: "up" | "down"; style: CSSProperties; children: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute right-[13px] -z-[1] rounded-xs px-1.5 py-[3px] font-mono text-[11px] font-medium leading-[14px] tracking-[0.4px] text-on-ink ${tone === "up" ? "bg-up" : "bg-down"}`}
      style={style}
    >
      {children}
    </span>
  );
}
