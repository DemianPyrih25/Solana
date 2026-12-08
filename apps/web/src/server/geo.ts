/**
 * Geo check (PLAN §3 D12, §5.2 F0, §11.2).
 *
 * Blocked: US, CA, UK and sanctioned territories (Cuba, Iran, North Korea, Syria, Russia,
 * Belarus, Crimea/Sevastopol and occupied regions of Ukraine), plus Tor exits (Cloudflare "T1").
 * Restricted visitors get simulation mode, never a transaction. VPN/proxy detection is not
 * chosen yet (UNVERIFIED in PLAN), so `vpn` is always "unchecked".
 *
 * Header sources: Vercel `x-vercel-ip-country` / `x-vercel-ip-country-region`, Cloudflare
 * `cf-ipcountry` / `cf-region-code`. With no header: allowed outside production (dev default),
 * blocked in production unless GEO_ALLOW_UNKNOWN=1.
 */
import type { ServerEnv } from "./env";

export const BLOCKED_COUNTRIES: Readonly<Record<string, string>> = Object.freeze({
  US: "United States",
  CA: "Canada",
  GB: "United Kingdom",
  CU: "Cuba",
  IR: "Iran",
  KP: "North Korea",
  SY: "Syria",
  RU: "Russia",
  BY: "Belarus",
  T1: "Tor network",
});

/** ISO 3166-2:UA subdivisions: Crimea, Sevastopol, Donetsk, Luhansk, Zaporizhzhia, Kherson. */
export const BLOCKED_UA_REGIONS: ReadonlySet<string> = new Set(["43", "40", "14", "09", "23", "65"]);

export type GeoSource = "vercel" | "cloudflare" | "override" | "none";

export interface GeoResult {
  country: string | null;
  region: string | null;
  allowed: boolean;
  /** "restricted" → show simulation mode + /proof. */
  mode: "live" | "simulation";
  reason: string | null;
  source: GeoSource;
  vpn: "unchecked";
}

function header(h: Headers, name: string): string | null {
  const v = h.get(name)?.trim();
  if (!v) return null;
  try {
    return decodeURIComponent(v);
  } catch {
    return null; // malformed %-escape: treat as unknown (blocked in production) instead of a 500
  }
}

/** Strips an optional "UA-" prefix: Vercel sends "43", some proxies send "UA-43". */
function normRegion(region: string | null, country: string | null): string | null {
  if (!region) return null;
  const r = region.toUpperCase();
  return country && r.startsWith(`${country}-`) ? r.slice(country.length + 1) : r;
}

export function evaluateGeo(
  headers: Headers,
  env: Pick<ServerEnv, "geoOverrideCountry" | "geoAllowUnknown"> & Partial<Pick<ServerEnv, "geoHeaderSource">>,
): GeoResult {
  // Only the platform in front of us sets its geo headers honestly; on Vercel a client-sent
  // `cf-ipcountry: DE` must not unblock a visitor whose own country Vercel could not resolve.
  const trust = env.geoHeaderSource ?? "any";
  let country: string | null = null;
  let region: string | null = null;
  let source: GeoSource;

  if (env.geoOverrideCountry) {
    country = env.geoOverrideCountry;
    source = "override";
  } else if (trust !== "cloudflare" && (country = header(headers, "x-vercel-ip-country"))) {
    region = header(headers, "x-vercel-ip-country-region");
    source = "vercel";
  } else if (trust !== "vercel" && (country = header(headers, "cf-ipcountry"))) {
    region = header(headers, "cf-region-code");
    source = "cloudflare";
  } else {
    source = "none";
  }

  country = country ? country.toUpperCase() : null;
  if (country === "XX") country = null; // Cloudflare: unknown
  region = normRegion(region, country);

  const result = (allowed: boolean, reason: string | null): GeoResult => ({
    country,
    region,
    allowed,
    mode: allowed ? "live" : "simulation",
    reason,
    source,
    vpn: "unchecked",
  });

  if (!country) {
    return env.geoAllowUnknown ? result(true, null) : result(false, "Your location could not be determined.");
  }
  const blocked = BLOCKED_COUNTRIES[country];
  if (blocked) return result(false, `Real bets are not available in ${blocked}.`);
  if (country === "UA" && region && BLOCKED_UA_REGIONS.has(region)) {
    return result(false, "Real bets are not available in this region.");
  }
  return result(true, null);
}
