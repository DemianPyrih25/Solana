"use client";

import type { BetView } from "@/lib/api/types";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { CashOutPopover, CashOutSheet } from "./CashOutPanel";
import type { CashOutState } from "./use-cash-out";

/**
 * Cash-out for screens without an anchor next to the button (e.g. the Markets open-bets strip):
 * the 09 "Cash out now?" popover centred over a light dim on desktop, the M8 sheet on phones.
 * Same props as before, so callers don't change.
 */
export function CashOutDialog({
  bet,
  state,
  onConfirm,
  onClose,
  onRetry,
  demo = false,
}: {
  bet: BetView | null;
  state: CashOutState;
  onConfirm: () => void;
  onClose: () => void;
  onRetry: () => void;
  /** Demo session's cash-out (no wallet, demo balance). */
  demo?: boolean;
}) {
  const desktop = useMediaQuery("(min-width: 768px)", true);
  if (state.step === "idle" || !bet) return null;
  const locked = state.step === "signing" || state.step === "sending";
  const props = { bet, state, onConfirm, onClose, onRetry, demo };
  if (!desktop) return <CashOutSheet {...props} />;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16161566] p-6" onClick={() => !locked && onClose()}>
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <CashOutPopover {...props} className="relative" caretStyle={{ display: "none" }} />
      </div>
    </div>
  );
}
