"use client";

import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  TickMarkType,
  createChart,
  type AutoscaleInfo,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type LineWidth,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { Candle, Timeframe } from "@/lib/api/types";
import { displayDecimals, level, pctSigned, price as fmtPrice } from "@/lib/format";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { useResolvedTheme } from "@/lib/hooks/use-theme";
import { constrainLevel, type Direction, type Levels } from "@/lib/levels";
import { approach, BAR_SECONDS, dayLabel, localShiftSeconds, makePriceFormatter, timeLabel } from "../charts/chart-utils";
import { GripVertical } from "../ui/icons";
import { MoveVertical } from "../bet/icons";
import { liveBar, toBars, type Bar } from "./chart/bars";
import { ChartToolbar, type ChartStyle } from "./chart/ChartToolbar";
import { monoFontFamily, readChartColors, type ChartColors } from "./chart/colors";
import { autoscaleRange, dragLimit, expandForEdge, includePrice, lerpRange, priceAtY, type PriceRange } from "./chart/scale";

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
type Kind = "line" | "area" | "candles";
type AnySeries = ISeriesApi<SeriesType>;

/** Plot inset inside the chart card (05 "Price Chart": plot at 24, 60; 848 × 520 in 952 × 640). */
const PAD_DESKTOP = { left: 24, top: 60, bottom: 24, scale: 80 } as const;
const PAD_COMPACT = { left: 0, top: 0, bottom: 0, scale: 0 } as const;
/** A level pill outside the visible range is pinned this far inside the plot. */
const EDGE = 14;
/** Dragging a level this close to the top/bottom (px) widens the price range that way. */
const EDGE_ZONE = 24;
/** Auto-fit air above/below the highest/lowest of price, target and floor (px): room for the pills. */
const FIT_PAD = { desktop: 34, compact: 26 } as const;
/** After a drag the range eases back to the auto-fit over this long (instant with reduced motion). */
const RELEASE_MS = 260;
/** The part of the plot left empty after "now" (the mockup's nowAt 0.68). */
const FUTURE = 0.32;
/** M4: "now" sits at ~74 % of the phone chart (mBet.levelField u_now). */
const FUTURE_COMPACT = 0.26;

interface Drag {
  which: Which;
  /** The visible price range while dragging (frozen, widened at the edges). */
  range: PriceRange;
  /** Pointer y in pane pixels (may be outside the pane). */
  y: number;
  /** Was the price scale on auto-fit when the drag started (return to it after). */
  auto: boolean;
  snap: number;
}

function toItem(bar: Bar, kind: Kind): LineData<Time> | CandlestickData<Time> {
  const time = bar.time as UTCTimestamp;
  return kind === "candles" ? { time, open: bar.open, high: bar.high, low: bar.low, close: bar.close } : { time, value: bar.close };
}

/**
 * Mark-price chart for the bet screen (design.pen 05 "Price Chart" / M4 "Chart Block") on
 * TradingView lightweight-charts, on a plain card surface.
 *
 * - Pan by dragging, zoom with the wheel or a pinch, drag the price axis to rescale (desktop);
 *   "Reset view" brings back the fitted window and the auto-fit price range.
 * - Auto-fit keeps the live price, the target and the floor in view with room for the pills.
 * - Line or candles; the crosshair labels price and time on the axes in Geist Mono.
 * - HTML on top draws the crisp level lines, the bands between now and each level, the now dot,
 *   tag and guide, the notes and the draggable handles. Dragging maps the pointer through the
 *   visible range, snaps to the market step and keeps each level 0.5–50 % from the mark; near the
 *   top/bottom edge the range widens so the level stays reachable. Each handle is a keyboard
 *   slider: ↑/↓ one step, Shift ×10, Alt one tick.
 */
