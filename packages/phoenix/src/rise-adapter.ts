/**
 * `@ellipsis-labs/rise@0.13.0` (pinned exactly, PLAN §7.1) behind small, injectable interfaces:
 * deposit instructions (§7.3 step 4), child→parent collateral sweep (step 3), the Flight fee
 * collector PDA, and the path-B client flow (`buildPlaceMarketOrderFlow` + `wrapInstructionWithFlight`).
 *
 * Rise is imported lazily (≈1.3 s cold, 1000+ exports) so code paths that do not need it, and
 * browser bundles, never load it. Everything here builds instructions only; nothing signs.
 */
import type { Instruction } from "@solana/kit";

type Rise = typeof import("@ellipsis-labs/rise");
type RiseClient = ReturnType<Rise["createPhoenixClient"]>;

let risePromise: Promise<Rise> | undefined;
/** Lazy, memoized `import("@ellipsis-labs/rise")`. */
export function loadRise(): Promise<Rise> {
  risePromise ??= import("@ellipsis-labs/rise");
  return risePromise;
}

/** Builds Rise deposit instructions: [create Phoenix ATA, Ember wrap, DepositFunds] into subaccount 0. */
export type DepositIxBuilder = (p: { authority: string; amountNative: bigint }) => Promise<Instruction[]>;
/** Builds the idle-collateral sweep of one isolated child back to the cross account. */
export type ChildSweepIxBuilder = (p: { authority: string; childSubaccountIndex: number }) => Promise<Instruction[]>;
/** Flight fee-collector trader PDA of the builder (pda 0, subaccount 0), as Rise's REST client sends it. */
export type FeeCollectorResolver = (builderAuthority: string) => Promise<string>;

export interface RiseAdapterOptions {
  apiUrl: string;
  /** Needed for path B (Rise reads trader accounts on chain). Deposits work without it. */
  rpcUrl?: string;
}

export interface RiseAdapter {
  deposit: DepositIxBuilder;
  sweepChild: ChildSweepIxBuilder;
  feeCollector: FeeCollectorResolver;
  /** Path B open: Rise isolated market-order flow, each Phoenix ix wrapped with Flight. */
  pathBOpen(p: PathBOpenParams): Promise<{ instructions: Instruction[]; subaccountIndex: number }>;
}

export interface PathBOpenParams {
  authority: string;
  symbol: string;
  side: "buy" | "sell";
  numBaseLots: number;
  priceInTicksLimit: number;
  transferAmountNative: bigint;
  builderAuthority: string;
  /** Explicit isolated subaccount (D6/V1); default: Rise picks. */
  subaccountIndex?: number;
  /** Cash-out fallback (§7.3 T6): reduce-only close of an existing isolated position. */
  isReduceOnly?: boolean;
}

const asKit = (ixs: readonly unknown[]) => ixs as Instruction[];

