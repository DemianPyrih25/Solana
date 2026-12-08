"use client";

import { useCallback, useState } from "react";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { Logo } from "../../ui/Logo";
import { Spinner } from "../../wallet/wallet-icons";
import { FundStep } from "./FundStep";
import { ProfileStep } from "./ProfileStep";
import { ReadyStep } from "./ReadyStep";
import { SignUpStep } from "./SignUpStep";

const PLAN_KEY = "before-onboarding-plan";
const PATHS = [
  "/start",
  "/start?step=profile",
  "/start?step=fund",
  "/start?step=ready",
] as const;

function readPlan(): number | null {
  try {
    const v = Number(window.sessionStorage.getItem(PLAN_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/**
 * /start — sign-up in four steps (design.pen 03a Connect, 03b Profile, 03c Fund, 03d Ready; M2).
 * Steps after Connect need a connected wallet: without one (after the silent reconnect has had
 * its chance) the screen falls back to Connect. The URL follows the step (replaceState), so a
 * reload stays put; browser Back leaves the flow. `preview` (dev only, ?preview=1) lifts the gate
 * so the later steps can be checked visually without connecting a wallet.
 */
export function StartScreen({
  initialStep = 0,
  preview = false,
}: {
  initialStep?: number;
  preview?: boolean;
}) {
  const wallet = useWallet();
  const [step, setStep] = useState(initialStep);
  // A planned amount survives a reload of the Ready step (session only).
  const [planned, setPlanned] = useState<number | null>(() => (typeof window === "undefined" ? null : readPlan()));
  const connected = wallet.status === "connected" && wallet.account !== null;

  const go = useCallback((n: number) => {
    setStep(n);
    window.history.replaceState(null, "", PATHS[n] ?? "/start");
    window.scrollTo({ top: 0 });
  }, []);

  if (step > 0 && !connected && !preview) {
    if (wallet.restoring || wallet.status === "connecting") {
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas">
          <Logo href={null} />
          <p
            className="flex items-center gap-2 text-[14px] text-ink-2"
            role="status"
          >
            <Spinner size={14} /> Reconnecting your wallet…
          </p>
        </div>
      );
    }
    return <SignUpStep onDone={() => go(1)} />;
  }

  if (step === 0) return <SignUpStep onDone={() => go(1)} />;
  if (step === 1)
    return <ProfileStep onBack={() => go(0)} onDone={() => go(2)} />;
  if (step === 2)
    return (
      <FundStep
        onBack={() => go(1)}
        onDone={(amount) => {
          setPlanned(amount);
          try {
            if (amount) window.sessionStorage.setItem(PLAN_KEY, String(amount));
            else window.sessionStorage.removeItem(PLAN_KEY);
          } catch {
            /* private mode */
          }
          go(3);
        }}
      />
    );
  return <ReadyStep planned={planned} />;
}
