"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { BetView, Candle } from "@/lib/api/types";
import { level, pct, pctSigned, price } from "@/lib/format";
import { Grain } from "../ui/Grain";
import { dayTimeUtc, floorOf, liveChanceOf, targetOf } from "./bet-math";

export type ChartRange = "1D" | "2D" | "7D";
export const RANGE_HOURS: Record<ChartRange, number> = { "1D": 24, "2D": 48, "7D": 168 };

/** History occupies the left 67 % of the field; "from here" paths the rest (09 Now Divider at 501/748). */
const NOW_X = 0.67;
const FIELD_H = 360;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/**
 * Price → field fraction (0 bottom, 1 top), as the field shader draws its levels: target and floor at
 * 0.9 / 0.3 of the height (09 Level Field) unless the price history needs more room.
 */
export function levelScale(bet: Pick<BetView, "direction" | "upper" | "lower">, prices: readonly number[]) {
  const t = targetOf(bet);
  const f = floorOf(bet);
  const hiL = Math.max(t, f);
  const loL = Math.min(t, f);
  const span = (hiL - loL) / 0.6;
  // 0.3 of the height → lower level, 0.9 → upper level.
  let lo = loL - 0.3 * span;
  let hi = lo + span;
  if (prices.length) {
    const pmin = Math.min(...prices);
    const pmax = Math.max(...prices);
    const pad = (hi - lo) * 0.04;
    if (pmin < lo + pad) lo = pmin - pad;
    if (pmax > hi - pad) hi = pmax + pad;
  }
  const at = (p: number) => (p - lo) / (hi - lo);
  return { lo, hi, at, uTarget: at(t), uFloor: at(f) };
}

/**
 * 09 Chart Card body: the level-field grain (exact mockup fill, levels mapped to this bet), the
 * crisp Phoenix mark line (SVG), entry rule + callout, low callout, the live "now" dot and tag,
 * and the "from here" paths field on the right with the price-distance chance.
 */