export function createRiseAdapter(options: RiseAdapterOptions): RiseAdapter {
  let clientPromise: Promise<RiseClient> | undefined;
  const client = () =>
    (clientPromise ??= loadRise().then((rise) =>
      rise.createPhoenixClient({
        apiUrl: options.apiUrl,
        ...(options.rpcUrl === undefined ? {} : { rpcUrl: options.rpcUrl }),
        ws: false,
        exchangeMetadata: { stream: false },
      }),
    ));
  const collectors = new Map<string, Promise<string>>();

  const feeCollector: FeeCollectorResolver = (builderAuthority) => {
    let p = collectors.get(builderAuthority);
    if (!p) {
      p = loadRise().then((rise) =>
        rise.getPhoenixTraderSubaccountAddress({
          authority: builderAuthority as Parameters<Rise["getPhoenixTraderSubaccountAddress"]>[0]["authority"],
          traderPdaIndex: 0,
          subaccountIndex: 0,
        }),
      ).then(String);
      collectors.set(builderAuthority, p);
    }
    return p;
  };

  return {
    feeCollector,

    async deposit({ authority, amountNative }) {
      if (amountNative <= 0n) return [];
      const c = await client();
      const a = authority as Parameters<RiseClient["ixs"]["buildDepositIxs"]>[0]["authority"];
      const res = await c.ixs.buildDepositIxs({ authority: a, amount: amountNative, feePayer: a, traderPdaIndex: 0, traderSubaccountIndex: 0 });
      return asKit(res.instructions);
    },

    async sweepChild({ authority, childSubaccountIndex }) {
      const c = await client();
      const ix = await c.ixs.buildTransferCollateralChildToParent({
        authority: authority as Parameters<RiseClient["ixs"]["buildTransferCollateralChildToParent"]>[0]["authority"],
        traderPdaIndex: 0,
        childSubaccountIndex,
      });
      return asKit([ix]);
    },

    async pathBOpen(p) {
      if (options.rpcUrl === undefined) {
        throw new Error("Path B needs an RPC URL (Rise reads trader accounts on chain). Set HELIUS_RPC_URL or SOLANA_RPC_URL.");
      }
      const rise = await loadRise();
      const c = await client();
      await c.exchange.ready();
      const snapshot = c.exchange.snapshot().exchange;
      type Addresses = Parameters<typeof rise.flight.wrapInstructionWithFlight>[0]["phoenixProgramAddress"];
      const phoenixProgramAddress = c.pda.getProgramAddress() as Addresses;
      // Plain (non-Flight) instruction client; wrapping happens explicitly below (PLAN §7.3 path B).
      const base = {
        addresses: {
          phoenixProgramAddress,
          logAuthorityAddress: await c.pda.getLogAuthorityAddress(),
          globalConfigurationAddress: await c.pda.getGlobalConfigurationAddress(),
          usdcMintAddress: snapshot.usdcMint,
          emberStateAddress: await c.pda.getEmberStateAddress(),
        },
        exchange: c.exchange,
        fetchAccount: (a: Parameters<RiseClient["rpc"]["accounts"]["fetchAccount"]>[0]) => c.rpc.accounts.fetchAccount(a),
        markets: {
          // Never reached: we always pass priceInTicksLimit (from @before/core).
          getMarket: (symbol: string) => Promise.reject(new Error(`Rise flow asked for ${symbol} market data; pass priceInTicksLimit.`)),
        },
      } as unknown as Parameters<Rise["buildPlaceMarketOrderFlow"]>[1];
      type FlowParams = Parameters<Rise["buildPlaceMarketOrderFlow"]>[0];
      const params = {
        authority: p.authority,
        symbol: p.symbol,
        side: p.side === "buy" ? rise.Side.Bid : rise.Side.Ask,
        numBaseLots: BigInt(p.numBaseLots),
        marginType: rise.MarginType.Isolated,
        transferAmount: p.transferAmountNative,
        priceInTicksLimit: BigInt(p.priceInTicksLimit),
        minBaseLotsToFill: BigInt(p.numBaseLots),
        pdaIndex: 0,
        ...(p.subaccountIndex === undefined ? {} : { subaccountIndex: p.subaccountIndex }),
        ...(p.isReduceOnly ? { isReduceOnly: true } : {}),
      } as unknown as FlowParams;
      const flow = await rise.buildPlaceMarketOrderFlow(params, base);
      const flightConfig = { builderAuthority: p.builderAuthority as FlowParams["authority"], builderPdaIndex: 0, builderSubaccountIndex: 0 };
      const wrapped = [];
      for (const ix of flow.instructions) {
        wrapped.push(
          await rise.flight.wrapInstructionWithFlight({
            phoenixInstruction: ix,
            signer: p.authority as FlowParams["authority"],
            phoenixProgramAddress,
            flight: flightConfig,
            resolveFeeCollectorTraderAddress: (pda, sub) =>
              rise.getPhoenixTraderSubaccountAddress({ authority: flightConfig.builderAuthority, traderPdaIndex: pda, subaccountIndex: sub }),
          }),
        );
      }
      return { instructions: asKit(wrapped), subaccountIndex: flow.subaccountIndex };
    },
  };
}
