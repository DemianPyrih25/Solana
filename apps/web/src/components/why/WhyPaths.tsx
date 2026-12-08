"use client";

import { useEffect, useRef, useState } from "react";
import { useResolvedTheme } from "@/lib/hooks/use-theme";
import { highlightPaths, progressAt, timeAxis, TIMELINE, type Sim } from "./why-sim";

/** Live tally of a run, reported to the explainer every time a count changes. */
export interface Tally {
  /** Paths that touched the bet's target first. */
  readonly target: number;
  /** Paths that touched the other price (floor / ceiling) first. */
  readonly other: number;
  readonly open: number;
  /** True once the last path has landed (the run settled). */
  readonly done: boolean;
}

export interface WhyPathsProps {
  readonly sim: Sim;
  /** True when the target is the upper price ("up" bets): the upper line is sage, the lower clay. */
  readonly targetIsUpper: boolean;
  /** Bump to replay the same or a new simulation (paths fade out 150 ms, the run restarts at `startAt`). */
  readonly playKey: number;
  /** Timeline second to start at: 0 on open, 0.35 on Replay (17 Why — Animation Spec). */
  readonly startAt: number;
  /** prefers-reduced-motion: draw the settled frame at once. */
  readonly reduced: boolean;
  readonly originX: number;
  readonly padTop: number;
  readonly padBottom: number;
  readonly padRight: number;
  /** Settled path opacity per theme (modal 0.2 / sheet 0.22 light, 0.18 dark). */
  readonly opacity?: { readonly light: number; readonly dark: number };
  /** Example paths kept highlighted per side. */
  readonly highlight?: number;
  readonly onTally?: (t: Tally) => void;
  readonly className?: string;
}

const LINE = 0.8;
const BATCHES = 16;
const TOUCH_FADE = 0.24;
/**
 * The design frames draw 320 / 240 paths at 20–25 %; we draw all 1,000, so each stroke is lighter
 * to keep the same visual weight (the mockup's density, individual lines still readable).
 */
const IN_FLIGHT = { light: 0.1, dark: 0.075 } as const;
/**
 * Clay is the louder hue (and on a near-even split most paths end there, short and stacked by the
 * origin): settled clay strokes are lighter, more so in dark, so the hero stays a balanced, subdued
 * sage-over-clay haze instead of a salmon glow.
 */
const CLAY_SCALE = { light: 0.7, dark: 0.58 } as const;
/** Paths per stroke when committing: overlaps within one stroke don't compound, so dense spots stay calm. */
const COMMIT_BATCH = 12;
const REPLAY_FADE = 0.15;

interface RunClock {
  key: string;
  /** performance.now() when the run's timeline second `startAt` happened. */
  t0: number;
  startAt: number;
  /** Fade-out of the previous run before this one starts (ms timestamp when the fade ends). */
  fadeUntil: number;
}

/**
 * Canvas of the "Why X%?" simulation (17 Why — Paths Hero): every walk launches from ONE point
 * (the live price), fans out and stops at its first touch of the target or the other price, where
 * it turns sage / clay and drops a tick on that line. Settled paths are committed to an offscreen
 * layer once, so a frame only redraws the paths still in flight. DPR-aware; aria-hidden (the
 * explainer announces the result as text).
 */
