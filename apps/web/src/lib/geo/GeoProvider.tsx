"use client";

import { createContext, useContext, type ReactNode } from "react";
import { api, type Source } from "../api/client";
import { useResource } from "../hooks/use-resource";

interface GeoValue {
  readonly loading: boolean;
  readonly country: string | null;
  /** D12: restricted visitors get simulation mode (live quotes, no transaction). */
  readonly simulation: boolean;
  readonly source: Source | undefined;
}

const GeoContext = createContext<GeoValue>({ loading: true, country: null, simulation: false, source: undefined });

/**
 * Asks /api/geo once per visit. The UI hint only: every build/submit route enforces geo itself
 * (PLAN §7.4). If the check fails, we stay in simulation mode rather than offer real bets.
 */
export function GeoProvider({ children }: { children: ReactNode }) {
  const geo = useResource("geo", (signal) => api.geo({ signal }));
  const value: GeoValue = {
    loading: geo.loading,
    country: geo.data?.country ?? null,
    simulation: geo.error ? true : geo.data ? !geo.data.allowed : false,
    source: geo.source,
  };
  return <GeoContext.Provider value={value}>{children}</GeoContext.Provider>;
}

export const useGeo = () => useContext(GeoContext);
