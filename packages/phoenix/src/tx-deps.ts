/**
 * One-call wiring of the composer's dependencies from env (./tx-config.ts): Phoenix builder
 * client, Solana RPC (Helius → OrbitFlare → public mainnet) and the lazy Rise adapter.
 * Server-side only (reads process.env); creates no keys.
 */
import type { BetTxDeps } from "./bet-tx";
import { LookupTableCache } from "./bet-tx";
import type { FetchLike } from "./http";
import { createPhoenixIxClient } from "./ix-client";
import { createRiseAdapter } from "./rise-adapter";
import { createSolanaRpc } from "./rpc";
import { readTxConfig, type PhoenixTxConfig } from "./tx-config";

export interface TxDepsOptions {
  config?: PhoenixTxConfig;
  env?: Record<string, string | undefined>;
  fetch?: FetchLike;
}

export function createTxDeps(options: TxDepsOptions = {}): BetTxDeps {
  const config = options.config ?? readTxConfig(options.env);
  const f = options.fetch ? { fetch: options.fetch } : {};
  return {
    config,
    ix: createPhoenixIxClient({ baseUrl: config.phoenixApiBase, ...f }),
    rpc: createSolanaRpc({ url: config.rpcUrl, ...f }),
    rise: createRiseAdapter({ apiUrl: config.phoenixApiBase, ...(config.rpcSource === "public" ? {} : { rpcUrl: config.rpcUrl }) }),
    lookupTableCache: new LookupTableCache(),
  };
}
