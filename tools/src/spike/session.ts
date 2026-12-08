/**
 * Shared setup for spike commands: market data (reference values offline, live via read-only GETs)
 * and the live context (test keypair, RPC, Rise with Flight, our ALT).
 */
import { REFERENCE_MARKETS, type MarketParams } from "@before/core";
import { createPhoenixClient, toMarketParams, type MvpSymbol, type PhoenixClient as PhxReadClient } from "@before/phoenix";
import type { PhoenixClient as RiseClient } from "@ellipsis-labs/rise";
import { createSolanaRpc } from "@solana/kit";
import { readEnv, redactUrl, requireEnv } from "../lib/env";
import { loadKeypairSigner } from "../lib/keypair";
import { loadLookupTables, type LiveContext } from "../lib/live";
import { createRise } from "../lib/rise";
import { coreMarket, DRY_RUN_AUTHORITY } from "./order";
import type { SpikeOptions } from "./options";

/** Mark used offline when no --mark is given: the PLAN §4.8 reference mark. */
export const REFERENCE_MARK: Readonly<Record<MvpSymbol, number>> = { SOL: 62.03, ETH: 1436.9, BTC: 46_400 };

export interface MarketSnapshot {
  readonly market: MarketParams;
  readonly mark: number;
  readonly source: "reference" | "live";
}

export async function loadMarket(phx: PhxReadClient | undefined, symbol: MvpSymbol, markOverride?: number): Promise<MarketSnapshot> {
  if (phx === undefined) {
    return { market: REFERENCE_MARKETS[symbol], mark: markOverride ?? REFERENCE_MARK[symbol], source: "reference" };
  }
  const [config, mark] = await Promise.all([phx.getMarket(symbol), phx.getMarkPrice(symbol)]);
  const params = toMarketParams(config);
  if (params.status !== "active") throw new Error(`${symbol} market status is ${params.status}; not opening.`);
  return { market: coreMarket(params), mark: markOverride ?? mark, source: "live" };
}

export interface LiveSession {
  readonly ctx: LiveContext;
  readonly rise: RiseClient;
  readonly phx: PhxReadClient;
  readonly authority: string;
  readonly builderAuthority: string;
  readonly rpcUrl: string;
}

export async function openLiveSession(opts: SpikeOptions, purpose: string): Promise<LiveSession> {
  const env = requireEnv(readEnv(), ["keypairPath", "rpcUrl", "builderAuthority"], purpose);
  const signer = await loadKeypairSigner(env.keypairPath);
  const rpc = createSolanaRpc(env.rpcUrl);
  const lookupTables = await loadLookupTables(rpc, env.altAddress);
  console.log(`Test wallet ${signer.address} · RPC ${redactUrl(env.rpcUrl)} · builder ${env.builderAuthority}`);
  console.log(lookupTables === undefined ? "No BEFORE_ALT_ADDRESS: composing without an ALT." : `ALT ${env.altAddress}`);
  const { value: lamports } = await rpc.getBalance(signer.address).send();
  console.log(`Wallet SOL balance: ${Number(lamports) / 1e9}`);
  return {
    ctx: {
      rpc,
      rpcUrl: env.rpcUrl,
      signer,
      fallbackCuPrice: opts.cuPrice,
      ...(lookupTables === undefined ? {} : { lookupTables }),
    },
    rise: createRise({ rpcUrl: env.rpcUrl, builderAuthority: env.builderAuthority }),
    phx: createPhoenixClient(),
    authority: signer.address,
    builderAuthority: env.builderAuthority,
    rpcUrl: env.rpcUrl,
  };
}

/** Authority + builder shown in dry runs (never a secret; placeholders when unknown). */
export function dryRunIdentity(opts: SpikeOptions): { authority: string; builderAuthority: string } {
  const env = readEnv();
  return {
    authority: opts.authority ?? DRY_RUN_AUTHORITY,
    builderAuthority: env.builderAuthority ?? DRY_RUN_AUTHORITY,
  };
}

/** Read-only Phoenix client for dry runs with --fetch, otherwise undefined (fully offline). */
export function dryRunReader(opts: SpikeOptions): PhxReadClient | undefined {
  return opts.fetch ? createPhoenixClient() : undefined;
}
