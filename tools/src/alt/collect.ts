/**
 * Our address lookup table contents (PLAN §7.3 "Our ALT"): every account a bet / cash-out
 * transaction touches that does NOT depend on the user. Nothing is hard-coded: deployment
 * addresses come from Rise (PDA helpers, exported program ids) and the Phoenix exchange snapshot,
 * and optionally from REST builder output for two different sample wallets (intersection = the
 * user-independent accounts).
 */
import { createPhoenixClient, PHOENIX_PROGRAM_ADDRESS, type Authority, type PhoenixClient } from "@ellipsis-labs/rise";
import type { Address, Instruction } from "@solana/kit";
import { MVP_SYMBOLS } from "@before/phoenix";
import { PHOENIX_API_URL } from "../lib/env";
import { allowedPrograms } from "../lib/rise";
import { nonSignerAccounts } from "../lib/tx";

/** Max addresses in one ALT. */
export const ALT_MAX_ADDRESSES = 256;
/** Addresses per extend instruction (32 bytes each; keeps the extend tx well under 1,232 bytes). */
export const ALT_EXTEND_CHUNK = 20;

export interface LabeledAddress {
  readonly address: string;
  readonly label: string;
}

/** The subset of the Phoenix exchange snapshot we read (Rise `ExchangeSnapshotView`). */
export interface ExchangeSnapshotLike {
  readonly exchange: {
    readonly globalConfig: string;
    readonly canonicalMint: string;
    readonly usdcMint: string;
    readonly globalVault: string;
    readonly perpAssetMap: string;
    readonly globalTraderIndex: readonly string[];
    readonly activeTraderBuffer: readonly string[];
    readonly withdrawQueue: string;
  };
  readonly markets: readonly { readonly symbol: string; readonly marketPubkey: string; readonly splinePubkey: string }[];
}

export interface DerivedPdas {
  readonly logAuthority: string;
  readonly emberState: string;
  readonly emberVault: string;
  readonly flightGlobalState: string;
  readonly builderState: string;
  /** Builder fee-collector trader account (builder authority, pda 0, subaccount 0). */
  readonly builderTrader: string;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (!(Number.isInteger(size) && size > 0)) throw new RangeError("chunk size must be a positive integer");
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Dedupe (first label wins) and keep a stable order. */
export function dedupe(entries: readonly LabeledAddress[]): LabeledAddress[] {
  const seen = new Map<string, LabeledAddress>();
  for (const e of entries) if (!seen.has(e.address)) seen.set(e.address, e);
  return [...seen.values()];
}

/** Pure assembly of the ALT list from Rise programs, the snapshot, PDAs and the MVP markets. */
export function assembleAltAddresses(
  snapshot: ExchangeSnapshotLike,
  pdas: DerivedPdas,
  symbols: readonly string[] = MVP_SYMBOLS,
): LabeledAddress[] {
  const out: LabeledAddress[] = [...allowedPrograms()].map(([address, label]) => ({ address, label: `program ${label}` }));
  const x = snapshot.exchange;
  out.push(
    { address: x.globalConfig, label: "phoenix global config" },
    { address: x.perpAssetMap, label: "phoenix perp asset map" },
    { address: x.globalVault, label: "phoenix global vault" },
    { address: x.withdrawQueue, label: "phoenix withdraw queue" },
    { address: x.usdcMint, label: "USDC mint" },
    { address: x.canonicalMint, label: "Phoenix canonical (USD) mint" },
    ...x.globalTraderIndex.map((a, i) => ({ address: a, label: `global trader index ${i}` })),
    ...x.activeTraderBuffer.map((a, i) => ({ address: a, label: `active trader buffer ${i}` })),
    { address: pdas.logAuthority, label: "phoenix log authority" },
    { address: pdas.emberState, label: "ember state" },
    { address: pdas.emberVault, label: "ember vault" },
    { address: pdas.flightGlobalState, label: "flight global state" },
    { address: pdas.builderState, label: "flight builder state (ours)" },
    { address: pdas.builderTrader, label: "builder fee-collector trader (ours)" },
  );
  for (const symbol of symbols) {
    const m = snapshot.markets.find((mk) => mk.symbol === symbol);
    if (m === undefined) throw new Error(`Market ${symbol} missing from the exchange snapshot.`);
    out.push({ address: m.marketPubkey, label: `${symbol} market` }, { address: m.splinePubkey, label: `${symbol} spline collection` });
  }
  const list = dedupe(out);
  if (list.length > ALT_MAX_ADDRESSES) throw new Error(`ALT would hold ${list.length} > ${ALT_MAX_ADDRESSES} addresses.`);
  return list;
}

/**
 * Accounts present in the builder output for BOTH sample wallets (so not user-specific), minus
 * signers. Use two wallets that are both onboarded, e.g. two spike test wallets.
 */
export function userIndependentAccounts(a: readonly Instruction[], b: readonly Instruction[]): Address[] {
  const inB = new Set<string>(nonSignerAccounts(b));
  return nonSignerAccounts(a).filter((x) => inB.has(x));
}

/** Read-only: GET /v1/exchange/snapshot + local PDA derivation. No RPC, no signing. */
export async function deriveAltAddresses(builderAuthority: string, client?: PhoenixClient): Promise<LabeledAddress[]> {
  const c = client ?? createPhoenixClient({ apiUrl: PHOENIX_API_URL, ws: false, exchangeMetadata: { stream: false } });
  const snapshot = await c.api.exchange().getSnapshot();
  const builder = builderAuthority as Authority;
  const pdas: DerivedPdas = {
    logAuthority: await c.pda.getLogAuthorityAddress(),
    emberState: await c.pda.getEmberStateAddress(),
    emberVault: await c.pda.getEmberVaultAddress(),
    flightGlobalState: await c.pda.getFlightGlobalStateAddress(),
    builderState: await c.pda.getFlightBuilderStateAddress(builder),
    builderTrader: await c.pda.getTraderAddress({ authority: builder, traderPdaIndex: 0, subaccountIndex: 0 }),
  };
  if (snapshot.exchange.programId !== PHOENIX_PROGRAM_ADDRESS) {
    throw new Error(`Snapshot program ${snapshot.exchange.programId} ≠ Rise PHOENIX_PROGRAM_ADDRESS ${PHOENIX_PROGRAM_ADDRESS}.`);
  }
  return assembleAltAddresses(snapshot, pdas);
}
