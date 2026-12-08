"use client";

import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  TickMarkType,
  createChart,
  type AutoscaleInfo,
  type IChartApi,
  type ISeriesApi,
  type LineWidth,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { Candle, Timeframe } from "@/lib/api/types";
import type { GrainFillName } from "@/lib/grain-fills";
import { displayDecimals, level, pctSigned, price as fmtPrice } from "@/lib/format";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { useResolvedTheme } from "@/lib/hooks/use-theme";
import { constrainLevel, type Direction, type Levels } from "@/lib/levels";
import { themes } from "@/lib/theme";
import { approach, BAR_SECONDS, dayLabel, localShiftSeconds, makePriceFormatter, rgba, timeLabel } from "../charts/chart-utils";
import { Grain } from "../ui/Grain";
import { GripVertical } from "../ui/icons";
import { MoveVertical } from "../bet/icons";

export interface PriceChartProps {
  readonly symbol: string;
  readonly timeframe: Timeframe;
  /** How many of the latest bars to show (the window: 1H, 4H, 1D, 1W, 1M). */
  readonly visibleBars: number;
  /** "7-day", "24-hour": used in the crosshair note ("7-day low"). */
  readonly windowLabel: string;
  readonly candles: readonly Candle[];
  /** Live mark; the last bar eases to it between candle refreshes. */
  readonly mark: number;
  readonly tick: number;
  /** Drag/keyboard step in USD (§4.3.1). */
  readonly step: number;
  readonly levels: Levels;
  readonly direction: Direction;
  readonly onLevelsChange: (levels: Levels) => void;
  /** Mono notes inside the bands ("$70 first → +$21.33 · get back $31.33"). Desktop only. */
  readonly notes?: { readonly target: ReactNode; readonly stop: ReactNode } | undefined;
  /** Phone layout (M4 "Chart Block"): no axes, compact handles, captions on the left. */
  readonly compact?: boolean;
  readonly className?: string;
}

type Which = "upper" | "lower";
type Off = "none" | "top" | "bottom";
interface Row {
  time: UTCTimestamp;
  value: number;
}

/** Plot inset inside the grain field (05 "Price Chart — Level Field": script at 24, 60; 848 × 520 in 952 × 640). */
const PAD_DESKTOP = { left: 24, top: 60, bottom: 24, scale: 80 } as const;
const PAD_COMPACT = { left: 0, top: 0, bottom: 0, scale: 0 } as const;
const EDGE = 14;
/** The part of the plot left empty after "now" (the mockup's nowAt 0.68). */
const FUTURE = 0.32;
/** M4: "now" sits at ~74 % of the phone chart (mBet.levelField u_now). */
const FUTURE_COMPACT = 0.26;

/**
 * Mark-price chart on the mockup's grain "Level Field" (design.pen 05 Y5tcG / M4 OSuLH): the field
 * shader paints the paper, the sage/clay glow of both levels and the tints; on top, lightweight-
 * charts draws a crisp ink line (TradingView, no fill on desktop), and HTML draws the crisp level
 * lines, the bands between now and each level, the now dot, tag and guide, the notes, the live chip
 * and the draggable handles. The field's u_target / u_floor follow the lines every frame.
 *
 * Dragging maps the pointer through `series.coordinateToPrice`, snaps to the market step and keeps
 * each level 0.5–50 % from the mark. Each handle is a keyboard slider: ↑/↓ one step, Shift ×10,
 * Alt one tick.
 */