export function WhyPaths(props: WhyPathsProps) {
  const { sim, targetIsUpper, playKey, startAt, reduced, originX, padTop, padBottom, padRight, highlight = 2, className = "" } = props;
  const theme = useResolvedTheme();
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const clock = useRef<RunClock | null>(null);
  const onTally = useRef(props.onTally);
  useEffect(() => {
    onTally.current = props.onTally;
  });
  const opacity = props.opacity ?? { light: 0.2, dark: 0.18 };
  const pathAlpha = theme === "dark" ? opacity.dark : opacity.light;
  const inFlight = theme === "dark" ? IN_FLIGHT.dark : IN_FLIGHT.light;
  const clayScale = theme === "dark" ? CLAY_SCALE.dark : CLAY_SCALE.light;

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const w = Math.round(entry.contentRect.width);
      const h = Math.round(entry.contentRect.height);
      setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size || size.w < 40 || size.h < 40) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w, h } = size;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);

    // A copy of the last frame, faded out when a new run replaces it.
    const key = `${sim.seed}:${sim.price}:${sim.upper}:${sim.lower}:${playKey}`;
    const now0 = performance.now();
    let snapshot: HTMLCanvasElement | null = null;
    if (!clock.current || clock.current.key !== key) {
      const hadRun = clock.current !== null;
      if (hadRun && !reduced && canvas.width > 0) {
        snapshot = document.createElement("canvas");
        snapshot.width = canvas.width;
        snapshot.height = canvas.height;
        snapshot.getContext("2d")?.drawImage(canvas, 0, 0);
      }
      const fade = snapshot ? REPLAY_FADE * 1000 : 0;
      clock.current = { key, t0: now0 + fade, startAt, fadeUntil: now0 + fade };
    } else if (clock.current.fadeUntil > now0) {
      // Resized / re-themed mid-fade: skip the rest of the fade.
      clock.current.fadeUntil = now0;
      clock.current.t0 = now0;
    }
    const run = clock.current;

    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const layer = document.createElement("canvas");
    layer.width = pw;
    layer.height = ph;
    const lctx = layer.getContext("2d");
    if (!lctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const c of [ctx, lctx]) {
      c.lineJoin = "round";
      c.lineCap = "round";
    }

    const css = getComputedStyle(canvas);
    const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const up = v("--c-up", "#4E7A5D");
    const down = v("--c-down", "#B5654A");
    const ink = v("--c-ink", "#161615");
    const card = v("--c-card", "#FBFBF9");
    const upperColor = targetIsUpper ? up : down;
    const lowerColor = targetIsUpper ? down : up;

    // Geometry (design: originX 30, pad 44/44, right 14 on the modal).
    const x0 = originX;
    const x1 = w - padRight;
    const span = Math.max(1, x1 - x0);
    const yT = padTop;
    const yF = h - padBottom;
    const range = sim.upper - sim.lower;
    const Y = (p: number) => yT + ((sim.upper - p) / range) * (yF - yT);
    const { fx, finv } = timeAxis(sim.S, 0.75);
    let maxT = 0;
    for (let i = 0; i < sim.n; i++) maxT = Math.max(maxT, sim.t[i]!);
    const Xs = new Float32Array(maxT + 2);
    for (let s = 0; s <= maxT + 1; s++) Xs[s] = x0 + span * fx(s);
    const stride = Math.max(1, Math.round(4 / (span / sim.S)));
    const yNow = Y(sim.price);

    // Paths in order of touch time: a pointer walks through them as the run advances.
    const order = Array.from({ length: sim.n }, (_, i) => i).sort((a, b) => sim.t[a]! - sim.t[b]!);
    const hl = highlight > 0 ? highlightPaths(sim, highlight) : [];
    const colorOf = (i: number) => (sim.hit[i]! > 0 ? upperColor : lowerColor);
    /** Settled alpha of a path that ended on the line `sign` (+1 upper, −1 lower): clay a little lighter. */
    const clayHit = targetIsUpper ? -1 : 1;
    const alphaOf = (sign: number) => (sign === clayHit ? pathAlpha * clayScale : pathAlpha);

    /** Adds walk i up to step `upto` (fractional = interpolated head) to the current path. Returns the head. */
    const trace = (c: CanvasRenderingContext2D, i: number, upto: number): [number, number] => {
      const st = sim.start[i]!;
      const ti = sim.t[i]!;
      const end = Math.min(ti, upto);
      const e = Math.floor(end);
      c.moveTo(Xs[0]!, Y(sim.ys[st]!));
      for (let s = stride; s < e; s += stride) c.lineTo(Xs[s]!, Y(sim.ys[st + s]!));
      let hx = Xs[e]!;
      let hy = Y(sim.ys[st + e]!);
      if (e > 0) c.lineTo(hx, hy);
      if (end > e && e < ti) {
        const f = end - e;
        hx = hx + (Xs[e + 1]! - hx) * f;
        hy = hy + (Y(sim.ys[st + e + 1]!) - hy) * f;
        c.lineTo(hx, hy);
      }
      return [hx, hy];
    };

    const tick = (c: CanvasRenderingContext2D, i: number) => {
      const x = Xs[sim.t[i]!]!;
      if (sim.hit[i]! > 0) {
        c.moveTo(x, yT - 1);
        c.lineTo(x, yT - 7);
      } else if (sim.hit[i]! < 0) {
        c.moveTo(x, yF + 1);
        c.lineTo(x, yF + 7);
      }
    };

    /** Commits touched paths (full, in their colour) to the settled layer. */
    const commitPaths = (ids: readonly number[]) => {
      if (!ids.length) return;
      lctx.lineWidth = LINE;
      for (const [color, sign] of [
        [upperColor, 1],
        [lowerColor, -1],
      ] as const) {
        lctx.strokeStyle = color;
        lctx.globalAlpha = alphaOf(sign);
        lctx.beginPath();
        let k = 0;
        for (const i of ids) {
          if (sim.hit[i] !== sign) continue;
          trace(lctx, i, sim.t[i]!);
          // Stroke in small batches so overlapping paths build up density, as in the design.
          if (++k % COMMIT_BATCH === 0) {
            lctx.stroke();
            lctx.beginPath();
          }
        }
        lctx.stroke();
      }
      lctx.globalAlpha = 1;
    };
    const commitTicks = (ids: readonly number[]) => {
      if (!ids.length) return;
      lctx.lineWidth = 1;
      lctx.globalAlpha = 0.55;
      for (const [color, sign] of [
        [upperColor, 1],
        [lowerColor, -1],
      ] as const) {
        lctx.strokeStyle = color;
        lctx.beginPath();
        for (const i of ids) if (sim.hit[i] === sign) tick(lctx, i);
        lctx.stroke();
      }
      lctx.globalAlpha = 1;
    };

    let ptr = 0;
    let fading: { i: number; at: number }[] = [];
    let lastTally = "";
    let raf = 0;
    let first = true;

    const report = (done: boolean) => {
      let target = 0;
      let other = 0;
      for (let p = 0; p < ptr; p++) {
        const i = order[p]!;
        const isTarget = targetIsUpper ? sim.hit[i]! > 0 : sim.hit[i]! < 0;
        if (sim.hit[i] === 0) continue;
        if (isTarget) target++;
        else other++;
      }
      const t = { target, other, open: sim.n - target - other, done };
      const sig = `${t.target}/${t.other}/${t.done ? 1 : 0}`;
      if (sig !== lastTally) {
        lastTally = sig;
        onTally.current?.(t);
      }
    };

    const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

    const frame = (now: number) => {
      const fadingOut = now < run.fadeUntil && snapshot;
      const sec = reduced ? Number.POSITIVE_INFINITY : run.startAt + (now - run.t0) / 1000;
      const prog = reduced ? 1 : Math.max(0, progressAt(sec));
      const tNow = prog >= 1 ? Number.POSITIVE_INFINITY : finv(prog);

      // Advance touches.
      const touched: number[] = [];
      while (ptr < order.length && sim.t[order[ptr]!]! <= tNow && sim.hit[order[ptr]!] !== 0) {
        touched.push(order[ptr]!);
        ptr++;
      }
      if (prog >= 1) while (ptr < order.length) ptr++;
      if (touched.length) {
        commitTicks(touched);
        // The first frame of a resumed run (resize / theme change) commits what had already landed.
        if (reduced || prog >= 1 || first) commitPaths(touched);
        else for (const i of touched) fading.push({ i, at: sec });
      }
      if (fading.length) {
        const ready = fading.filter((f) => prog >= 1 || sec - f.at >= TOUCH_FADE).map((f) => f.i);
        if (ready.length) {
          commitPaths(ready);
          fading = prog >= 1 ? [] : fading.filter((f) => sec - f.at < TOUCH_FADE);
        }
      }

      ctx.clearRect(0, 0, w, h);
      if (fadingOut && snapshot) {
        ctx.globalAlpha = Math.max(0, (run.fadeUntil - now) / (REPLAY_FADE * 1000));
        ctx.drawImage(snapshot, 0, 0, w, h);
        ctx.globalAlpha = 1;
      } else {
        ctx.drawImage(layer, 0, 0, w, h);

        // Freshly touched paths: ink 25 % → colour over 240 ms.
        if (fading.length) {
          ctx.lineWidth = LINE;
          for (const f of fading) {
            const k = Math.min(1, (sec - f.at) / TOUCH_FADE);
            ctx.beginPath();
            trace(ctx, f.i, sim.t[f.i]!);
            ctx.strokeStyle = ink;
            ctx.globalAlpha = inFlight * (1 - k);
            ctx.stroke();
            ctx.strokeStyle = colorOf(f.i);
            ctx.globalAlpha = alphaOf(sim.hit[f.i]!) * k;
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }

        // In-flight paths: ink 25 %, 0.8 px, batched like the design script.
        const heads: [number, number][] = [];
        if (prog > 0 && prog < 1 && ptr < order.length) {
          const flying = order.length - ptr;
          const per = Math.max(1, Math.ceil(flying / BATCHES));
          ctx.strokeStyle = ink;
          ctx.lineWidth = LINE;
          ctx.globalAlpha = inFlight;
          ctx.beginPath();
          for (let p = ptr, k = 0; p < order.length; p++, k++) {
            heads.push(trace(ctx, order[p]!, tNow));
            if ((k + 1) % per === 0) {
              ctx.stroke();
              ctx.beginPath();
            }
          }
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Now-price guide.
        ctx.save();
        ctx.strokeStyle = ink;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(x0, Math.round(yNow) + 0.5);
        ctx.lineTo(x1, Math.round(yNow) + 0.5);
        ctx.stroke();
        ctx.restore();

        // Level lines draw in left → right (0.10–0.45 s).
        const lk = reduced || run.startAt > 0.3 ? 1 : easeOut((sec - TIMELINE.linesFrom) / (TIMELINE.linesTo - TIMELINE.linesFrom));
        if (lk > 0) {
          ctx.lineWidth = 1.5;
          for (const [y, color] of [
            [yT, upperColor],
            [yF, lowerColor],
          ] as const) {
            ctx.strokeStyle = color;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w * lk, y);
            ctx.stroke();
          }
        }

        // Path heads.
        if (heads.length) {
          ctx.fillStyle = ink;
          ctx.globalAlpha = 0.55;
          ctx.beginPath();
          for (const [hx, hy] of heads) {
            ctx.moveTo(hx + 1.2, hy);
            ctx.arc(hx, hy, 1.2, 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        // Highlighted example paths: ink 60 % in flight, then 85 % colour with a touch dot.
        if (prog > 0) {
          for (const i of hl) {
            const done = sim.t[i]! <= tNow;
            ctx.beginPath();
            trace(ctx, i, tNow);
            ctx.strokeStyle = done ? colorOf(i) : ink;
            ctx.globalAlpha = done ? 0.85 : 0.6;
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.globalAlpha = 1;
            if (done) {
              const x = Xs[sim.t[i]!]!;
              const y = sim.hit[i]! > 0 ? yT : yF;
              ctx.beginPath();
              ctx.arc(x, y, 4.5, 0, Math.PI * 2);
              ctx.fillStyle = colorOf(i);
              ctx.fill();
              ctx.lineWidth = 2;
              ctx.strokeStyle = card;
              ctx.stroke();
            }
          }
        }
      }

      // Origin: dot pops at 0.30 s (0.6 → 1, 240 ms), the halo pulses once (24 → 40 px, 700 ms).
      const os = reduced || run.startAt > 0.3 ? 1 : (sec - TIMELINE.origin) / 0.24;
      if (os > 0) {
        const pop = 0.6 + 0.4 * easeOut(os);
        if (!reduced && run.startAt <= 0.3) {
          const pk = (sec - TIMELINE.origin) / 0.7;
          if (pk > 0 && pk < 1) {
            ctx.beginPath();
            ctx.arc(x0, yNow, 12 + 8 * easeOut(pk), 0, Math.PI * 2);
            ctx.strokeStyle = ink;
            ctx.globalAlpha = 0.3 * (1 - pk);
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }
        ctx.beginPath();
        ctx.arc(x0, yNow, 12 * pop, 0, Math.PI * 2);
        ctx.fillStyle = ink;
        ctx.globalAlpha = 0.07;
        ctx.fill();
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(x0, yNow, 5 * pop, 0, Math.PI * 2);
        ctx.fillStyle = ink;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = card;
        ctx.stroke();
      }

      if (!fadingOut) first = false;
      const settled = prog >= 1 && !fading.length && !fadingOut;
      if (!fadingOut) report(settled);
      if (!settled) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [sim, targetIsUpper, playKey, startAt, reduced, size, theme, originX, padTop, padBottom, padRight, highlight, pathAlpha, inFlight, clayScale]);

  return (
    <div ref={boxRef} aria-hidden="true" className={`absolute inset-0 ${className}`}>
      <canvas ref={canvasRef} className="block size-full" />
    </div>
  );
}
