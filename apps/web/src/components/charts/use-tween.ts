"use client";

import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";

/**
 * A number that eases towards `value` (ease-out, `ms` long) so read-outs count instead of jump.
 * Non-finite values and reduced motion pass straight through.
 */
export function useTweenedNumber(value: number, ms = 420): number {
  const reduce = usePrefersReducedMotion();
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);
  const shownRef = useRef(value);

  useEffect(() => {
    if (reduce || !Number.isFinite(value) || !Number.isFinite(shownRef.current)) {
      shownRef.current = value;
      const id = requestAnimationFrame(() => setShown(value));
      return () => cancelAnimationFrame(id);
    }
    fromRef.current = shownRef.current;
    const from = fromRef.current;
    if (from === value) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      // rAF timestamps can precede t0 (taken in the effect); clamp so the ease never runs backwards.
      const t = Math.min(1, Math.max(0, (now - t0) / ms));
      const e = 1 - (1 - t) ** 3;
      const v = from + (value - from) * e;
      shownRef.current = v;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, reduce]);

  return reduce || !Number.isFinite(value) ? value : shown;
}
