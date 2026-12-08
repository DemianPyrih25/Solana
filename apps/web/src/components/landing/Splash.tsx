"use client";

import { useEffect, useState } from "react";
import { Grain } from "../ui/Grain";
import s from "./landing.module.css";

/** Only the first home render of a page load shows the splash (not client-side returns). */
let shown = false;
const DARK_DISC = { u_dark: 1 };

/**
 * M0 Splash (JpCgW): phones only, over the first paint until Phoenix answers — the mark shader
 * full-screen, "Before" (Newsreader 44), "Call the price before it moves." (Inter 15), "Connecting
 * to Phoenix…" over a shimmer line, and the overline footnote. Fades out (420 ms) once `ready`, after a
 * short minimum so it never just flickers; hides itself after 2.6 s regardless.
 */
export function Splash({ ready }: { ready: boolean }) {
  const [state, setState] = useState<"on" | "out" | "gone">(() => (shown ? "gone" : "on"));
  const [minDone, setMinDone] = useState(false);
  useEffect(() => {
    shown = true;
    const t = window.setTimeout(() => setMinDone(true), 700);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (state !== "on" || !ready || !minDone) return;
    const raf = requestAnimationFrame(() => setState("out"));
    return () => cancelAnimationFrame(raf);
  }, [state, ready, minDone]);
  // Never rely on animationend alone (reduced motion, background tabs, a CSS rule that doesn't run):
  // once fading, unmount after the fade; and never cover the page for more than ~3 s in total.
  useEffect(() => {
    if (state === "gone") return;
    const t = window.setTimeout(() => setState("gone"), state === "out" ? 480 : 3100);
    return () => window.clearTimeout(t);
  }, [state]);
  if (state === "gone") return null;

  return (
    <div
      role="status"
      aria-label="Connecting to Phoenix"
      className={`fixed inset-0 z-[70] flex flex-col bg-canvas md:hidden ${state === "out" ? s.splashOut : s.splashAuto}`}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setState("gone");
      }}
    >
      {/* Dark theme: the mark keeps the mockup's dark ink disc (u_dark), not a paper-coloured one.
          Held on the mockup's own frame (t = 0: the clay ring just out of the disc, the sage one not
          yet sent) for the second or two it is up; the loader line carries the motion. Up to 2× DPR
          so the disc edge stays crisp on phones. */}
      <Grain fill="mSplash.screen" layer darkUniforms={DARK_DISC} paused stillTime={0} maxDpr={2} />
      <div className="flex-1" />
      <div className="flex flex-col items-center gap-2.5 px-6">
        <p className="font-serif text-[44px] leading-[53px] tracking-[-0.5px] text-ink">Before</p>
        <p className="text-[15px] leading-[19px] text-ink-2">
          Call the price before it moves.
        </p>
      </div>
      <div className="flex flex-col items-center gap-3 px-6 pt-12">
        <p className="text-[14px] leading-[17px] text-ink-2">Connecting to Phoenix…</p>
        <Grain
          fill="mSplash.shimmerLoadingLine"
          stillTime={0}
          maxDpr={2}
          className="h-1 w-[180px] rounded-[3px] outline outline-1 -outline-offset-1 outline-line"
        />
      </div>
      <div className="flex flex-col items-center px-6 pb-10 pt-14">
        <p className="text-[11px] font-semibold uppercase leading-[14px] tracking-[0.08em] text-ink-2">Solana · Phoenix mark prices</p>
      </div>
    </div>
  );
}
