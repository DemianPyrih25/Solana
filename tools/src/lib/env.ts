/**
 * Environment for operator tools. Values come from the root `.env.local` (loaded by
 * `pnpm --filter @before/tools tool …` via `tsx --env-file-if-exists`). Never log secrets:
 * RPC URLs carry API keys, so they are printed redacted.
 */

export const PHOENIX_API_URL = "https://perp-api.phoenix.trade";

export interface ToolEnv {
  /** Helius RPC (primary). Required for anything that reads chain state or sends. */
  readonly rpcUrl?: string;
  /** OrbitFlare RPC (read fallback). */
  readonly fallbackRpcUrl?: string;
  /** Public key of our Flight builder authority. */
  readonly builderAuthority?: string;
  /** Path to a solana-cli keypair JSON of a TEST wallet (live runs only). Never a production key. */
  readonly keypairPath?: string;
  /** Our address lookup table, once `create-alt.ts --live` has created it. */
  readonly altAddress?: string;
}

function clean(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v ? v : undefined;
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): ToolEnv {
  const env: {
    rpcUrl?: string;
    fallbackRpcUrl?: string;
    builderAuthority?: string;
    keypairPath?: string;
    altAddress?: string;
  } = {};
  const rpcUrl = clean(source.HELIUS_RPC_URL);
  const fallbackRpcUrl = clean(source.ORBITFLARE_RPC_URL);
  const builderAuthority = clean(source.FLIGHT_BUILDER_AUTHORITY);
  const keypairPath = clean(source.BEFORE_SPIKE_KEYPAIR);
  const altAddress = clean(source.BEFORE_ALT_ADDRESS);
  if (rpcUrl) env.rpcUrl = rpcUrl;
  if (fallbackRpcUrl) env.fallbackRpcUrl = fallbackRpcUrl;
  if (builderAuthority) env.builderAuthority = builderAuthority;
  if (keypairPath) env.keypairPath = keypairPath;
  if (altAddress) env.altAddress = altAddress;
  return env;
}

/** Hide query-string API keys and path tokens: `https://host/…?api-key=***`. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) u.searchParams.set(key, "***");
    const path = u.pathname.length > 1 ? "/…" : "/";
    return `${u.protocol}//${u.host}${path}${u.search}`;
  } catch {
    return "<unparseable url>";
  }
}

export class MissingEnvError extends Error {
  constructor(readonly names: readonly string[], purpose: string) {
    super(`${purpose} needs ${names.join(", ")} in .env.local (see tools/README.md).`);
    this.name = "MissingEnvError";
  }
}

/** Return the env with the given keys present, or throw a readable error naming the missing variables. */
export function requireEnv<K extends keyof ToolEnv>(
  env: ToolEnv,
  keys: readonly K[],
  purpose: string,
): ToolEnv & Required<Pick<ToolEnv, K>> {
  const names: Record<keyof ToolEnv, string> = {
    rpcUrl: "HELIUS_RPC_URL",
    fallbackRpcUrl: "ORBITFLARE_RPC_URL",
    builderAuthority: "FLIGHT_BUILDER_AUTHORITY",
    keypairPath: "BEFORE_SPIKE_KEYPAIR",
    altAddress: "BEFORE_ALT_ADDRESS",
  };
  const missing = keys.filter((k) => env[k] === undefined).map((k) => names[k]);
  if (missing.length > 0) throw new MissingEnvError(missing, purpose);
  return env as ToolEnv & Required<Pick<ToolEnv, K>>;
}