export function PriceChart(props: PriceChartProps) {
  const { symbol, timeframe, visibleBars, windowLabel, candles, mark, tick, step, levels, direction, onLevelsChange, notes, compact = false, className = "" } = props;
  const theme = useResolvedTheme();
  const reduce = usePrefersReducedMotion();
  const palette = themes[theme];
  const decimals = displayDecimals(tick);
  const pad = compact ? PAD_COMPACT : PAD_DESKTOP;
  const fill: GrainFillName = compact ? "mBet.levelField" : "market.priceChartLevelField";

  const fieldRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Line" | "Area"> | null>(null);
  const barsRef = useRef<Row[]>([]);
  const dragRef = useRef<{ which: Which; frozen: { min: number; max: number } } | null>(null);
  const fitKeyRef = useRef("");
  const [dragging, setDragging] = useState<Which | null>(null);
  const [field, setField] = useState<{ t: number; f: number }>({ t: -1, f: -1 });

  // Overlay elements, positioned by the frame loop (no React renders per frame).
  const upperRef = useRef<HTMLDivElement>(null);
  const lowerRef = useRef<HTMLDivElement>(null);
  const lineURef = useRef<HTMLDivElement>(null);
  const lineLRef = useRef<HTMLDivElement>(null);
  const bandURef = useRef<HTMLDivElement>(null);
  const bandLRef = useRef<HTMLDivElement>(null);
  const noteURef = useRef<HTMLParagraphElement>(null);
  const noteLRef = useRef<HTMLParagraphElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const ruleRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const nowAxisRef = useRef<HTMLDivElement>(null);
  const dateChipRef = useRef<HTMLDivElement>(null);
  /** Right-gutter price labels + their grid lines (05: "$75 · $65 · $60 · $55"), placed by the frame loop. */
  const axisRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const shownBarsRef = useRef(visibleBars);

  const levelsRef = useRef(levels);
  const shownLevelsRef = useRef(levels);
  const markRef = useRef(mark);
  const shownMarkRef = useRef(mark);
  const live = useRef({ palette, tick, timeframe, reduce, direction, decimals, pad, windowLabel });
  useEffect(() => {
    levelsRef.current = levels;
    markRef.current = mark;
    live.current = { palette, tick, timeframe, reduce, direction, decimals, pad, windowLabel };
  });

  /** Which line is the target (sage) and which the other price (clay). */
  const roles = useMemo(
    () =>
      direction === "up"
        ? { upper: { name: "Target", tone: "up" as const }, lower: { name: "Floor", tone: "down" as const } }
        : { upper: { name: "Ceiling", tone: "down" as const }, lower: { name: "Target", tone: "up" as const } },
    [direction],
  );

  /** Writes the live price into the last bar, or opens a new bar when the period rolls over. */
  const applyLive = useCallback((p: number) => {
    const series = seriesRef.current;
    const bars = barsRef.current;
    const last = bars[bars.length - 1];
    if (!series || !last || !(p > 0)) return;
    const tf = BAR_SECONDS[live.current.timeframe];
    const shift = localShiftSeconds();
    const nowSec = Math.floor(Date.now() / 1000);
    const bucket = (Math.floor(nowSec / tf) * tf + shift) as UTCTimestamp;
    let bar: Row;
    if (bucket > last.time && bucket - last.time <= tf * 3) {
      bar = { time: bucket, value: p };
      bars.push(bar);
    } else if (nowSec + shift - last.time < tf * 3) {
      bar = { ...last, value: p };
      bars[bars.length - 1] = bar;
    } else {
      return; // Old data (e.g. fixtures): don't graft today's price onto it.
    }
    series.update(bar);
  }, []);

  /** Crosshair read-out (05 "Crosshair Tooltip"): time, serif price + change vs now, a note. */
  const showTooltip = useCallback((p: MouseEventParams<Time>) => {
    const tip = tipRef.current;
    const series = seriesRef.current;
    const fieldEl = fieldRef.current;
    if (!tip || !series || !fieldEl) return;
    const d = p.point && p.time !== undefined ? p.seriesData.get(series) : undefined;
    const v = d && "value" in d && typeof d.value === "number" ? d.value : undefined;
    const chip = dateChipRef.current;
    if (v === undefined || !p.point || dragRef.current) {
      tip.style.opacity = "0";
      if (chip) chip.style.opacity = "0";
      return;
    }
    const L = live.current;
    const fmt = makePriceFormatter(L.decimals);
    const t = p.time as number;
    const when = L.timeframe === "1d" ? dayLabel(t) : `${dayLabel(t)} · ${timeLabel(t)} ${zoneLabel()}`;
    const vs = v / markRef.current - 1;
    const lv = levelsRef.current;
    const bars = barsRef.current;
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of bars) {
      lo = Math.min(lo, b.value);
      hi = Math.max(hi, b.value);
    }
    const tgtLevel = L.direction === "up" ? lv.upper : lv.lower;
    const stopLevel = L.direction === "up" ? lv.lower : lv.upper;
    const stopWord = L.direction === "up" ? "floor" : "ceiling";
    const extreme = v <= lo ? `${L.windowLabel} low · ` : v >= hi ? `${L.windowLabel} high · ` : "";
    const nearStop = Math.abs(v - stopLevel) < Math.abs(v - tgtLevel);
    const ref = nearStop ? stopLevel : tgtLevel;
    const word = nearStop ? `your ${stopWord}` : "your target";
    const rel = v < ref ? "under" : "over";
    const note = `${extreme}$${fmt(Math.abs(v - ref))} ${rel} ${word}`;
    tip.innerHTML =
      `<p class="font-mono text-[11px] leading-[14px] text-ink-3">${when}</p>` +
      `<p class="flex items-center justify-between gap-3"><span class="num text-[16px] font-semibold leading-[19px] text-ink">$${fmt(v)}</span>` +
      `<span class="font-mono text-[11px] leading-[14px] ${vs >= 0 ? "text-up-text" : "text-down-text"}">${pctSigned(vs)} vs now</span></p>` +
      `<p class="text-[12px] leading-[15px] text-ink-2">${note}</p>`;
    const W = fieldEl.clientWidth;
    const H = fieldEl.clientHeight;
    const x0 = L.pad.left + p.point.x;
    const y0 = L.pad.top + p.point.y;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let x = x0 - 20 - tw;
    if (x < 8) x = x0 + 20;
    let y = y0 - 20 - th;
    if (y < 8) y = Math.min(H - th - 8, y0 + 20);
    tip.style.transform = `translate(${Math.round(Math.min(W - tw - 8, x))}px, ${Math.round(y)}px)`;
    tip.style.opacity = "1";
    // 05 "Crosshair Time Chip": just above the x-axis row, not on it (it would cover the date labels).
    const chart = chartRef.current;
    if (chip && chart) {
      chip.textContent = L.timeframe === "1d" ? dayLabel(t) : `${dayLabel(t)} ${timeLabel(t)}`;
      const cw = chip.offsetWidth;
      const paneH = chart.paneSize().height;
      chip.style.transform = `translate(${Math.round(Math.max(L.pad.left, x0 - cw / 2))}px, ${Math.round(L.pad.top + paneH - 30)}px)`;
      chip.style.opacity = "1";
    }
  }, []);

  // Create the chart once per layout.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const L = live.current;
    const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim();
    const fmt = makePriceFormatter(L.decimals);
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: L.palette["ink-2"],
        attributionLogo: false,
        fontFamily: `${mono ? `${mono}, ` : ""}ui-monospace, monospace`,
        fontSize: 11,
      },
      localization: {
        locale: "en-US",
        priceFormatter: (p: number) => `$${fmt(p)}`,
        // The gutter labels and their grid lines are HTML (frame loop): a few round prices, kept clear of the pills.
        tickmarksPriceFormatter: (ps: number[]) => ps.map(() => ""),
        timeFormatter: (t: Time) => `${dayLabel(t as number)} ${timeLabel(t as number)}`,
      },
      rightPriceScale: {
        visible: !compact,
        borderVisible: false,
        scaleMargins: { top: 0.08, bottom: 0.08 },
        entireTextOnly: true,
        minimumWidth: PAD_DESKTOP.scale,
        ticksVisible: false,
      },
      leftPriceScale: { visible: false },
      timeScale: {
        visible: !compact,
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        ticksVisible: false,
        allowBoldLabels: false,
        rightOffsetPixels: compact ? 90 : 200,
        fixLeftEdge: true,
        tickMarkFormatter: (t: Time, type: TickMarkType) => {
          const s = t as number;
          // Leave room for the "Now" label: no date tick in the last ~8% of the window.
          const rows = barsRef.current;
          const last = rows.at(-1)?.time as number | undefined;
          const first = rows.at(-Math.min(rows.length, shownBarsRef.current))?.time as number | undefined;
          if (last !== undefined && first !== undefined && last - s < (last - first) * 0.08) return "";
          if (type === TickMarkType.Year) return String(new Date(s * 1000).getUTCFullYear());
          if (type === TickMarkType.Month || type === TickMarkType.DayOfMonth) return dayLabel(s);
          return timeLabel(s);
        },
      },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      crosshair: { mode: CrosshairMode.Magnet },
      handleScroll: { mouseWheel: false, pressedMouseMove: !compact, horzTouchDrag: false, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: !compact, axisPressedMouseMove: { time: !compact, price: false } },
    });

    const autoscaleInfoProvider = (original: () => AutoscaleInfo | null): AutoscaleInfo | null => {
      const drag = dragRef.current;
      if (drag) return { priceRange: { minValue: drag.frozen.min, maxValue: drag.frozen.max } };
      const r = original();
      if (!r?.priceRange) return r;
      const { minValue: lo, maxValue: hi } = r.priceRange;
      const lv = levelsRef.current;
      // Show both levels while that keeps the price readable; otherwise fit the data and pin them.
      const room = Math.max(hi - lo, markRef.current * 0.004) * 3.5;
      let min = lo;
      let max = hi;
      if (Math.max(hi, lv.upper) - Math.min(lo, lv.lower) <= room) {
        min = Math.min(lo, lv.lower);
        max = Math.max(hi, lv.upper);
      } else if (lv.upper - lo <= room) {
        max = Math.max(hi, lv.upper);
      } else if (hi - lv.lower <= room) {
        min = Math.min(lo, lv.lower);
      }
      const padV = (max - min) * 0.06;
      return { priceRange: { minValue: min - padV, maxValue: max + padV } };
    };

    const common = {
      autoscaleInfoProvider,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerRadius: 4,
      crosshairMarkerBorderWidth: 1.5,
    };
    const series: ISeriesApi<"Line" | "Area"> = compact
      ? chart.addSeries(AreaSeries, { ...common, lineWidth: 1.5 as LineWidth })
      : chart.addSeries(LineSeries, { ...common, lineWidth: 1.75 as LineWidth });
    chartRef.current = chart;
    seriesRef.current = series;

    const onMove = (p: MouseEventParams<Time>) => showTooltip(p);
    if (!compact) chart.subscribeCrosshairMove(onMove);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      fitKeyRef.current = "";
    };
  }, [compact, showTooltip]);

  // Theme colours and number format.
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;
    const p = palette;
    const fmt = makePriceFormatter(decimals);
    chart.applyOptions({
      layout: { textColor: p["ink-2"] },
      localization: { priceFormatter: (v: number) => `$${fmt(v)}` },
      // 05 crosshair: dashed both ways, snapped to the line (Magnet) so the gutter chip shows the tooltip's price.
      crosshair: {
        mode: compact ? CrosshairMode.Hidden : CrosshairMode.Magnet,
        vertLine: { color: p["ink-2"], width: 1, style: LineStyle.Dashed, labelVisible: false },
        horzLine: { color: p["ink-2"], width: 1, style: LineStyle.Dashed, labelBackgroundColor: p.ink },
      },
    });
    const priceFormat = { type: "price" as const, precision: decimals, minMove: tick };
    series.applyOptions({
      color: p.ink,
      lineColor: p.ink,
      topColor: rgba(p.ink, theme === "dark" ? 0.12 : 0.07),
      bottomColor: rgba(p.ink, 0),
      crosshairMarkerBackgroundColor: p.ink,
      crosshairMarkerBorderColor: p.card,
      priceFormat,
    });
  }, [palette, theme, decimals, tick, compact]);

  // Data (and the live price on top of it); fit the chosen window with room for the future.
  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;
    const shift = localShiftSeconds();
    const rows: Row[] = [];
    for (const c of candles) {
      const time = (c.time + shift) as UTCTimestamp;
      if (rows.length && time <= (rows[rows.length - 1] as Row).time) continue;
      rows.push({ time, value: c.close });
    }
    barsRef.current = rows;
    shownBarsRef.current = visibleBars;
    series.setData(rows);
    applyLive(shownMarkRef.current);
    const key = `${symbol}:${timeframe}:${visibleBars}:${compact}`;
    if (fitKeyRef.current !== key && rows.length > 1) {
      fitKeyRef.current = key;
      fitWindow(chart, rows.length, visibleBars, compact ? FUTURE_COMPACT : FUTURE);
    }
  }, [candles, symbol, timeframe, visibleBars, compact, applyLive]);

  // Refit on resize so "now" stays at ~68 % of the plot.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver(() => {
      const chart = chartRef.current;
      const n = barsRef.current.length;
      if (chart && n > 1) fitWindow(chart, n, visibleBars, compact ? FUTURE_COMPACT : FUTURE);
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, [visibleBars, compact]);

  // One frame loop: ease the live price and the levels, glue every overlay to the chart.
  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    let lastBucket = 0;
    const last = { key: "" };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(64, now - prev);
      prev = now;
      const series = seriesRef.current;
      const chart = chartRef.current;
      const fieldEl = fieldRef.current;
      if (!series || !chart || !fieldEl || document.visibilityState !== "visible") return;
      const { reduce: still, tick: tk, timeframe: tf, pad: P, direction: dir } = live.current;

      // 1. Live price.
      const target = markRef.current;
      let m = shownMarkRef.current;
      if (m !== target) {
        m = still ? target : approach(m, target, dt, 240);
        if (Math.abs(m - target) < tk / 4) m = target;
        shownMarkRef.current = m;
        applyLive(m);
      } else {
        const bucket = Math.floor(Date.now() / 1000 / BAR_SECONDS[tf]);
        if (bucket !== lastBucket) {
          lastBucket = bucket;
          applyLive(m);
        }
      }

      // 2. Levels glide to new values (instant while dragging).
      const lt = levelsRef.current;
      const ls = shownLevelsRef.current;
      if (ls.upper !== lt.upper || ls.lower !== lt.lower) {
        const instant = still || dragRef.current !== null;
        const ease = (a: number, b: number) => {
          const v = instant ? b : approach(a, b, dt, 90);
          return Math.abs(v - b) < tk / 4 ? b : v;
        };
        shownLevelsRef.current = { upper: ease(ls.upper, lt.upper), lower: ease(ls.lower, lt.lower) };
      }

      // 3. Geometry.
      const W = fieldEl.clientWidth;
      const H = fieldEl.clientHeight;
      const pane = chart.paneSize();
      const paneW = pane.width;
      const paneH = pane.height;
      if (!paneW || !paneH) return;
      const bars = barsRef.current;
      const lastBar = bars[bars.length - 1];
      const nx = lastBar ? chart.timeScale().timeToCoordinate(lastBar.time) : null;
      const ny = series.priceToCoordinate(m);
      const yOf = (p: number) => series.priceToCoordinate(p);
      const yU = yOf(shownLevelsRef.current.upper);
      const yL = yOf(shownLevelsRef.current.lower);
      if (nx === null || ny === null || yU === null || yL === null) return;
      const key = [W, H, paneW, paneH, nx, ny, yU, yL].map((v) => v.toFixed(1)).join(",");
      if (key === last.key) return;
      last.key = key;

      const E = { upper: upperRef, lower: lowerRef, lineU: lineURef, lineL: lineLRef, bandU: bandURef, bandL: bandLRef, noteU: noteURef, noteL: noteLRef, guide: guideRef, tag: tagRef, dot: dotRef, rule: ruleRef, chip: chipRef, nowAxis: nowAxisRef };
      const nowX = P.left + nx;
      const nowY = P.top + ny;
      const plotR = P.left + paneW;
      const clampY = (y: number): [number, Off] => (y < EDGE ? [EDGE, "top"] : y > paneH - EDGE ? [paneH - EDGE, "bottom"] : [y, "none"]);
      const [cu, offU] = clampY(yU);
      const [cl, offL] = clampY(yL);
      const fyU = P.top + cu;
      const fyL = P.top + cl;

      const place = (node: HTMLElement | null, x: number, y: number) => {
        if (node) node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      };
      const handle = (node: HTMLElement | null, y: number, off: Off) => {
        if (!node) return;
        node.style.transform = `translateY(${y.toFixed(1)}px)`;
        node.style.opacity = "1";
        if (node.dataset["off"] !== off) node.dataset["off"] = off;
      };
      handle(E.upper.current, fyU, offU);
      handle(E.lower.current, fyL, offL);
      for (const [node, y, off] of [
        [E.lineU.current, fyU, offU],
        [E.lineL.current, fyL, offL],
      ] as const) {
        if (!node) continue;
        node.style.transform = `translateY(${y.toFixed(1)}px)`;
        node.style.opacity = off === "none" ? "1" : "0";
      }
      // Bands: from now to the right edge of the plot, between now and each line.
      const band = (node: HTMLElement | null, y1: number, y2: number) => {
        if (!node) return;
        const top = Math.min(y1, y2);
        node.style.left = `${nowX}px`;
        node.style.top = `${top}px`;
        node.style.width = `${Math.max(0, plotR - 4 - nowX)}px`;
        node.style.height = `${Math.abs(y2 - y1)}px`;
      };
      band(E.bandU.current, fyU, nowY);
      band(E.bandL.current, nowY, fyL);
      // Notes sit inside their band: below a line above now, above a line below now.
      const noteU = E.noteU.current;
      const noteL = E.noteL.current;
      place(noteU, nowX + 16, fyU + 18);
      place(noteL, nowX + 16, fyL - 31);
      if (noteU) noteU.style.opacity = nowY - fyU > 52 && offU === "none" ? "1" : "0";
      if (noteL) noteL.style.opacity = fyL - nowY > 52 && offL === "none" ? "1" : "0";
      // Live chip above the now line when there is room under the upper note.
      const chip = E.chip.current;
      if (chip) {
        place(chip, nowX + 16, nowY - 62);
        chip.style.opacity = nowY - 62 > fyU + 40 ? "1" : "0";
      }
      const guide = E.guide.current;
      if (guide) {
        guide.style.left = `${nowX}px`;
        guide.style.top = `${nowY}px`;
        guide.style.width = `${Math.max(0, plotR + 4 - nowX)}px`;
      }
      place(E.tag.current, plotR + 4, nowY - 11);
      place(E.dot.current, nowX, nowY);
      const rule = E.rule.current;
      if (rule) {
        rule.style.left = `${nowX}px`;
        rule.style.top = `${P.top}px`;
        rule.style.height = `${paneH}px`;
      }
      place(E.nowAxis.current, nowX - 10, P.top + paneH + AXIS_TEXT_Y);

      // Gutter price labels at round prices, skipping any a pill or the live tag would cover.
      const axis = axisRef.current;
      const grid = gridRef.current;
      if (axis && grid) {
        const pTop = series.coordinateToPrice(0);
        const pBot = series.coordinateToPrice(paneH);
        const labels = axis.children;
        const lines = grid.children;
        let used = 0;
        if (pTop !== null && pBot !== null && pTop > pBot) {
          const stepP = roundStep((pTop - pBot) / 6);
          const whole = stepP >= 1;
          const fmtL = makePriceFormatter(whole ? 0 : live.current.decimals);
          for (let v = Math.ceil(pBot / stepP) * stepP; v <= pTop && used < labels.length; v += stepP) {
            const y = series.priceToCoordinate(v);
            if (y === null || y < 8 || y > paneH - 8) continue;
            const fy = P.top + y;
            const line = lines[used] as HTMLElement | undefined;
            const label = labels[used] as HTMLElement | undefined;
            if (!line || !label) break;
            line.style.transform = `translateY(${fy.toFixed(1)}px)`;
            line.style.width = `${paneW}px`;
            line.style.opacity = "1";
            const covered = Math.abs(fy - fyU) < 20 || Math.abs(fy - fyL) < 20 || Math.abs(fy - nowY) < 16;
            label.textContent = `$${fmtL(v)}`;
            label.style.transform = `translate(${(plotR + 12).toFixed(1)}px, ${(fy - 7).toFixed(1)}px)`;
            label.style.opacity = covered ? "0" : "1";
            used++;
          }
        }
        for (let i = used; i < labels.length; i++) (labels[i] as HTMLElement).style.opacity = "0";
        for (let i = used; i < lines.length; i++) (lines[i] as HTMLElement).style.opacity = "0";
      }
      setReady(true);

      // 4. The field's own level glow follows the lines (fraction of the field height from the bottom).
      const frac = (y: number, off: Off) => (off === "none" ? 1 - y / H : off === "top" ? 2 : -1);
      const tgt = dir === "up" ? frac(fyU, offU) : frac(fyL, offL);
      const flo = dir === "up" ? frac(fyL, offL) : frac(fyU, offU);
      setField((s) => (Math.abs(s.t - tgt) * H < 0.75 && Math.abs(s.f - flo) * H < 0.75 ? s : { t: tgt, f: flo }));
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [applyLive]);

  const commit = useCallback(
    (which: Which, raw: number, snapStep = step) => {
      const next = constrainLevel(which, raw, markRef.current, snapStep);
      const cur = levelsRef.current;
      if (next === cur[which]) return;
      const updated = { ...cur, [which]: next };
      levelsRef.current = updated; // key repeat can fire before the next render
      onLevelsChange(updated);
    },
    [onLevelsChange, step],
  );

  const onPointerDown = (which: Which) => (e: PointerEvent<HTMLElement>) => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const slider = e.currentTarget.closest("[data-handle]")?.querySelector<HTMLElement>("[role=slider]");
    slider?.focus({ preventScroll: true });
    const top = series.coordinateToPrice(0);
    const bottom = series.coordinateToPrice(chart.paneSize().height);
    if (top === null || bottom === null) return;
    dragRef.current = { which, frozen: { min: Math.min(top, bottom), max: Math.max(top, bottom) } };
    if (tipRef.current) tipRef.current.style.opacity = "0";
    setDragging(which);
  };

  const onPointerMove = (which: Which) => (e: PointerEvent<HTMLElement>) => {
    if (dragRef.current?.which !== which) return;
    const series = seriesRef.current;
    const fieldEl = fieldRef.current;
    const chart = chartRef.current;
    if (!series || !fieldEl || !chart) return;
    const paneH = chart.paneSize().height;
    const y = Math.min(paneH - 2, Math.max(2, e.clientY - fieldEl.getBoundingClientRect().top - pad.top));
    const p = series.coordinateToPrice(y);
    if (p !== null) commit(which, p, e.altKey ? tick : step);
  };

  const endDrag = (e: PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    dragRef.current = null;
    setDragging(null);
  };

  const onKeyDown = (which: Which) => (e: KeyboardEvent<HTMLDivElement>) => {
    const unit = e.altKey ? tick : e.shiftKey ? step * 10 : step;
    const delta = { ArrowUp: unit, ArrowRight: unit, ArrowDown: -unit, ArrowLeft: -unit, PageUp: step * 10, PageDown: -step * 10 }[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    commit(which, levelsRef.current[which] + delta, e.altKey ? tick : step);
  };

  const pctFrom = (p: number) => pctSigned(p / mark - 1);
  const uniforms = useMemo(() => ({ u_target: field.t, u_floor: field.f }), [field]);
  const tone = (t: "up" | "down") => (t === "up" ? "bg-up" : "bg-down");

  return (
    <Grain
      fill={fill}
      uniforms={uniforms}
      className={`touch-pan-y select-none border border-line ${className}`}
      style={{ borderRadius: compact ? 10 : 14 }}
    >
      <div
        ref={fieldRef}
        className="absolute inset-0"
        onPointerLeave={() => {
          if (tipRef.current) tipRef.current.style.opacity = "0";
        }}
      >
        {/* Bands between now and each level (05 "Target Band" / "Floor Band"). */}
        {!compact ? (
          <>
            <div ref={bandURef} aria-hidden="true" className={`pointer-events-none absolute left-0 top-0 ${roles.upper.tone === "up" ? "bg-up-soft" : "bg-down-soft"}`} />
            <div ref={bandLRef} aria-hidden="true" className={`pointer-events-none absolute left-0 top-0 ${roles.lower.tone === "up" ? "bg-up-soft" : "bg-down-soft"}`} />
            <div ref={gridRef} aria-hidden="true" className="pointer-events-none absolute inset-0">
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i} className="absolute top-0 h-px bg-ink-a1 opacity-0" style={{ left: pad.left }} />
              ))}
            </div>
          </>
        ) : null}
        {/* "Now" rule (05 dashed guide; M4 "Now Line" at the live dot). */}
        <div ref={ruleRef} aria-hidden="true" className={`pointer-events-none absolute left-0 top-0 w-px border-l ${compact ? "border-dotted border-ink-3 opacity-35" : "border-dashed border-ink-a2 opacity-70"}`} />

        <div
          ref={hostRef}
          aria-hidden="true"
          className="absolute"
          style={{ left: pad.left, top: pad.top, right: 0, bottom: pad.bottom }}
        />

        {/* Crisp level lines across the whole field. */}
        <div ref={lineURef} aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-px -mt-px opacity-0 ${tone(roles.upper.tone)}`} />
        <div ref={lineLRef} aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-px -mt-px opacity-0 ${tone(roles.lower.tone)}`} />

        {!compact ? (
          <>
            <div ref={guideRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 h-0 border-t border-dashed border-ink-a2" />
            <div ref={tagRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 rounded-sm bg-ink px-2 py-1 font-mono text-[11px] leading-[14px] text-on-ink">
              {fmtPrice(mark, tick)}
            </div>
            {notes ? (
              <>
                <p ref={noteURef} aria-hidden="true" className={`pointer-events-none absolute left-0 top-0 whitespace-nowrap font-mono text-[11px] leading-[14px] opacity-0 ${roles.upper.tone === "up" ? "text-up-text" : "text-down-text"}`}>
                  {direction === "up" ? notes.target : notes.stop}
                </p>
                <p ref={noteLRef} aria-hidden="true" className={`pointer-events-none absolute left-0 top-0 whitespace-nowrap font-mono text-[11px] leading-[14px] opacity-0 ${roles.lower.tone === "up" ? "text-up-text" : "text-down-text"}`}>
                  {direction === "up" ? notes.stop : notes.target}
                </p>
              </>
            ) : null}
            <div ref={chipRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 flex items-center gap-[7px] whitespace-nowrap rounded-sm border border-line bg-glass px-2.5 py-1.5 font-mono text-[11px] leading-[14px] text-ink opacity-0">
              <span className="size-1.5 rounded-full bg-up" />
              {symbol} {fmtPrice(mark, tick)} · live price
            </div>
            <div ref={nowAxisRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 flex gap-[30px] whitespace-nowrap font-mono text-[11px] leading-[14px]">
              <span className="text-ink">Now</span>
              <span className="text-ink-2">Until it touches a line</span>
            </div>
            <div ref={axisRef} aria-hidden="true" className="pointer-events-none absolute inset-0">
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i} className="num absolute left-0 top-0 font-mono text-[11px] leading-[14px] text-ink-2 opacity-0" />
              ))}
            </div>
            <div ref={dateChipRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 z-20 whitespace-nowrap rounded-xs bg-ink px-2 py-1 font-mono text-[11px] leading-[14px] text-on-ink opacity-0" />

            {/* Drag hint + legend (05 "Drag Hint", "Chart Legend"). */}
            <p className="pointer-events-none absolute left-5 top-[18px] flex items-center gap-2 rounded-full bg-canvas py-1.5 pl-2.5 pr-3 text-[13px] leading-4 text-ink-2">
              <MoveVertical size={14} />
              Drag the lines to set your prices
            </p>
            <ul aria-hidden="true" className="pointer-events-none absolute right-[75px] top-6 hidden items-center gap-4 text-[12px] leading-[15px] text-ink-2 xl:flex">
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-up" />
                Target
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-down" />
                {direction === "up" ? "Floor" : "Ceiling"}
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-ink" />
                {symbol} · live price · {timeframe}
              </li>
            </ul>
          </>
        ) : null}

        {/* Now dot (phoenix-chart.js "Now Pulse" + "Now Dot"). */}
        <div ref={dotRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0">
          <span className={`absolute -left-[14px] -top-[14px] size-7 rounded-full bg-ink-a2 ${reduce ? "" : "animate-[live-pulse_2.4s_ease-in-out_infinite]"}`} />
          <span className="absolute -left-[5px] -top-[5px] size-2.5 rounded-full border-2 border-canvas bg-ink" />
          {compact ? <span className="absolute left-3 -top-2 font-mono text-[12px] leading-4 text-ink">{fmtPrice(mark, tick)}</span> : null}
        </div>

        {(["upper", "lower"] as const).map((which) => {
          const role = roles[which];
          const value = levels[which];
          const handlers = {
            onPointerDown: onPointerDown(which),
            onPointerMove: onPointerMove(which),
            onPointerUp: endDrag,
            onPointerCancel: endDrag,
          };
          return (
            <div
              key={which}
              ref={which === "upper" ? upperRef : lowerRef}
              data-handle={which}
              data-off="none"
              className="group pointer-events-none absolute inset-x-0 top-0 z-10 h-0 opacity-0 transition-opacity duration-300"
            >
              {/* Grab the line anywhere across the plot. */}
              <div aria-hidden="true" {...handlers} className="pointer-events-auto absolute inset-x-0 -top-[7px] hidden h-3.5 cursor-ns-resize touch-none group-data-[off=none]:block" />
              {compact ? (
                <span aria-hidden="true" className={`absolute left-1 top-[5px] whitespace-pre rounded-[3px] bg-[color-mix(in_srgb,var(--c-canvas)_78%,transparent)] px-1 py-px font-mono text-[11px] leading-[14px] tracking-[0.6px] ${role.tone === "up" ? "text-up-text" : "text-down-text"}`}>
                  {role.name.toUpperCase()}  {pctFrom(value)}
                </span>
              ) : null}
              <div
                role="slider"
                tabIndex={0}
                aria-label={`${role.name} price, ${symbol}`}
                aria-orientation="vertical"
                aria-valuemin={which === "upper" ? Number((mark * 1.005).toFixed(decimals)) : Number((mark * 0.5).toFixed(decimals))}
                aria-valuemax={which === "upper" ? Number((mark * 1.5).toFixed(decimals)) : Number((mark * 0.995).toFixed(decimals))}
                aria-valuenow={value}
                aria-valuetext={`${fmtPrice(value, tick)}, ${pctFrom(value)} from now`}
                onKeyDown={onKeyDown(which)}
                data-level={which}
                {...handlers}
                className={`pointer-events-auto absolute top-0 flex -translate-y-1/2 cursor-ns-resize touch-none select-none items-center rounded-full text-on-ink shadow-handle outline-offset-2 transition-[box-shadow,scale] duration-150 hover:scale-[1.03] ${tone(role.tone)} ${dragging === which ? "scale-[1.04]" : ""} ${
                  compact ? "right-0 h-7 w-[78px] justify-center gap-1" : "right-4 h-[30px] gap-2 py-[7px] pl-[9px] pr-3"
                }`}
              >
                <GripVertical size={compact ? 12 : 14} className="text-on-ink-2" />
                {compact ? (
                  <span className="font-mono text-[13px] font-medium leading-[17px]">{level(value)}</span>
                ) : (
                  <>
                    <span className="font-mono text-[11px] leading-[14px] tracking-[0.6px] text-on-ink-2">{role.name.toUpperCase()}</span>
                    <span className="text-[13px] font-semibold leading-4">{level(value)}</span>
                    <span className="font-mono text-[11px] leading-[14px] text-on-ink-2">{pctFrom(value)}</span>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {!ready ? (
          <p role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="flex items-center gap-2 rounded-full bg-glass px-3 py-1.5 text-[12px] leading-[15px] text-ink-2">
              <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-ink-3" />
              Loading {symbol} price…
            </span>
          </p>
        ) : null}

        {!compact ? (
          <div
            ref={tipRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 z-20 flex w-[184px] flex-col gap-1 rounded-md border border-line-2 bg-card px-3 py-2.5 opacity-0 shadow-tooltip transition-opacity duration-100"
          />
        ) : null}
      </div>
    </Grain>
  );
}

/** Gap between the x-axis row's top and its text baseline box (lightweight-charts' time labels). */
const AXIS_TEXT_Y = 8;

/** The round step (1 · 2 · 2.5 · 5 × 10^k) at or above `raw`. */
function roundStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999) ?? 10 * mag;
}

/** Show the last `bars` bars, with ~32 % of the plot left empty after now. */
function fitWindow(chart: IChartApi, total: number, bars: number, futureShare: number = FUTURE, retry = 30) {
  const ts = chart.timeScale();
  const w = ts.width();
  const n = Math.min(bars, total);
  if (w <= 0 || n < 2) {
    ts.fitContent();
    // Not laid out yet: try again next frame (the phone chart mounts before its width is known).
    if (n >= 2 && retry > 0) requestAnimationFrame(() => {
        try {
          fitWindow(chart, total, bars, futureShare, retry - 1);
        } catch {
          // chart removed meanwhile
        }
      });
    return;
  }
  const spacing = (w * (1 - futureShare)) / n;
  const future = (w * futureShare) / spacing;
  ts.setVisibleLogicalRange({ from: total - n - 0.5, to: total - 1 + future });
}

/**
 * The viewer's zone, as the tooltip's suffix ("Dec 5 · 12:00 UTC" in 05). The chart's times are
 * shifted to local time (lightweight-charts shows UTC), so the suffix names that zone honestly:
 * "UTC" for UTC viewers, "GMT+7" etc. elsewhere.
 */
function zoneLabel(): string {
  try {
    const z = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    return z === "GMT" ? "UTC" : (z ?? "");
  } catch {
    return "";
  }
}
