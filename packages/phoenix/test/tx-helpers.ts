/** Fakes for the transaction composer tests: no network, no keys. */
import { quote, REFERENCE_MARKETS, type Quote } from "@before/core";
import { AccountRole, address, getAddressDecoder, type Instruction } from "@solana/kit";
import type { BetTxDeps } from "../src/bet-tx";
import type { ApiInstruction, PhoenixIxClient, PlaceIsolatedMarketOrderEnhancedResponse } from "../src/ix-client";
import type { RiseAdapter } from "../src/rise-adapter";
import type { SimulationResult, SolanaRpc } from "../src/rpc";
import { readTxConfig, type PhoenixTxConfig } from "../src/tx-config";
import { loadFixture } from "./helpers";

/** The public, onboarded mainnet trader the live builder response was recorded for (public key only). */
export const LIVE_TRADER = "BdHBxJjFrR8Ra6wQfp3P5VyinXm7u2EcJ1CRwtN38BBA";
export const BUILDER = "BeFoRe1111111111111111111111111111111111111";
export const BLOCKHASH = { blockhash: "4vAHdyRyMM7MnFBJmMTzZYdrFgxPpFJuj57RTJy4xkyL", lastValidBlockHeight: 400_000_000n };
export const PHOENIX = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
export const EMBER = "EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy";
export const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

export const enhanced = () => loadFixture<PlaceIsolatedMarketOrderEnhancedResponse>("live-enhanced-response.json");

/** A deterministic valid address per seed. */
export function fakeAddress(seed: number): string {
  const bytes = new Uint8Array(32);
  let x = (seed * 2654435761 + 12345) >>> 0;
  for (let i = 0; i < 32; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    bytes[i] = x >>> 24;
  }
  return getAddressDecoder().decode(bytes);
}

/** Three instructions shaped like Rise's deposit (ATA create, Ember wrap, Phoenix DepositFunds). */
export function fakeDeposit(authority: string): Instruction[] {
  const acc = (a: string, role: AccountRole) => ({ address: address(a), role });
  return [
    { programAddress: address(ATA), accounts: [acc(authority, AccountRole.WRITABLE_SIGNER), ...[1, 2, 3, 4].map((i) => acc(fakeAddress(100 + i), AccountRole.READONLY))], data: new Uint8Array([1]) },
    { programAddress: address(EMBER), accounts: [acc(authority, AccountRole.WRITABLE_SIGNER), ...[5, 6, 7, 8, 9, 10].map((i) => acc(fakeAddress(100 + i), AccountRole.WRITABLE))], data: new Uint8Array(17) },
    { programAddress: address(PHOENIX), accounts: [acc(authority, AccountRole.READONLY_SIGNER), ...[11, 12, 13, 14, 15, 16, 17].map((i) => acc(fakeAddress(100 + i), AccountRole.WRITABLE))], data: new Uint8Array(17) },
  ];
}

export interface FakeIx extends PhoenixIxClient {
  calls: { route: string; body: unknown }[];
}

export function fakeIx(overrides: Partial<PhoenixIxClient> = {}): FakeIx {
  const calls: FakeIx["calls"] = [];
  const rec = <T>(route: string, body: unknown, value: T) => {
    calls.push({ route, body });
    return Promise.resolve(value);
  };
  const cancelIx: ApiInstruction = { programId: PHOENIX, keys: [{ pubkey: LIVE_TRADER, isSigner: true, isWritable: false }, { pubkey: fakeAddress(201), isSigner: false, isWritable: true }], data: [9, 9] };
  const closeIx: ApiInstruction = { programId: PHOENIX, keys: [{ pubkey: LIVE_TRADER, isSigner: true, isWritable: false }, { pubkey: fakeAddress(202), isSigner: false, isWritable: true }], data: [7, 7, 7] };
  const client: FakeIx = {
    calls,
    baseUrl: "https://perp-api.phoenix.trade",
    placeIsolatedMarketOrderEnhanced: (b) => rec("enhanced", b, enhanced()),
    placeIsolatedMarketOrder: (b) => rec("market", b, [closeIx]),
    cancelConditionalOrder: (b) => rec("cancel", b, [cancelIx]),
    placePositionConditionalOrder: (b) => rec("position-conditional", b, [cancelIx]),
    buildRegisterIxs: (b) => rec("build-register", b, Promise.reject(new Error("not stubbed")) as never),
    sendRegisterIxs: (b) => rec("send-register", b, Promise.reject(new Error("not stubbed")) as never),
    ...overrides,
  };
  return client;
}

export function fakeRise(overrides: Partial<RiseAdapter> = {}): RiseAdapter & { deposits: bigint[] } {
  const deposits: bigint[] = [];
  return {
    deposits,
    deposit: async ({ authority, amountNative }) => {
      deposits.push(amountNative);
      return fakeDeposit(authority);
    },
    sweepChild: async ({ authority }) => [
      { programAddress: address(PHOENIX), accounts: [{ address: address(authority), role: AccountRole.READONLY_SIGNER }, ...[1, 2, 3, 4, 5, 6].map((i) => ({ address: address(fakeAddress(300 + i)), role: AccountRole.WRITABLE }))], data: new Uint8Array(9) },
    ],
    feeCollector: async () => fakeAddress(999),
    pathBOpen: async () => ({ instructions: [], subaccountIndex: 3 }),
    ...overrides,
  };
}

export interface FakeRpc extends SolanaRpc {
  simulated: string[];
}

export function fakeRpc(opts: { sim?: Partial<SimulationResult>; helius?: number; alt?: Record<string, string[]> } = {}): FakeRpc {
  const simulated: string[] = [];
  return {
    simulated,
    url: opts.helius === undefined ? "https://api.mainnet-beta.solana.com" : "https://mainnet.helius-rpc.com/?api-key=x",
    isHelius: opts.helius !== undefined,
    call: () => Promise.reject(new Error("unexpected raw call")),
    getLatestBlockhash: async () => BLOCKHASH,
    simulate: async (b64) => {
      simulated.push(b64);
      return { ok: true, err: null, logs: ["Program log: ok"], unitsConsumed: 825_250, failedInstruction: undefined, ...opts.sim };
    },
    getLookupTableAddresses: async (t) => {
      const a = opts.alt?.[t];
      if (!a) throw new Error("no such table");
      return a;
    },
    getPriorityFeeEstimate: async () => opts.helius,
  };
}

export function testConfig(env: Record<string, string> = {}): PhoenixTxConfig {
  return readTxConfig({ FLIGHT_BUILDER_AUTHORITY: BUILDER, ...env });
}

export function fakeDeps(parts: Partial<BetTxDeps> & { configEnv?: Record<string, string> } = {}): BetTxDeps & { ix: FakeIx } {
  const { configEnv, ...rest } = parts;
  return { config: testConfig(configEnv), ix: fakeIx(), rise: fakeRise(), rpc: fakeRpc(), ...rest } as BetTxDeps & { ix: FakeIx };
}

/** The BTC quote the live response was recorded for (mark $46,623, ±5%, $10, up first). */
export function btcQuote(): Quote {
  const q = quote({
    direction: "up",
    upper: 46_623 * 1.05,
    lower: 46_623 * 0.95,
    stake: 10,
    market: REFERENCE_MARKETS.BTC,
    state: { mark: 46_623, sigma: 0.046, fundingPerDay: 0.0003, funding7dMaxPerDay: 0.00083 },
  });
  if (q.kind !== "quote") throw new Error("quote rejected");
  return q;
}
