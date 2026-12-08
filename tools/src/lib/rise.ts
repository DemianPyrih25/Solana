/**
 * Rise (`@ellipsis-labs/rise@0.13.0`, pinned exactly) wiring for operator tools.
 * One client per run, no WebSocket, HTTP exchange metadata. With a builder authority configured,
 * `client.ixs.*` and `client.api.orders().*` route orders through Flight automatically.
 */
import {
  createPhoenixClient,
  EMBER_PROGRAM_ADDRESS,
  flight,
  PHOENIX_PROGRAM_ADDRESS,
  type Authority,
  type PhoenixBuilderAddresses,
  type PhoenixClient,
  type PhoenixInstructionClient,
  type PhoenixMarketDataClient,
} from "@ellipsis-labs/rise";
import { address, type Address } from "@solana/kit";
import { COMPUTE_BUDGET_PROGRAM_ADDRESS, MEMO_PROGRAM_ADDRESS } from "./tx";
import { PHOENIX_API_URL } from "./env";

export interface RiseOptions {
  readonly rpcUrl?: string;
  readonly builderAuthority?: string;
}

export function createRise(options: RiseOptions = {}): PhoenixClient {
  return createPhoenixClient({
    apiUrl: PHOENIX_API_URL,
    ...(options.rpcUrl === undefined ? {} : { rpcUrl: options.rpcUrl }),
    ws: false,
    exchangeMetadata: { stream: false },
    ...(options.builderAuthority === undefined
      ? {}
      : { flight: { builderAuthority: options.builderAuthority as Authority, builderPdaIndex: 0, builderSubaccountIndex: 0 } }),
  });
}

/**
 * Client for Rise flows (`buildPlaceMarketOrderFlow`, path B): a Flight client over an instruction
 * client whose addresses come from Rise's own PDA helpers and exchange snapshot, plus market data
 * from the REST API. Needs an RPC URL (the flow reads trader accounts on chain).
 */
export async function createFlowClient(
  client: PhoenixClient,
  builderAuthority: string,
): Promise<PhoenixInstructionClient & PhoenixMarketDataClient> {
  if (!client.rpc.available) throw new Error("Path B needs HELIUS_RPC_URL (Rise reads trader accounts over RPC).");
  await client.exchange.ready();
  const snapshot = client.exchange.snapshot().exchange;
  const phoenixProgramAddress = client.pda.getProgramAddress();
  const addresses: PhoenixBuilderAddresses = {
    phoenixProgramAddress,
    logAuthorityAddress: await client.pda.getLogAuthorityAddress(),
    globalConfigurationAddress: await client.pda.getGlobalConfigurationAddress(),
    usdcMintAddress: snapshot.usdcMint as PhoenixBuilderAddresses["usdcMintAddress"],
    emberStateAddress: await client.pda.getEmberStateAddress(),
  };
  const base: PhoenixInstructionClient = {
    addresses,
    exchange: client.exchange,
    fetchAccount: (a) => client.rpc.accounts.fetchAccount(a),
  };
  const routed = new flight.PhoenixFlightClient(base, {
    builderAuthority: builderAuthority as Authority,
    builderPdaIndex: 0,
    builderSubaccountIndex: 0,
  });
  // Rise only reads market data when no price limit is given; spike flows always pass
  // `priceInTicksLimit` (from @before/core), so this path is never taken.
  const markets: PhoenixMarketDataClient["markets"] = {
    getMarket: (symbol) => Promise.reject(new Error(`Flow asked for ${symbol} market data: pass priceInTicksLimit.`)),
  };
  return Object.assign(routed, { markets });
}

/** Well-known Solana programs (canonical, not deployment-specific). */
const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
const TOKEN_PROGRAM = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/**
 * Programs a bet transaction may touch (PLAN §7.8: ComputeBudget, Phoenix, Flight, Ember, Token,
 * ATA, System, Memo). Phoenix, Flight and Ember come from Rise, never hard-coded here.
 */
export function allowedPrograms(): ReadonlyMap<Address, string> {
  return new Map<Address, string>([
    [COMPUTE_BUDGET_PROGRAM_ADDRESS, "ComputeBudget"],
    [MEMO_PROGRAM_ADDRESS, "Memo"],
    [PHOENIX_PROGRAM_ADDRESS as Address, "Phoenix"],
    [flight.FLIGHT_PROGRAM_ADDRESS as Address, "Flight"],
    [EMBER_PROGRAM_ADDRESS as Address, "Ember"],
    [TOKEN_PROGRAM, "Token"],
    [ATA_PROGRAM, "AssociatedToken"],
    [SYSTEM_PROGRAM, "System"],
  ]);
}

/** Label each program; unknown programs are returned separately so callers can refuse to sign. */
export function classifyPrograms(programs: readonly Address[]): { labels: string[]; unknown: Address[] } {
  const allowed = allowedPrograms();
  const labels: string[] = [];
  const unknown: Address[] = [];
  for (const p of programs) {
    const label = allowed.get(p);
    if (label === undefined) unknown.push(p);
    labels.push(label ?? `UNKNOWN(${p})`);
  }
  return { labels, unknown };
}
