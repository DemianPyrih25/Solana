"use client";

import { pct } from "@/lib/format";
import { WhyChanceTrigger, type WhyChanceTriggerProps } from "../why/WhyChanceTrigger";

/**
 * A quiet "Why?" text link that opens the "Why X%?" explainer (DESIGN-PORT §9) where a chance is
 * shown but the mockup has no room for the 44 px WhyChanceButton (07 live card, 12 "Bet again").
 */
export function WhyLink({ text = "Why?", className = "", ...props }: Omit<WhyChanceTriggerProps, "children" | "label" | "className"> & { text?: string; className?: string }) {
  return (
    <WhyChanceTrigger {...props}>
      {(open) => (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`Why ${pct(props.quote?.chance ?? props.chance)}?`}
          onClick={open}
          className={`rounded-xs text-[12px] font-medium leading-[15px] text-ink-2 underline decoration-line-2 underline-offset-2 hover:text-ink hover:decoration-ink ${className}`}
        >
          {text}
        </button>
      )}
    </WhyChanceTrigger>
  );
}
