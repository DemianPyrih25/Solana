"use client";

import { useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from "react";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { headlineLevels, type Levels } from "@/lib/levels";
import s from "./landing.module.css";

/** The one easing of the motion spec (01b): cubic-bezier(0.22, 1, 0.36, 1), as a JS function. */
export function easeSpec(t: number): number {
  // Newton–Raphson on the x(t) of the cubic bezier, then y.
  const x1 = 0.22,
    y1 = 1,
    x2 = 0.36,
    y2 = 1;
  const bx = (u: number) => 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3;
  const by = (u: number) => 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3;
  const dx = (u: number) => 3 * x1 * (1 - u) ** 2 + 6 * (x2 - x1) * u * (1 - u) + 3 * (1 - x2) * u * u;
  let u = t;
  for (let i = 0; i < 6; i++) {
    const d = dx(u);
    if (Math.abs(d) < 1e-6) break;
    u -= (bx(u) - t) / d;
    u = Math.min(1, Math.max(0, u));
  }
  return by(u);
}

interface GlideOptions {
  /** Milliseconds for one move. */
  readonly duration?: number;
  /** Where the very first finite value starts from. */
  readonly from?: number;
  /** Jump straight to the target. */
  readonly instant?: boolean;
}

/**
 * A number that glides to `target` on a rAF loop (the now-dot, the live line end). NaN in → NaN
 * out, so callers can show "—" until there is data. Jumps under prefers-reduced-motion.
 */
export function useGlide(target: number, { duration = 700, from, instant = false }: GlideOptions = {}): number {
  const reduced = usePrefersReducedMotion();
  const [value, setValue] = useState(Number.NaN);
  const current = useRef(Number.NaN);
  const fromRef = useRef(from);
  useEffect(() => {
    fromRef.current = from;
  });

  useEffect(() => {
    let raf = 0;
    const start = Number.isFinite(current.current) ? current.current : (fromRef.current ?? target);
    if (!Number.isFinite(target) || !Number.isFinite(start) || instant || reduced || start === target) {
      raf = requestAnimationFrame(() => {
        current.current = target;
        setValue(target);
      });
      return () => cancelAnimationFrame(raf);
    }
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      const v = start + (target - start) * easeSpec(k);
      current.current = v;
      setValue(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, instant, reduced]);

  return value;
}

/**
 * A value that follows `target` on a spring (stiffness 380, damping 32, mass 1), as the motion
 * spec asks for the dragged level handles. Jumps under reduced motion.
 */
export function useSpring(target: number, { stiffness = 380, damping = 32 } = {}): number {
  const reduced = usePrefersReducedMotion();
  const [value, setValue] = useState(target);
  const state = useRef({ x: target, v: 0 });
  useEffect(() => {
    let raf = 0;
    if (!Number.isFinite(target) || reduced || !Number.isFinite(state.current.x)) {
      state.current = { x: target, v: 0 };
      raf = requestAnimationFrame(() => setValue(target));
      return () => cancelAnimationFrame(raf);
    }
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const st = state.current;
      const a = -stiffness * (st.x - target) - damping * st.v;
      st.v += a * dt;
      st.x += st.v * dt;
      if (Math.abs(st.x - target) < 0.05 && Math.abs(st.v) < 0.05) {
        st.x = target;
        st.v = 0;
        setValue(target);
        return;
      }
      setValue(st.x);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, stiffness, damping, reduced]);
  return value;
}

/** True once the element has scrolled into view (then stays true). */
export function useInView<T extends Element>(margin = "0px 0px -10% 0px"): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || inView) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin: margin, threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [inView, margin]);
  return [ref, inView];
}

/**
 * A home section whose `.rv` children (see <Rv>) rise 20 px, 70 ms apart, the first time it
 * scrolls into view (01b "Section reveals").
 */
export function RevealSection({
  as: Tag = "section",
  className = "",
  children,
  ...rest
}: { as?: ElementType; className?: string; children: ReactNode } & Record<string, unknown>) {
  const [ref, inView] = useInView<HTMLElement>();
  return (
    <Tag ref={ref} data-in={inView ? "true" : undefined} className={`${s.reveal} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

/** One revealed piece of a <RevealSection>; `i` is its place in the 70 ms stagger. */
export function Rv({
  i = 0,
  as: Tag = "div",
  className = "",
  children,
  ...rest
}: {
  i?: number;
  as?: ElementType;
  className?: string;
  children?: ReactNode;
} & Record<string, unknown>) {
  return (
    <Tag className={`${s.rv} ${className}`} style={{ "--i": i } as CSSProperties} {...rest}>
      {children}
    </Tag>
  );
}

/**
 * A formatted number whose digits roll vertically to each new value (240 ms, 20 ms stagger per
 * digit). Non-digits swap in place. `start` shows zeros first (see-through), so the first value
 * rolls in; later values cross-fade.
 */
export function RollingNumber({ value, className = "", start = false }: { value: string; className?: string; start?: boolean }) {
  const [shown, setShown] = useState(start ? value.replace(/\d/g, "0") : value);
  // The start frame ("00.0%") is never legible: digits are see-through until they start rolling,
  // so a paused or background tab (no animation frames) never shows zeros that read like data.
  const [rolling, setRolling] = useState(!start);
  // Only the first value rolls (the card landing); live updates after it cross-fade in place, so the
  // number never lags behind the other figures that show it (e.g. the "Why X%?" button).
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (done) return;
    const go = () => {
      setRolling(true);
      setShown(value);
    };
    const raf = requestAnimationFrame(go);
    // Background tabs get no animation frames; a timer still lands the value.
    const t = window.setTimeout(go, 120);
    const end = window.setTimeout(() => setDone(true), 700);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.clearTimeout(end);
    };
  }, [value, done]);
  if (done) {
    return (
      <span key={value} className={`inline-flex align-top ${s.xfade} ${className}`}>
        {value}
      </span>
    );
  }
  const chars = Array.from(shown);
  let digit = 0;
  return (
    <span className={`inline-flex align-top ${className}`}>
      <span className="sr-only">{value}</span>
      {chars.map((c, i) => {
        if (!/\d/.test(c)) {
          return (
            <span key={`${i}-${c}`} aria-hidden="true" className="inline-block h-[1lh] whitespace-pre">
              {c}
            </span>
          );
        }
        const d = Number(c);
        const idx = digit++;
        return (
          <span key={`d${i}`} aria-hidden="true" className="relative inline-block h-[1lh] overflow-hidden">
            <span className="invisible">0</span>
            <span
              className={`${s.digitCol} ${rolling ? "" : "opacity-0"} absolute inset-x-0 top-0 flex flex-col`}
              style={
                {
                  transform: `translateY(${-d * 10}%)`,
                  "--i": idx,
                } as CSSProperties
              }
            >
              {"0123456789".split("").map((n) => (
                <span key={n} className="block h-[1lh] text-center">
                  {n}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * Round headline levels ("$70 before $58?") that hold still while the mark wiggles: computed
 * once, then re-computed only when the mark gets within 1 % of either level.
 */
export function useAnchoredLevels(mark: number | undefined): Levels | undefined {
  const [held, setHeld] = useState<Levels | undefined>(undefined);
  if (mark && mark > 0) {
    const stale = !held || mark >= held.upper * 0.99 || mark <= held.lower * 1.01;
    if (stale) {
      const next = headlineLevels(mark);
      if (!held || next.upper !== held.upper || next.lower !== held.lower) setHeld(next);
    }
  }
  return held;
}
