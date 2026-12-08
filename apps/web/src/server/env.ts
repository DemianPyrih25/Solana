/**
 * Typed access to server env vars. Read at call time (not import time) so tests can inject values.
 * Secrets come from the root .env.local (see /.env.example); nothing here is exposed to the client.
 */
import { realBetsFrom } from "@/lib/session/real-bets";

export type EnvSource = Readonly<Record<string, string | undefined>>;

export interface ServerEnv {
  /**
   * NEXT_PUBLIC_REAL_BETS on ("1" | "true" | "yes" | "on"): the real-bet routes may run. Off (the
   * default) they answer 503 REAL_BETS_DISABLED whatever the database (db-mode.ts `requireDatabase`).
   */
  realBets: boolean;
  /** Operator wallets allowed to use canary mode (D13). */
  canaryWallets: ReadonlySet<string>;
  /** Shared secret for GET /api/cron/reconcile. Undefined when not configured. */
  cronSecret: string | undefined;
  /** Phoenix REST base URL. */
  phoenixApiBase: string;
  /** NODE_ENV === "production" (includes a local `next start`). */
  isProduction: boolean;
  /** Dev/testing override for the visitor country (ISO alpha-2), e.g. "US" to try simulation mode. Ignored in production. */
  geoOverrideCountry: string | undefined;
  /** Whether a request with no geo headers is allowed. Default: true outside production, false in production. */
  geoAllowUnknown: boolean;
  /**
   * Which platform geo headers to trust (GEO_HEADER_SOURCE=vercel|cloudflare|any). Only the edge in
   * front of the app can set them honestly; any other one is whatever the client sent. Default:
   * "vercel" when running on Vercel (VERCEL=1), else "any" (local dev).
   */
  geoHeaderSource: "vercel" | "cloudflare" | "any";
  /**
   * Solana RPC for blockhash, simulation, send and confirmation (PLAN §7.1): HELIUS_RPC_URL, else
   * SOLANA_RPC_URL, else ORBITFLARE_RPC_URL, else the public mainnet endpoint (reads/simulation only;
   * rate-limited, fine for local dev).
   */
  rpcUrl: string;
  rpcSource: "helius" | "custom" | "orbitflare" | "public";
  /** Our Flight builder authority (public key). Required to build bet transactions (PLAN §4.6). */
  flightBuilderAuthority: string | undefined;
  /** FLIGHT_ONBOARDING=1: try Flight onboarding (Before pays) before API onboarding (PLAN §5.2 F2). */
  flightOnboarding: boolean;
  /** Our address lookup table (tools `alt --live`), used to compress bet transactions (PLAN §7.3). */
  altAddress: string | undefined;
  /** One-signature path chosen in Phase 0 (D4): A = deposit in the bet tx; C = separate funding tx. */
  betPath: "A" | "C";
  /** REST side spelling ("buy"/"sell" per the OpenAPI examples, or "bid"/"ask"); Phase 0 T2 records which works. */
  sideStyle: "buysell" | "bidask";
  /** Version of the attestation text users sign (PLAN §5.2 F1). Bumping it asks everyone to re-attest. */
  attestVersion: string;
  /** Fallback priority fee in µlamports/CU when the RPC has no estimate (PLAN §7.3 step 2). */
  fallbackCuPriceMicroLamports: number;
}

export const PUBLIC_MAINNET_RPC = "https://api.mainnet-beta.solana.com";
export const DEFAULT_ATTEST_VERSION = "before-attest-v1";

export const DEFAULT_PHOENIX_API_BASE = "https://perp-api.phoenix.trade";

export function parseWalletList(raw: string | undefined): ReadonlySet<string> {
  return new Set(
    (raw ?? "")
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0),
  );
}

function parseBool(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

export function readServerEnv(src: EnvSource = process.env): ServerEnv {
  const isProduction = src["NODE_ENV"] === "production";
  const secret = src["CRON_SECRET"]?.trim();
  const override = src["GEO_OVERRIDE_COUNTRY"]?.trim().toUpperCase();
  return {
    realBets: realBetsFrom(src["NEXT_PUBLIC_REAL_BETS"]),
    canaryWallets: parseWalletList(src["CANARY_WALLETS"]),
    cronSecret: secret ? secret : undefined,
    phoenixApiBase: src["PHOENIX_API_BASE"]?.trim() || DEFAULT_PHOENIX_API_BASE,
    isProduction,
    // Never in production: one env var must not be able to switch off the geo block for everyone.
    geoOverrideCountry: override && !isProduction ? override : undefined,
    geoAllowUnknown: parseBool(src["GEO_ALLOW_UNKNOWN"]) ?? !isProduction,
    geoHeaderSource: readGeoHeaderSource(src),
    ...readRpc(src),
    flightBuilderAuthority: src["FLIGHT_BUILDER_AUTHORITY"]?.trim() || undefined,
    flightOnboarding: parseBool(src["FLIGHT_ONBOARDING"]) ?? false,
    altAddress: src["BEFORE_ALT_ADDRESS"]?.trim() || undefined,
    betPath: src["BET_PATH"]?.trim().toUpperCase() === "C" ? "C" : "A",
    sideStyle: src["PHOENIX_SIDE_STYLE"]?.trim().toLowerCase() === "bidask" ? "bidask" : "buysell",
    attestVersion: src["ATTEST_VERSION"]?.trim() || DEFAULT_ATTEST_VERSION,
    fallbackCuPriceMicroLamports: parsePositiveInt(src["FALLBACK_CU_PRICE"]) ?? 50_000,
  };
}

function readGeoHeaderSource(src: EnvSource): ServerEnv["geoHeaderSource"] {
  const v = src["GEO_HEADER_SOURCE"]?.trim().toLowerCase();
  if (v === "vercel" || v === "cloudflare" || v === "any") return v;
  return src["VERCEL"]?.trim() ? "vercel" : "any";
}

function parsePositiveInt(raw: string | undefined): number | undefined {
  const n = Number(raw?.trim());
  return raw !== undefined && raw.trim() !== "" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

function readRpc(src: EnvSource): Pick<ServerEnv, "rpcUrl" | "rpcSource"> {
  const pick = (k: string) => src[k]?.trim() || undefined;
  const helius = pick("HELIUS_RPC_URL");
  if (helius) return { rpcUrl: helius, rpcSource: "helius" };
  const custom = pick("SOLANA_RPC_URL");
  if (custom) return { rpcUrl: custom, rpcSource: "custom" };
  const orbit = pick("ORBITFLARE_RPC_URL");
  if (orbit) return { rpcUrl: orbit, rpcSource: "orbitflare" };
  return { rpcUrl: PUBLIC_MAINNET_RPC, rpcSource: "public" };
}
