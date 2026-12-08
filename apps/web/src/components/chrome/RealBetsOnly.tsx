"use client";

import type { ReactNode } from "react";
import { useRealBetsExist } from "@/lib/hooks/use-real-bets-exist";

/**
 * Renders its children only once a real mainnet bet exists (user fix #7), for links to /proof and
 * /leaderboard in server-rendered chrome (footer, 404 pages). Client components can call
 * useRealBetsExist() directly. The routes themselves stay reachable by URL.
 */
export function RealBetsOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return useRealBetsExist() ? children : fallback;
}
