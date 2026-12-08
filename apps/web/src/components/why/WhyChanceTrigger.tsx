"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { pct } from "@/lib/format";
import type { Levels } from "@/lib/levels";
import { WhyChanceButton } from "../ui/WhyChanceButton";
import { WhyExplainer, type WhyBet } from "./WhyExplainer";

export interface WhyChanceTriggerProps extends WhyBet {
  /** The chance the opener shows (0–1); the explainer's own numbers come from /api/quote. */
  readonly chance: number;
  /** Button text override, e.g. "Why 53.7% now?". */
  readonly label?: string;
  readonly className?: string;
  /** See WhyExplainer: take tried prices back to the bet, or make the CTA a link. */
  readonly onUsePrices?: (levels: Levels) => void;
  readonly ctaHref?: string;
  readonly ctaLabel?: string;
  /** Custom trigger (e.g. the 05 ticket's paths tile or the M4 strip). Receives the opener. */
  readonly children?: (open: (e?: MouseEvent) => void) => ReactNode;
}

/**
 * Drop-in "Why X%?" entry point (DESIGN-PORT §9): renders the WhyChanceButton (r5nXy) — or a custom
 * trigger — and the explainer it opens (17 Why modal ≥ md, M11 sheet below).
 *
 *   <WhyChanceTrigger symbol="SOL" direction="up" upper={70} lower={58} stake={10} chance={q.chance} quote={q} />
 *   <WhyChanceTrigger {...bet} chance={c} mark={bet.mark} tick={tick} />   // chance worked out at the opener's own mark
 *   <WhyChanceTrigger {...bet}>{(open) => <button onClick={open}>Why 31.9%?</button>}</WhyChanceTrigger>
 */
export function WhyChanceTrigger({ chance, label, className, children, onUsePrices, ctaHref, ctaLabel, ...bet }: WhyChanceTriggerProps) {
  // The number on the button when it was pressed: the explainer explains exactly it, and the button
  // holds it while the explainer is open (the live chance moves on behind it, e.g. above the M11 sheet).
  const [held, setHeld] = useState<number | null>(null);
  const open = held !== null;
  // With `mark`, the opener's chance is b / (a + b) at that mark and the explainer explains exactly it.
  const live = bet.mark !== undefined ? chance : (bet.quote?.chance ?? chance);
  const shown = held ?? live;
  const openIt = (e?: MouseEvent) => {
    // Triggers can sit inside a card link: never navigate.
    e?.preventDefault();
    e?.stopPropagation();
    setHeld(Number.isFinite(live) ? live : Number.NaN);
  };
  return (
    <>
      {children ? (
        children(openIt)
      ) : (
        <WhyChanceButton chance={shown} {...(label ? { label: held !== null && Number.isFinite(held) ? label.replace(pct(live), pct(held)) : label } : {})} {...(className ? { className } : {})} aria-expanded={open} onClick={openIt} />
      )}
      <WhyExplainer
        {...bet}
        chance={shown}
        open={open}
        onClose={() => setHeld(null)}
        // A replay at the live price re-explains a new number: the held button follows the title.
        onExplained={(c) => {
          if (c !== null && Number.isFinite(c)) setHeld((h) => (h === null ? h : c));
        }}
        {...(onUsePrices ? { onUsePrices } : {})}
        {...(ctaHref ? { ctaHref } : {})}
        {...(ctaLabel ? { ctaLabel } : {})}
      />
    </>
  );
}
