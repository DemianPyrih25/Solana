"use client";

import Link from "next/link";
import { useGeo } from "@/lib/geo/GeoProvider";
import { useRealBetsExist } from "@/lib/hooks/use-real-bets-exist";
import { useSession } from "@/lib/session/SessionProvider";
import { Info } from "../ui/icons";

/**
 * D12: visitors from restricted regions (US, CA, UK, sanctioned; VPN/Tor) get simulation mode:
 * live quotes and a simulated bet, never a transaction. Phoenix ToS §2.8 allows read-only access.
 */
export function SimulationBanner() {
  const { simulation, country } = useGeo();
  const session = useSession();
  const realBets = useRealBetsExist();
  // Demo mode has its own banner (which already says real bets aren't available here).
  if (!simulation || session.kind === "demo") return null;
  return (
    <div role="status" className="border-b border-line bg-down-soft text-ink">
      <div className="page flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[13px]">
        <Info size={14} className="text-down" />
        <strong className="font-medium">Simulation mode.</strong>
        <span className="text-ink-2">
          Before isn&apos;t available {country ? `in your region (${country})` : "in your region"}. Quotes are live; bets are simulated
          and place no real order.
        </span>
        {realBets ? (
          <Link href="/proof" className="ml-auto underline underline-offset-4">
            See real bets on mainnet
          </Link>
        ) : null}
      </div>
    </div>
  );
}