export function BetChart({ bet, candles, range, tick }: { bet: BetView; candles: readonly Candle[]; range: ChartRange; tick: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hours = RANGE_HOURS[range];
  const series = useMemo(() => {
    const c = candles.slice(-hours);
    const pts = c.map((k) => ({ t: k.time, p: k.close, lo: k.low, hi: k.high }));
    // The last 1h candle is the live hour: end the line on the live mark.
    const last = pts[pts.length - 1];
    if (bet.mark != null && last) pts[pts.length - 1] = { ...last, p: bet.mark, lo: Math.min(last.lo, bet.mark), hi: Math.max(last.hi, bet.mark) };
    return pts;
  }, [candles, hours, bet.mark]);

  const prices = series.map((s) => s.p);
  const sc = levelScale(bet, prices);
  const chance = liveChanceOf(bet) ?? bet.chanceAtEntry;
  const target = targetOf(bet);
  const floor = floorOf(bet);
  const mark = bet.mark ?? prices[prices.length - 1] ?? null;
  // Phones: a shorter field so the chart doesn't fill the screen.
  const H = w > 0 && w < 560 ? 260 : FIELD_H;
  // 09: the field ends 112 px before the card's inner edge (748 of 860), leaving the y-axis gutter; phones keep 64.
  const fieldW = Math.max(0, w - (w >= 560 ? 112 : 64));
  const nowX = fieldW * NOW_X;
  const t0 = series[0]?.t ?? 0;
  const t1 = series[series.length - 1]?.t ?? 1;
  const xOf = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * nowX : 0);
  const yOf = (p: number) => H * (1 - sc.at(p));
  const ok = fieldW > 0 && series.length >= 2;

  // 09: the line alone on the grain (no area fill under it).
  const line = ok ? "M" + series.map((s) => `${xOf(s.t).toFixed(1)} ${yOf(s.p).toFixed(1)}`).join(" L") : "";
  const opened = Date.parse(bet.openedAt) / 1000;
  const entryVisible = ok && bet.entryPrice != null && opened >= t0 && opened <= t1;
  const ex = entryVisible ? xOf(opened) : 0;
  const ey = entryVisible && bet.entryPrice != null ? yOf(bet.entryPrice) : 0;
  // 09: the entry callout sits straight on the grain, beside the dot, on the side the line leaves free.
  const entryLabelStyle: React.CSSProperties = (() => {
    if (!entryVisible) return {};
    const left = ex > 190;
    const x0 = left ? ex - 190 : ex;
    const x1 = left ? ex : ex + 190;
    const near = series.filter((p) => xOf(p.t) >= x0 && xOf(p.t) <= x1).map((p) => yOf(p.p));
    const above = near.filter((y) => y < ey - 6).length;
    const below = near.filter((y) => y > ey + 6).length;
    // Line mostly above the dot here: put the label under it.
    const under = above > below;
    const top = under ? ey + 14 : ey - 44;
    return left ? { right: fieldW - ex + 14, top } : { left: ex + 14, top };
  })();
  // The lowest point of the drawn line (hourly closes), so the "Low" callout sits right under it (09).
  const low = ok ? series.reduce((m, s) => (s.p < m.p ? s : m), series[0]!) : null;
  const yT = H * (1 - sc.uTarget);
  const yF = H * (1 - sc.uFloor);
  const yM = mark !== null ? yOf(mark) : null;

  // Y axis: target, floor and round prices between, ≥ 18 px apart from each other.
  const ticks = (() => {
    const out: { p: number; kind: "t" | "f" | "n" }[] = [
      { p: target, kind: "t" },
      { p: floor, kind: "f" },
    ];
    const span = sc.hi - sc.lo;
    const raw = span / 5;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
    for (let p = Math.ceil(sc.lo / step) * step; p <= sc.hi; p += step) {
      const y = H * (1 - sc.at(p));
      if (y < 8 || y > H - 8) continue;
      if (out.some((o) => Math.abs(H * (1 - sc.at(o.p)) - y) < 18)) continue;
      out.push({ p, kind: "n" });
    }
    return out;
  })();

  // X axis: UTC midnights ("DEC 6") and noons ("12:00").
  const xTicks = (() => {
    if (!ok) return [];
    const out: { x: number; label: string }[] = [];
    // Labels at least 64 px apart: noons drop out on phones, days thin out on 7D.
    const pxPerHour = t1 > t0 ? nowX / ((t1 - t0) / 3600) : 0;
    const stepH = [12, 24, 48, 72].find((h) => h * pxPerHour >= 64) ?? 96;
    const first = Math.ceil(t0 / (stepH * 3600)) * stepH * 3600;
    for (let t = first; t <= t1; t += stepH * 3600) {
      const d = new Date(t * 1000);
      const x = xOf(t);
      if (x < 24 || x > nowX - 40) continue;
      out.push({ x, label: d.getUTCHours() === 0 ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` : "12:00" });
    }
    return out;
  })();

  const fieldUniforms = { u_target: sc.uTarget, u_floor: sc.uFloor };
  const dT = mark !== null ? Math.abs(target - mark) : null;
  const dF = mark !== null ? Math.abs(mark - floor) : null;

  return (
    <div ref={ref} className="relative w-full" style={{ height: H + 32 }}>
      {w > 0 ? (
        <>
          <Grain fill="betDetail.levelField" uniforms={fieldUniforms} className="absolute left-0 top-0" style={{ width: fieldW, height: H }}>
            <Grain fill="betDetail.fromHerePaths" uniforms={{ ...fieldUniforms, u_chance: chance }} radius={0} className="absolute top-0" style={{ left: nowX, width: fieldW - nowX, height: H }} />
            <span aria-hidden="true" className="absolute top-0 h-full w-px bg-ink-a2" style={{ left: nowX }} />
            {ok ? (
              <svg width={fieldW} height={H} viewBox={`0 0 ${fieldW} ${H}`} className="absolute inset-0 overflow-visible" aria-hidden="true">
                {entryVisible ? <line x1={ex} x2={ex} y1={Math.min(yT, yF)} y2={Math.max(yT, yF)} stroke="var(--c-ink-a3)" strokeWidth={1} strokeDasharray="3 3" /> : null}
                <path d={line} fill="none" stroke="var(--c-ink)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
                {entryVisible ? <circle cx={ex} cy={ey} r={5} fill="var(--c-card)" stroke="var(--c-ink)" strokeWidth={1.5} /> : null}
                {yM !== null ? (
                  <>
                    <circle cx={nowX} cy={yM} r={9} fill="var(--c-ink-a2)" className="motion-safe:animate-pulse" />
                    <circle cx={nowX} cy={yM} r={4} fill="var(--c-ink)" />
                    {/* Distance to each level at the right edge: sage up to the target, clay down to the floor. */}
                    <line x1={fieldW - 22} x2={fieldW - 22} y1={yT} y2={yM} stroke="var(--c-up)" strokeWidth={1.5} />
                    <line x1={fieldW - 22} x2={fieldW - 22} y1={yM} y2={yF} stroke="var(--c-down)" strokeWidth={1.5} />
                  </>
                ) : null}
              </svg>
            ) : null}
            <span className="absolute right-2 font-mono text-[11px] leading-[14px] tracking-[0.6px] text-up-text" style={{ top: yT - 19 }}>
              TARGET&nbsp; {level(target)}
              {mark !== null ? ` · ${pctSigned((target - mark) / mark)}` : ""}
            </span>
            <span className="absolute right-2 font-mono text-[11px] leading-[14px] tracking-[0.6px] text-down-text" style={{ top: yF + 6 }}>
              FLOOR&nbsp; {level(floor)}
              {mark !== null ? ` · ${pctSigned((floor - mark) / mark)}` : ""}
            </span>
            {entryVisible && bet.entryPrice != null && fieldW >= 400 ? (
              <span
                className={`pointer-events-none absolute flex flex-col gap-0.5 whitespace-nowrap font-mono text-[11px] leading-[14px] ${ex > 190 ? "items-end text-right" : "items-start"}`}
                style={entryLabelStyle}
              >
                <span className="text-ink">Entry · {price(bet.entryPrice, tick)}</span>
                <span className="whitespace-nowrap text-ink-2">
                  {dayTimeUtc(bet.openedAt)} · chance {pct(bet.chanceAtEntry)}
                </span>
              </span>
            ) : null}
            {low && ok && xOf(low.t) < nowX - 180
              ? (() => {
                  // 09: the caption sits centred under the line's low point, clear of the level lines; if the floor (or
                  // target) line runs through that spot, it drops under the line, or goes above the point when there's no room.
                  const text = `Low ${price(low.p, tick)} · ${dayTimeUtc(new Date(low.t * 1000).toISOString())}`;
                  const wLabel = text.length * 6.7;
                  const yLow = yOf(low.p);
                  const hits = (top: number) => [yF, yT].some((y) => y > top - 5 && y < top + 19);
                  let top = yLow + 10;
                  if (hits(top)) top = Math.max(yF, yLow) + 8;
                  if (top > H - 18 || hits(top)) top = yLow - 24;
                  const left = Math.min(Math.max(4, xOf(low.t) - wLabel / 2), nowX - wLabel - 8);
                  return (
                    <span className="absolute whitespace-nowrap font-mono text-[11px] leading-[14px] text-ink-2" style={{ left, top }}>
                      {text}
                    </span>
                  );
                })()
              : null}
            {mark !== null && dT !== null && dF !== null && fieldW - nowX > 240 ? (
              <span className="absolute bottom-[11px] flex flex-col gap-px rounded-[4px] bg-glass px-[7px] py-[3px] font-mono text-[11px] leading-[14px]" style={{ left: nowX + 10 }}>
                <span className="whitespace-nowrap text-ink">
                  From {price(mark, tick)} · {pct(chance)} touch {level(target)} first
                </span>
                <span className="text-ink-3">
                  {price(Math.abs(mark - floor), tick).slice(1)} ÷ ({price(dT, tick).slice(1)} + {price(dF, tick).slice(1)})
                </span>
              </span>
            ) : null}
          </Grain>
          {yM !== null && mark !== null ? (
            <span className="absolute rounded-[6px] bg-ink px-[7px] py-1 font-mono text-[11px] leading-[14px] text-on-ink" style={{ left: fieldW - 35, top: yM - 11 }}>
              {price(mark, tick)}
            </span>
          ) : null}
          {ticks.map((t) => {
            const y = H * (1 - sc.at(t.p));
            return (
              <span
                key={`${t.kind}${t.p}`}
                className={`absolute font-mono text-[11px] leading-[14px] ${t.kind === "t" ? "text-up-text" : t.kind === "f" ? "text-down-text" : "text-ink-3"}`}
                style={{ left: fieldW + 14, top: y - 7, display: yM !== null && t.kind === "n" && Math.abs(y - yM) < 14 ? "none" : undefined }}
              >
                {level(t.p)}
              </span>
            );
          })}
          {xTicks.map((t) => (
            <span key={t.x} className="absolute -translate-x-1/2 font-mono text-[11px] leading-[14px] text-ink-3" style={{ left: t.x, top: H + 16 }}>
              {t.label}
            </span>
          ))}
          <span className="absolute font-mono text-[11px] leading-[14px] tracking-[0.4px] text-ink-3" style={{ left: nowX + 8, top: H + 16 }}>
            {/* Geist Mono's arrow is a full-width long one: the mockup's short arrow is Inter's. */}
            FROM HERE <span className="font-sans tracking-normal">→</span>
          </span>
        </>
      ) : null}
    </div>
  );
}
