/**
 * Env-driven configuration for transaction building (PLAN §7.3, D4). Every value has a local
 * default except the Flight builder authority, which only the operator can provide (it comes
 * from Flight registration, PLAN §8.1). Missing it is a clear {@link TxConfigError}, never a
 * silent fallback.
 *
 *   FLIGHT_BUILDER_AUTHORITY   public key of our Flight builder (required to BUILD bets/cash-outs)
 *   BEFORE_OPEN_PATH           A (default) | B | C — PLAN D4, chosen by Phase 0 test T1
 *   BEFORE_ALT_ADDRESS         our address lookup table (optional; without it bets may not fit, see §7.3)
 *   HELIUS_RPC_URL             primary RPC (enables getPriorityFeeEstimate)
 *   ORBITFLARE_RPC_URL         read fallback
 *   SOLANA_RPC_URL             explicit override for reads/simulation
 *   BEFORE_CU_LIMIT            default 350000
 *   BEFORE_CU_PRICE_MICROLAMPORTS  fallback priority fee when Helius is unavailable (default 50000)
 *   PHOENIX_API_BASE           Phoenix REST base (default https://perp-api.phoenix.trade)
 */
import { PHOENIX_API_BASE } from "./client";
import { PUBLIC_MAINNET_RPC } from "./rpc";

/** PLAN D4. A = one REST tx from zero balance; B = Rise client flow + Flight wrap; C = separate funding tx. */
export type OpenPath = "A" | "B" | "C";

/** Draft observation ~277k CU (PLAN §7.3 step 1); re-measured in T1 / the live test. */
export const DEFAULT_CU_LIMIT = 350_000;
/** Fallback µlamports/CU when no Helius estimate: 50k × 350k CU = 17,500 lamports ≈ $0.001. */
export const DEFAULT_CU_PRICE_MICROLAMPORTS = 50_000n;
/** Never pay more than this per CU, whatever an estimator says (2M × 350k = 0.0007 SOL). */
export const MAX_CU_PRICE_MICROLAMPORTS = 2_000_000n;
/** Solana packet limit for one serialized transaction. */
export const TX_SIZE_LIMIT = 1232;
/** Our budget (PLAN §7.3): leaves room for wallet-injected instructions (Phantom Lighthouse). */
export const TX_SIZE_BUDGET = 1100;

export class TxConfigError extends Error {
  override readonly name = "TxConfigError";
  constructor(
    message: string,
    /** Env var the operator must set. */
    readonly envVar: string,
  ) {
    super(message);
  }
}

export interface PhoenixTxConfig {
  /** Undefined until the operator registers the Flight builder; {@link requireBuilderAuthority} throws then. */
  flightBuilderAuthority: string | undefined;
  openPath: OpenPath;
  altAddress: string | undefined;
  /** RPC used for blockhash, simulation and ALT reads. */
  rpcUrl: string;
  rpcSource: "explicit" | "helius" | "orbitflare" | "public";
  computeUnitLimit: number;
  fallbackCuPriceMicroLamports: bigint;
  phoenixApiBase: string;
}

const PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

type Env = Record<string, string | undefined>;

const clean = (v: string | undefined) => (v === undefined || v.trim() === "" ? undefined : v.trim());

export function readTxConfig(env: Env = (globalThis as { process?: { env: Env } }).process?.env ?? {}): PhoenixTxConfig {
  const builder = clean(env.FLIGHT_BUILDER_AUTHORITY);
  if (builder !== undefined && !PUBKEY.test(builder)) {
    throw new TxConfigError("FLIGHT_BUILDER_AUTHORITY must be a base58 public key (never a secret key).", "FLIGHT_BUILDER_AUTHORITY");
  }
  const alt = clean(env.BEFORE_ALT_ADDRESS);
  if (alt !== undefined && !PUBKEY.test(alt)) {
    throw new TxConfigError("BEFORE_ALT_ADDRESS must be a base58 address.", "BEFORE_ALT_ADDRESS");
  }
  const pathRaw = (clean(env.BEFORE_OPEN_PATH) ?? "A").toUpperCase();
  if (pathRaw !== "A" && pathRaw !== "B" && pathRaw !== "C") {
    throw new TxConfigError(`BEFORE_OPEN_PATH must be A, B or C (got "${pathRaw}").`, "BEFORE_OPEN_PATH");
  }
  const explicit = clean(env.SOLANA_RPC_URL);
  const helius = clean(env.HELIUS_RPC_URL);
  const orbit = clean(env.ORBITFLARE_RPC_URL);
  const [rpcUrl, rpcSource] = explicit
    ? ([explicit, "explicit"] as const)
    : helius
      ? ([helius, "helius"] as const)
      : orbit
        ? ([orbit, "orbitflare"] as const)
        : ([PUBLIC_MAINNET_RPC, "public"] as const);

  const cuLimit = clean(env.BEFORE_CU_LIMIT) === undefined ? DEFAULT_CU_LIMIT : Number(env.BEFORE_CU_LIMIT);
  if (!Number.isSafeInteger(cuLimit) || cuLimit < 50_000 || cuLimit > 1_400_000) {
    throw new TxConfigError("BEFORE_CU_LIMIT must be an integer in [50000, 1400000].", "BEFORE_CU_LIMIT");
  }
  const priceRaw = clean(env.BEFORE_CU_PRICE_MICROLAMPORTS);
  let price = DEFAULT_CU_PRICE_MICROLAMPORTS;
  if (priceRaw !== undefined) {
    if (!/^\d+$/.test(priceRaw)) throw new TxConfigError("BEFORE_CU_PRICE_MICROLAMPORTS must be a non-negative integer.", "BEFORE_CU_PRICE_MICROLAMPORTS");
    price = BigInt(priceRaw);
    if (price > MAX_CU_PRICE_MICROLAMPORTS) price = MAX_CU_PRICE_MICROLAMPORTS;
  }
  return {
    flightBuilderAuthority: builder,
    openPath: pathRaw,
    altAddress: alt,
    rpcUrl,
    rpcSource,
    computeUnitLimit: cuLimit,
    fallbackCuPriceMicroLamports: price,
    phoenixApiBase: clean(env.PHOENIX_API_BASE) ?? PHOENIX_API_BASE,
  };
}

/** The builder authority, or a clear error telling the operator what is missing. */
export function requireBuilderAuthority(config: Pick<PhoenixTxConfig, "flightBuilderAuthority">): string {
  if (config.flightBuilderAuthority === undefined) {
    throw new TxConfigError(
      "Bets can't be built yet: FLIGHT_BUILDER_AUTHORITY is not set. Register the Flight builder at flight.phoenix.trade (tools/README.md, Phase 0 step 1) and put its PUBLIC key in .env.local.",
      "FLIGHT_BUILDER_AUTHORITY",
    );
  }
  return config.flightBuilderAuthority;
}
