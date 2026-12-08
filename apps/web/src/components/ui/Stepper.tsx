import { Check } from "./icons";

export const ONBOARDING_STEPS = ["Connect", "Profile", "Fund", "Ready"] as const;

/**
 * Onboarding Stepper (design.pen x92xp6): four numbered 22 px dots joined by 1 px links, 14 px
 * gaps, labels Inter 13/500. Done = ink dot with an on-ink check; current = paper dot with an
 * ink ring and ink number/label; upcoming = canvas dot with a line-2 ring, ink-3 number/label.
 * Links up to the current step are ink, the rest line-2. 800 px wide on desktop (fills its box).
 */
export function Stepper({
  current,
  steps = ONBOARDING_STEPS,
  className = "",
}: {
  /** 0-based index of the current step; `steps.length` = all done. */
  current: number;
  steps?: readonly string[];
  className?: string;
}) {
  return (
    <ol className={`flex w-full items-center gap-[14px] ${className}`} aria-label="Sign-up steps">
      {steps.map((label, i) => {
        const state = i < current ? "done" : i === current ? "current" : "upcoming";
        return (
          <li key={label} className={`flex items-center gap-[14px] ${i < steps.length - 1 ? "flex-auto" : ""}`} aria-current={state === "current" ? "step" : undefined}>
            <span className="flex shrink-0 items-center gap-2">
              <span
                className={`inline-flex size-[22px] items-center justify-center rounded-full border text-[12px] leading-[15px] tabular-nums ${
                  state === "done"
                    ? "border-ink bg-ink text-on-ink"
                    : state === "current"
                      ? "border-ink bg-card text-ink"
                      : "border-line-2 bg-canvas text-ink-3"
                }`}
              >
                {state === "done" ? <Check size={12} strokeWidth={2.25} /> : i + 1}
              </span>
              <span className={`text-[13px] font-medium leading-4 ${state === "upcoming" ? "text-ink-3" : state === "done" ? "text-ink-2" : "text-ink"}`}>
                {label}
                <span className="sr-only">{state === "done" ? " (done)" : state === "current" ? " (current step)" : ""}</span>
              </span>
            </span>
            {i < steps.length - 1 ? <span aria-hidden="true" className={`h-px min-w-6 flex-1 ${i < current ? "bg-ink" : "bg-line-2"}`} /> : null}
          </li>
        );
      })}
    </ol>
  );
}