export function PriceChart(props: PriceChartProps) {
  const { symbol, timeframe, visibleBars, windowLabel, candles, mark, tick, step, levels, direction, onLevelsChange, notes, compact = false, className = "" } = props;
  const theme = useResolvedTheme();
  const reduce = usePrefersReducedMotion();
  const decimals = displayDecimals(tick);
  const pad = compact ? PAD_COMPACT : PAD_DESKTOP;

  const fieldRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<AnySeries | null>(null);
  const kindRef = useRef<Kind>(compact ? "area" : "line");
  const colorsRef = useRef<ChartColors | null>(null);
  const barsRef = useRef<Bar[]>([]);
  const dragRef = useRef<Drag | null>(null);
  const releaseRef = useRef<{ from: PriceRange; t0: number } | null>(null);
  const fitKeyRef = useRef("");
  /** The user moved the time axis (pan/zoom) or set the price scale by hand. */
  const timeMovedRef = useRef(false);
  const manualRef = useRef(false);
  const [dragging, setDragging] = useState<Which | null>(null);
  const [style, setStyle] = useState<ChartStyle>("line");
  const [viewChanged, setViewChanged] = useState(false);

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
  const [ready, setReady] = useState(false);

  const levelsRef = useRef(levels);
  const shownLevelsRef = useRef(levels);
  const markRef = useRef(mark);
  const shownMarkRef = useRef(mark);
  const live = useRef({ tick, step, timeframe, reduce, direction, decimals, pad, windowLabel, visibleBars, compact });
  useEffect(() => {
    levelsRef.current = levels;
    markRef.current = mark;
    live.current = { tick, step, timeframe, reduce, direction, decimals, pad, windowLabel, visibleBars, compact };
  });

  /** Which line is the target (sage) and which the other price (clay). */
  const roles = useMemo(
    () =>
      direction === "up"
        ? { upper: { name: "Target", tone: "up" as const }, lower: { name: "Floor", tone: "down" as const } }
        : { upper: { name: "Ceiling", tone: "down" as const }, lower: { name: "Target", tone: "up" as const } },
    [direction],
  );

  const syncChanged = useCallback(() => setViewChanged(timeMovedRef.current || manualRef.current), []);

  /** Writes the live price into the last bar, or opens a new bar when the period rolls over. */
  const applyLive = useCallback((p: number) => {
    const series = seriesRef.current;
    const bars = barsRef.current;
    const last = bars[bars.length - 1];
    if (!series || !last) return;
    const next = liveBar(last, p, Math.floor(Date.now() / 1000), BAR_SECONDS[live.current.timeframe], localShiftSeconds());
    if (!next) return;
    if (next.append) bars.push(next.bar);
    else bars[bars.length - 1] = next.bar;
    series.update(toItem(next.bar, kindRef.current));
  }, []);

  /**
   * The price range the scale shows while it is on auto-fit: the visible bars, the live price and
   * both levels with room for the pills. While a level is dragged the range is frozen (set by hand),
   * and right after the drag it eases from the dragged range back to this fit.
   */
  const autoscaleInfoProvider = useCallback((original: () => AutoscaleInfo | null): AutoscaleInfo | null => {
    const chart = chartRef.current;
    const drag = dragRef.current;
    if (drag) return { priceRange: { minValue: drag.range.min, maxValue: drag.range.max } };
    const base = original()?.priceRange;
    const fit = autoscaleRange({
      data: base ? { min: base.minValue, max: base.maxValue } : null,
      mark: shownMarkRef.current,
      upper: shownLevelsRef.current.upper,
      lower: shownLevelsRef.current.lower,
      paneH: chart ? chart.paneSize().height : 0,
      padPx: live.current.compact ? FIT_PAD.compact : FIT_PAD.desktop,
    });
    const rel = releaseRef.current;
    const r = rel ? lerpRange(rel.from, fit, easeOut((performance.now() - rel.t0) / RELEASE_MS)) : fit;
    return { priceRange: { minValue: r.min, maxValue: r.max } };
  }, []);

  /** Crosshair read-out (05 "Crosshair Tooltip"): time, price + change vs now, a note. */
  const showTooltip = useCallback((p: MouseEventParams<Time>) => {
    const tip = tipRef.current;
    const series = seriesRef.current;
    const fieldEl = fieldRef.current;
    if (!tip || !series || !fieldEl) return;
    const d = p.point && p.time !== undefined ? p.seriesData.get(series) : undefined;
    const field = (k: "open" | "high" | "low" | "close" | "value") => {
      const x = d ? (d as unknown as Record<string, unknown>)[k] : undefined;
      return typeof x === "number" ? x : undefined;
    };
    const v = field("close") ?? field("value");
    if (v === undefined || !p.point || dragRef.current) {
      tip.style.opacity = "0";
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
      lo = Math.min(lo, b.close);
      hi = Math.max(hi, b.close);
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
    const [o, h, l] = [field("open"), field("high"), field("low")];
    const ohlc =
      o !== undefined && h !== undefined && l !== undefined
        ? `<p class="font-mono text-[11px] leading-[14px] text-ink-3 whitespace-pre">O ${fmt(o)}  H ${fmt(h)}  L ${fmt(l)}</p>`
        : "";
    tip.innerHTML =
      `<p class="font-mono text-[11px] leading-[14px] text-ink-3">${when}</p>` +
      `<p class="flex items-center justify-between gap-3"><span class="num font-mono text-[15px] font-semibold leading-[19px] text-ink">$${fmt(v)}</span>` +
      `<span class="font-mono text-[11px] leading-[14px] ${vs >= 0 ? "text-up-text" : "text-down-text"}">${pctSigned(vs)} vs now</span></p>` +
      ohlc +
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
  }, []);

  // Create the chart once per layout.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const L = live.current;
    const colors = (colorsRef.current ??= readChartColors(document.documentElement.dataset["theme"] === "dark" ? "dark" : "light"));
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: colors.ink2,
        attributionLogo: false,
        fontFamily: monoFontFamily(),
        fontSize: 11,
      },
      localization: {
        locale: "en-US",
        priceFormatter: priceFormatter(L.decimals),
        timeFormatter: (t: Time) => (live.current.timeframe === "1d" ? dayLabel(t as number) : `${dayLabel(t as number)}  ${timeLabel(t as number)}`),
      },
      rightPriceScale: {
        visible: !compact,
        autoScale: true,
        borderVisible: false,
        // The auto-fit adds its own room (FIT_PAD); a zero margin keeps the pane ↔ price mapping exact.
        scaleMargins: { top: 0, bottom: 0 },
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
          if (type === TickMarkType.Year) return String(new Date(s * 1000).getUTCFullYear());
          if (type === TickMarkType.Month || type === TickMarkType.DayOfMonth) return dayLabel(s);
          return timeLabel(s);
        },
      },
      ...chartColorOptions(colors, compact),
      // TradingView gestures: drag to pan, wheel/pinch to zoom, drag an axis to rescale it.
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: !compact, price: !compact }, axisDoubleClickReset: { time: !compact, price: !compact } },
      kineticScroll: { touch: true, mouse: false },
    });
    chartRef.current = chart;

    // A visible-range change counts as the user's when it happens under their pointer, finger or wheel.
    let pressed = false;
    let wheelUntil = 0;
    const press = () => {
      pressed = true;
    };
    const lift = () => {
      pressed = false;
    };
    const wheel = () => {
      wheelUntil = performance.now() + 400;
    };
    host.addEventListener("pointerdown", press, true);
    host.addEventListener("touchstart", press, { capture: true, passive: true });
    host.addEventListener("wheel", wheel, { capture: true, passive: true });
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", lift);
    window.addEventListener("touchend", lift);
    const onRange = () => {
      if ((pressed || performance.now() < wheelUntil) && !timeMovedRef.current) {
        timeMovedRef.current = true;
        syncChanged();
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);

    const onMove = (p: MouseEventParams<Time>) => showTooltip(p);
    if (!compact) chart.subscribeCrosshairMove(onMove);
    // Re-measure the axis text once Geist Mono is in (the canvas caches text widths).
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (alive) chart.applyOptions({ layout: { fontFamily: monoFontFamily() } });
    });
    return () => {
      alive = false;
      host.removeEventListener("pointerdown", press, true);
      host.removeEventListener("touchstart", press, true);
      host.removeEventListener("wheel", wheel, true);
      window.removeEventListener("pointerup", lift);
      window.removeEventListener("pointercancel", lift);
      window.removeEventListener("touchend", lift);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
      chart.unsubscribeCrosshairMove(onMove);
      chartRef.current = null;
      seriesRef.current = null;
      fitKeyRef.current = "";
      chart.remove();
    };
  }, [compact, showTooltip, syncChanged]);

  // The series: a line (an area on the phone) or candles. Re-created when the style changes.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const kind: Kind = style === "candles" ? "candles" : compact ? "area" : "line";
    const colors = colorsRef.current ?? readChartColors("light");
    const { decimals: dec, tick: tk } = live.current;
    const common = {
      autoscaleInfoProvider,
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: { type: "price" as const, precision: dec, minMove: tk },
    };
    const series: AnySeries =
      kind === "candles"
        ? chart.addSeries(CandlestickSeries, common)
        : kind === "area"
          ? chart.addSeries(AreaSeries, { ...common, lineWidth: 1.5 as LineWidth, crosshairMarkerRadius: 4, crosshairMarkerBorderWidth: 1.5 })
          : chart.addSeries(LineSeries, { ...common, lineWidth: 1.75 as LineWidth, crosshairMarkerRadius: 4, crosshairMarkerBorderWidth: 1.5 });
    paintSeries(series, kind, colors);
    seriesRef.current = series;
    kindRef.current = kind;
    series.setData(barsRef.current.map((b) => toItem(b, kind)));
    return () => {
      if (seriesRef.current === series) seriesRef.current = null;
      // The chart effect may have removed the whole chart already (layout change / unmount).
      if (chartRef.current === chart) chart.removeSeries(series);
    };
  }, [compact, style, autoscaleInfoProvider]);

  // Theme colours (from the CSS tokens) and number format. A layout effect, so the canvas repaints
  // inside the theme switch's commit, while the theme wave is still spreading.
  useLayoutEffect(() => {
    const colors = readChartColors(theme);
    colorsRef.current = colors;
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart) return;
    chart.applyOptions({
      layout: { textColor: colors.ink2 },
      localization: { priceFormatter: priceFormatter(decimals) },
      ...chartColorOptions(colors, compact),
    });
    if (series) {
      series.applyOptions({ priceFormat: { type: "price", precision: decimals, minMove: tick } });
      paintSeries(series, kindRef.current, colors);
    }
  }, [theme, decimals, tick, compact]);

  /** Back to the fitted window (latest bars, room for the future) and the auto-fit price range. */
  const resetView = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const n = barsRef.current.length;
    if (n > 1) fitWindow(chart, n, live.current.visibleBars, live.current.compact ? FUTURE_COMPACT : FUTURE);
    releaseRef.current = null;
    chart.priceScale("right").setAutoScale(true);
    timeMovedRef.current = false;
    manualRef.current = false;
    syncChanged();
  }, [syncChanged]);

  // Data (and the live price on top of it); a new market or window starts from the fitted view.
  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;
    const rows = toBars(candles, localShiftSeconds());
    barsRef.current = rows;
    series.setData(rows.map((b) => toItem(b, kindRef.current)));
    applyLive(shownMarkRef.current);
    const key = `${symbol}:${timeframe}:${visibleBars}:${compact}`;
    if (fitKeyRef.current !== key && rows.length > 1) {
      fitKeyRef.current = key;
      resetView();
    }
  }, [candles, symbol, timeframe, visibleBars, compact, applyLive, resetView]);

  // Refit on resize so "now" stays at ~68 % of the plot (unless the user has moved the view).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver(() => {
      const chart = chartRef.current;
      const n = barsRef.current.length;
      if (chart && n > 1 && !timeMovedRef.current) fitWindow(chart, n, visibleBars, compact ? FUTURE_COMPACT : FUTURE);
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, [visibleBars, compact]);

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
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  }, [commit]);

  // One frame loop: ease the live price and the levels, keep the price range fitted, widen it while
  // a level is dragged at an edge, and glue every overlay to the chart.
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
      const { reduce: still, tick: tk, timeframe: tf, pad: P } = live.current;
      const scale = chart.priceScale("right");
      const pane = chart.paneSize();
      const paneW = pane.width;
      const paneH = pane.height;
      let refit = false;

      // 0. Did the user set the price scale by hand (axis drag) or reset it (axis double-click)?
      if (!dragRef.current) {
        const auto = scale.options().autoScale;
        if (auto === manualRef.current) {
          manualRef.current = !auto;
          if (!auto) releaseRef.current = null;
          syncChanged();
        }
      }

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

      // 2. Levels glide to new values (instant while dragging); the auto-fit follows them.
      const lt = levelsRef.current;
      const ls = shownLevelsRef.current;
      if (ls.upper !== lt.upper || ls.lower !== lt.lower) {
        const instant = still || dragRef.current !== null;
        const ease = (a: number, b: number) => {
          const v = instant ? b : approach(a, b, dt, 90);
          return Math.abs(v - b) < tk / 4 ? b : v;
        };
        shownLevelsRef.current = { upper: ease(ls.upper, lt.upper), lower: ease(ls.lower, lt.lower) };
        refit = true;
      }

      // 3. A level held near the top/bottom edge widens the range that way, and follows the pointer.
      const drag = dragRef.current;
      if (drag && paneH > 0) {
        const next = expandForEdge(drag.range, drag.y, paneH, dt, { zone: EDGE_ZONE, limit: dragLimit(markRef.current) });
        if (next !== drag.range) {
          drag.range = next;
          scale.setVisibleRange({ from: next.min, to: next.max });
          commitRef.current(drag.which, priceAtY(next, clamp(drag.y, 2, paneH - 2), paneH), drag.snap);
        }
      }

      // 4. After a drag, ease back to the auto-fit.
      const rel = releaseRef.current;
      if (rel) {
        refit = true;
        if (now - rel.t0 >= RELEASE_MS) releaseRef.current = null;
      }
      // Re-run the auto-fit (lightweight-charts only recalculates it on its own updates).
      if (refit && !drag && scale.options().autoScale) scale.applyOptions({ autoScale: true });

      // 5. Geometry.
      const W = fieldEl.clientWidth;
      const H = fieldEl.clientHeight;
      if (!paneW || !paneH) return;
      const bars = barsRef.current;
      const lastBar = bars[bars.length - 1];
      const nx = lastBar ? chart.timeScale().timeToCoordinate(lastBar.time as UTCTimestamp) : null;
      const ny = series.priceToCoordinate(m);
      const yU = series.priceToCoordinate(shownLevelsRef.current.upper);
      const yL = series.priceToCoordinate(shownLevelsRef.current.lower);
      if (nx === null || ny === null || yU === null || yL === null) return;
      const key = [W, H, paneW, paneH, nx, ny, yU, yL].map((v) => v.toFixed(1)).join(",");
      if (key === last.key) return;
      last.key = key;

      const nowInX = nx >= 0 && nx <= paneW;
      const nowInY = ny >= 0 && ny <= paneH;
      const nowX = P.left + clamp(nx, 0, paneW);
      const nowY = P.top + clamp(ny, 0, paneH);
      const plotR = P.left + paneW;
      const clampY = (y: number): [number, Off] => (y < EDGE ? [EDGE, "top"] : y > paneH - EDGE ? [paneH - EDGE, "bottom"] : [y, "none"]);
      const [cu, offU] = clampY(yU);
      const [cl, offL] = clampY(yL);
      const fyU = P.top + cu;
      const fyL = P.top + cl;
      const show = (node: HTMLElement | null, on: boolean) => {
        if (node) node.style.visibility = on ? "visible" : "hidden";
      };
      const place = (node: HTMLElement | null, x: number, y: number) => {
        if (node) node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      };
      const handle = (node: HTMLElement | null, y: number, off: Off) => {
        if (!node) return;
        node.style.transform = `translateY(${y.toFixed(1)}px)`;
        node.style.opacity = "1";
        if (node.dataset["off"] !== off) node.dataset["off"] = off;
      };
      handle(upperRef.current, fyU, offU);
      handle(lowerRef.current, fyL, offL);
      for (const [node, y, off] of [
        [lineURef.current, fyU, offU],
        [lineLRef.current, fyL, offL],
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
      band(bandURef.current, fyU, nowY);
      band(bandLRef.current, nowY, fyL);
      // Notes sit inside their band: below a line above now, above a line below now.
      const noteU = noteURef.current;
      const noteL = noteLRef.current;
      place(noteU, nowX + 16, fyU + 18);
      place(noteL, nowX + 16, fyL - 31);
      const roomR = plotR - nowX > 220;
      if (noteU) noteU.style.opacity = nowY - fyU > 52 && offU === "none" && roomR ? "1" : "0";
      if (noteL) noteL.style.opacity = fyL - nowY > 52 && offL === "none" && roomR ? "1" : "0";
      // Live chip above the now line when there is room under the upper note.
      const chip = chipRef.current;
      if (chip) {
        place(chip, nowX + 16, nowY - 62);
        chip.style.opacity = nowY - 62 > fyU + 40 && nowInX && nowInY && roomR ? "1" : "0";
      }
      const guide = guideRef.current;
      if (guide) {
        guide.style.left = `${nowX}px`;
        guide.style.top = `${nowY}px`;
        guide.style.width = `${Math.max(0, plotR + 4 - nowX)}px`;
        show(guide, nowInY);
      }
      place(tagRef.current, plotR + 4, nowY - 11);
      show(tagRef.current, nowInY);
      place(dotRef.current, nowX, nowY);
      show(dotRef.current, nowInX && nowInY);
      const rule = ruleRef.current;
      if (rule) {
        rule.style.left = `${nowX}px`;
        rule.style.top = `${P.top}px`;
        rule.style.height = `${paneH}px`;
        show(rule, nowInX);
      }
      place(nowAxisRef.current, nowX - 6, P.top + paneH + AXIS_TEXT_Y - 2);
      show(nowAxisRef.current, nowInX && plotR - nowX > 60);
      setReady(true);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [applyLive, syncChanged]);

  /** Pointer y inside the plot pane. */
  const paneY = (clientY: number) => {
    const fieldEl = fieldRef.current;
    return fieldEl ? clientY - fieldEl.getBoundingClientRect().top - pad.top : 0;
  };

  const onPointerDown = (which: Which) => (e: PointerEvent<HTMLElement>) => {
    const chart = chartRef.current;
    if (!seriesRef.current || !chart || e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer already gone (e.g. a synthetic event): the drag still works while over the handle.
    }
    const slider = e.currentTarget.closest("[data-handle]")?.querySelector<HTMLElement>("[role=slider]");
    slider?.focus({ preventScroll: true });
    const scale = chart.priceScale("right");
    const vr = scale.getVisibleRange();
    if (!vr) return;
    const range = { min: Math.min(vr.from, vr.to), max: Math.max(vr.from, vr.to) };
    releaseRef.current = null;
    dragRef.current = { which, range, y: paneY(e.clientY), auto: scale.options().autoScale, snap: e.altKey ? tick : step };
    // Freeze the range for the drag: the level must stay under the pointer.
    scale.setVisibleRange({ from: range.min, to: range.max });
    if (tipRef.current) tipRef.current.style.opacity = "0";
    setDragging(which);
  };

  const onPointerMove = (which: Which) => (e: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const chart = chartRef.current;
    if (drag?.which !== which || !chart) return;
    const paneH = chart.paneSize().height;
    drag.y = paneY(e.clientY);
    drag.snap = e.altKey ? tick : step;
    commit(which, priceAtY(drag.range, clamp(drag.y, 2, paneH - 2), paneH), drag.snap);
  };

  const endDrag = (e: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Capture already released.
    }
    if (drag.auto) {
      // Back to auto-fit (it includes the new level), eased from the dragged range.
      releaseRef.current = reduce ? null : { from: drag.range, t0: e.timeStamp };
      chartRef.current?.priceScale("right").setAutoScale(true);
    }
    setDragging(null);
  };

  const onKeyDown = (which: Which) => (e: KeyboardEvent<HTMLDivElement>) => {
    const unit = e.altKey ? tick : e.shiftKey ? step * 10 : step;
    const delta = { ArrowUp: unit, ArrowRight: unit, ArrowDown: -unit, ArrowLeft: -unit, PageUp: step * 10, PageDown: -step * 10 }[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    commit(which, levelsRef.current[which] + delta, e.altKey ? tick : step);
    // A hand-set scale grows to keep the level in view (the auto-fit does that on its own).
    const chart = chartRef.current;
    const scale = chart?.priceScale("right");
    const vr = scale?.getVisibleRange();
    if (chart && scale && vr && !scale.options().autoScale) {
      const range = { min: Math.min(vr.from, vr.to), max: Math.max(vr.from, vr.to) };
      const next = includePrice(range, levelsRef.current[which], chart.paneSize().height, compact ? FIT_PAD.compact : FIT_PAD.desktop);
      if (next !== range) scale.setVisibleRange({ from: next.min, to: next.max });
    }
  };

  const pctFrom = (p: number) => pctSigned(p / mark - 1);
  const tone = (t: "up" | "down") => (t === "up" ? "bg-up" : "bg-down");
  const toolbar = <ChartToolbar compact={compact} style={style} onStyle={setStyle} viewChanged={viewChanged} onReset={resetView} />;

  return (
    <div className={`relative isolate touch-pan-y select-none overflow-hidden border border-line bg-card ${compact ? "rounded-field" : "rounded-card"} ${className}`}>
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
          </>
        ) : null}
        {/* "Now" rule (05 dashed guide; M4 "Now Line" at the live dot). */}
        <div ref={ruleRef} aria-hidden="true" className={`pointer-events-none absolute left-0 top-0 w-px border-l ${compact ? "border-dotted border-ink-3 opacity-35" : "border-dashed border-ink-a2 opacity-70"}`} />

        <div ref={hostRef} aria-hidden="true" className="absolute" style={{ left: pad.left, top: pad.top, right: 0, bottom: pad.bottom }} />

        {/* Crisp level lines across the whole card. */}
        <div ref={lineURef} aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 -mt-px h-px opacity-0 ${tone(roles.upper.tone)}`} />
        <div ref={lineLRef} aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 -mt-px h-px opacity-0 ${tone(roles.lower.tone)}`} />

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
            <div ref={nowAxisRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 flex gap-[24px] whitespace-nowrap font-mono text-[11px] leading-[14px]">
              <span className="rounded-xs bg-card px-1 text-ink">Now</span>
              <span className="text-ink-2">Until it touches a line</span>
            </div>

            {/* Drag hint (05 "Drag Hint"); legend + chart controls on the right. */}
            <p className="pointer-events-none absolute left-5 top-[18px] flex items-center gap-2 rounded-full bg-canvas py-1.5 pl-2.5 pr-3 text-[13px] leading-4 text-ink-2">
              <MoveVertical size={14} />
              Drag the lines to set your prices
            </p>
            <div className="pointer-events-none absolute right-4 top-3 z-20 flex items-center gap-5">
              <ul aria-hidden="true" className="hidden items-center gap-4 text-[12px] leading-[15px] text-ink-2 2xl:flex">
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
              {toolbar}
            </div>
          </>
        ) : (
          <div className="pointer-events-none absolute left-1.5 top-1.5 z-20">{toolbar}</div>
        )}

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
                    <span className="num text-[13px] font-semibold leading-4">{level(value)}</span>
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
            className="pointer-events-none absolute left-0 top-0 z-20 flex min-w-[200px] flex-col gap-1 rounded-md border border-line-2 bg-card px-3 py-2.5 opacity-0 shadow-tooltip transition-opacity duration-100"
          />
        ) : null}
      </div>
    </div>
  );
}

