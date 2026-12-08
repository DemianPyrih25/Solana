"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Grain } from "../ui/Grain";
import s from "./landing.module.css";
import { RevealSection, Rv } from "./motion";

const noop = () => () => {};

/** Solflare's universal link that opens this site inside the Solflare in-app browser. */
function useSolflareLink(): string {
  const origin = useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "",
  );
  if (!origin) return "https://solflare.com/";
  return `https://solflare.com/ul/v1/browse/${encodeURIComponent(`${origin}/markets`)}?ref=${encodeURIComponent(origin)}`;
}

/**
 * 01 Home — Closing (Uk9J2 / dark RTZV0): 720 px of the live contour field under a radial canvas
 * shade (ellipse 45 % × 40 %, canvas 95 % → 0), the 84 px two-line title and two buttons.
 */
export function Closing() {
  const solflare = useSolflareLink();
  return (
    <RevealSection
      aria-labelledby="closing-title"
      className={`relative isolate flex min-h-[560px] flex-col items-center justify-center gap-9 overflow-hidden px-5 py-24 md:h-[720px] ${s.darkRules}`}
    >
      <Grain fill="home.closingField" layer />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-[1]"
        style={{
          background: "radial-gradient(ellipse 45% 40% at 50% 50%, color-mix(in srgb, var(--c-canvas) 95%, transparent) 0%, transparent 100%)",
        }}
      />
      <Rv i={0} as="h2" id="closing-title" className="t-display-2 text-center text-ink">
        <span className="block">The price is already moving.</span>
        <span className="block">
          Call it <span className="before-word">before</span> it does.
        </span>
      </Rv>
      <Rv i={1} className="flex flex-wrap items-center justify-center gap-4">
        <Link href="/markets" className="btn btn-primary btn-lg">
          Place your first bet
        </Link>
        <a href={solflare} className="btn btn-lg border border-ink bg-glass-2 font-normal text-ink hover:bg-glass">
          Open in Solflare
        </a>
      </Rv>
    </RevealSection>
  );
}
