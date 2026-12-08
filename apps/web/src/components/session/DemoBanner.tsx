"use client";

import { REAL_BETS } from "@/lib/session/real-bets";
import { useSession } from "@/lib/session/SessionProvider";

/**
 * Thin top banner while demo mode is on (user fix #5): "Demo mode · no real money · Connect wallet
 * for real bets", with the Connect action and an exit link. Mounted once in the root layout. While real
 * bets are off (NEXT_PUBLIC_REAL_BETS) it says "Real bets coming soon" (the action opens that message).
 * In a restricted region the connect action is replaced by a plain note (real bets unavailable).
 */
export function DemoBanner() {
  const session = useSession();
  if (session.kind !== "demo") return null;
  return (
    <div role="status" className="border-b border-line bg-ink-a1 text-ink">
      <div className="page flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-[13px] leading-[1.35]">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-down" />
        <p className="min-w-0 flex-1">
          <strong className="font-medium">Demo mode</strong>
          <span className="text-ink-2"> · no real money · </span>
          {session.realAvailable ? (
            <button type="button" className="font-medium underline underline-offset-4 hover:text-ink-2" onClick={() => void session.connectWallet()}>
              {REAL_BETS ? "Connect wallet for real bets" : "Real bets coming soon"}
            </button>
          ) : (
            <span className="text-ink-2">real bets aren&apos;t available in your region</span>
          )}
        </p>
        <button type="button" className="text-ink-2 underline-offset-4 hover:text-ink hover:underline" onClick={() => session.endDemo()}>
          Exit demo
        </button>
      </div>
    </div>
  );
}