/** Gap between the x-axis row's top and its text baseline box (lightweight-charts' time labels). */
const AXIS_TEXT_Y = 8;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function easeOut(t: number): number {
  const k = clamp(t, 0, 1);
  return 1 - (1 - k) ** 3;
}

/** "$61.30", "$91,234": the axis and crosshair labels at market precision. */
function priceFormatter(decimals: number) {
  const fmt = makePriceFormatter(decimals);
  return (p: number) => `$${fmt(p)}`;
}

/** Grid and crosshair colours from the tokens (05 crosshair: dashed both ways, ink labels). */
function chartColorOptions(c: ChartColors, compact: boolean) {
  return {
    grid: { vertLines: { visible: false }, horzLines: { visible: !compact, color: c.inkA1 } },
    crosshair: {
      mode: compact ? CrosshairMode.Hidden : CrosshairMode.Normal,
      vertLine: { color: c.ink3, width: 1 as LineWidth, style: LineStyle.Dashed, labelVisible: true, labelBackgroundColor: c.ink },
      horzLine: { color: c.ink3, width: 1 as LineWidth, style: LineStyle.Dashed, labelVisible: true, labelBackgroundColor: c.ink },
    },
  };
}

function paintSeries(series: AnySeries, kind: Kind, c: ChartColors) {
  if (kind === "candles") {
    (series as ISeriesApi<"Candlestick">).applyOptions({ upColor: c.up, downColor: c.down, borderUpColor: c.up, borderDownColor: c.down, wickUpColor: c.up, wickDownColor: c.down });
  } else if (kind === "area") {
    (series as ISeriesApi<"Area">).applyOptions({ lineColor: c.ink, topColor: c.areaTop, bottomColor: c.areaBottom, crosshairMarkerBackgroundColor: c.ink, crosshairMarkerBorderColor: c.card });
  } else {
    (series as ISeriesApi<"Line">).applyOptions({ color: c.ink, crosshairMarkerBackgroundColor: c.ink, crosshairMarkerBorderColor: c.card });
  }
}

/** Show the last `bars` bars, with ~32 % of the plot left empty after now. */
function fitWindow(chart: IChartApi, total: number, bars: number, futureShare: number = FUTURE, retry = 30) {
  const ts = chart.timeScale();
  const w = ts.width();
  const n = Math.min(bars, total);
  if (w <= 0 || n < 2) {
    ts.fitContent();
    // Not laid out yet: try again next frame (the phone chart mounts before its width is known).
    if (n >= 2 && retry > 0)
      requestAnimationFrame(() => {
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
