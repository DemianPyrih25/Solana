/**
 * Test doubles for the bet lifecycle: a scriptable Solana RPC, a scriptable Phoenix trading API
 * (positions, trader state, REST builders) and a deposit builder. No network. Wallets are throwaway
 * in-memory keypairs generated per test (never stored).
 */
import type { OrderbookView, PlaceIsolatedMarketOrderRequest, PositionSummary, TraderStateSnapshotResponse } from "@before/phoenix";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";
import type { BuildRegisterIxsResponse, DepositBuilder, PhoenixTrading, TraderViewSummary } from "../chain/phoenix-trading";
import { RpcError, RpcTransportError, type SignatureInfo, type SignatureStatus, type SimulationResult, type SolanaRpc } from "../chain/rpc";
import type { ApiInstruction } from "../chain/tx";
import { AccountRole, address, type Instruction } from "@solana/kit";
import orderbookSOL from "../../../../../packages/phoenix/test/fixtures/orderbook-SOL.json";

export const PHOENIX = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
export const FLIGHT = "F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W";
export const GLOBAL_CONFIG = "2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ";
export const LOG_AUTHORITY = "GdxfTLSsdSY37G6fZoYtdGDSfgFnbT2EmRpuePZxWShS";
export const BUILDER = "BuiLDer1111111111111111111111111111111111111";
export const BLOCKHASH = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

const b58 = getBase58Decoder();

export async function newWallet(): Promise<KeyPairSigner> {
  return generateKeyPairSigner();
}

/** Signs a UTF-8 message (wallet-standard signMessage) and returns base58. */
export async function signMessage(w: KeyPairSigner, message: string): Promise<string> {
  const sig = await signBytes(w.keyPair.privateKey, new TextEncoder().encode(message));
  return b58.decode(new Uint8Array(sig));
}

/** Signs an unsigned wire tx (fee payer = first signature slot) like a wallet's signTransaction. */
export async function signWireTx(w: KeyPairSigner, unsignedBase64: string, slot = 0): Promise<string> {
  const raw = Uint8Array.from(Buffer.from(unsignedBase64, "base64"));
  const n = raw[0]!; // compact-u16, < 128 signatures
  const message = raw.subarray(1 + n * 64);
  const sig = new Uint8Array(await signBytes(w.keyPair.privateKey, message));
  const out = Uint8Array.from(raw);
  out.set(sig, 1 + slot * 64);
  return Buffer.from(out).toString("base64");
}

export function sigOf(signedBase64: string): string {
  const raw = Uint8Array.from(Buffer.from(signedBase64, "base64"));
  return b58.decode(raw.subarray(1, 65));
}

export function fakeIx(wallet: string, programId = FLIGHT, tag = 1): ApiInstruction {
  return {
    programId,
    keys: [
      { pubkey: wallet, isSigner: true, isWritable: true },
      { pubkey: GLOBAL_CONFIG, isSigner: false, isWritable: true },
      { pubkey: LOG_AUTHORITY, isSigner: false, isWritable: false },
      { pubkey: PHOENIX, isSigner: false, isWritable: false },
    ],
    data: [tag, 2, 3, 4],
  };
}

export class FakeRpc implements SolanaRpc {
  readonly url = "fake://rpc";
  blockHeight = 1_000;
  lastValid = 1_150;
  simulation: SimulationResult = { ok: true, err: null, logs: ["Program log: ok"], unitsConsumed: 280_000 };
  statuses = new Map<string, SignatureStatus | null>();
  /** Status returned after N polls (simulates landing later). */
  statusAfter = new Map<string, { polls: number; status: SignatureStatus }>();
  signatures: SignatureInfo[] = [];
  sendError: Error | null = null;
  sent: { tx: string; skipPreflight: boolean }[] = [];
  simulated: string[] = [];
  priorityFee: number | null = 12_345;
  alt: string[] | null = null;
  private polls = new Map<string, number>();

  async getLatestBlockhash() {
    return { blockhash: BLOCKHASH, lastValidBlockHeight: this.lastValid };
  }
  async getBlockHeight() {
    return this.blockHeight;
  }
  async simulate(tx: string) {
    this.simulated.push(tx);
    return this.simulation;
  }
  async sendRawTransaction(tx: string, o: { skipPreflight?: boolean } = {}) {
    this.sent.push({ tx, skipPreflight: o.skipPreflight ?? false });
    if (this.sendError && !o.skipPreflight) throw this.sendError;
    return sigOf(tx);
  }
  async getSignatureStatuses(sigs: readonly string[]) {
    return sigs.map((s) => {
      const later = this.statusAfter.get(s);
      if (later) {
        const n = (this.polls.get(s) ?? 0) + 1;
        this.polls.set(s, n);
        if (n >= later.polls) return later.status;
        return null;
      }
      return this.statuses.get(s) ?? null;
    });
  }
  async getSignaturesForAddress(addr: string) {
    this.lastAddressQueried = addr;
    return this.signatures;
  }
  /** Fee payer per signature. Unset: a tx listed in `signatures` is the queried wallet's own. */
  feePayers = new Map<string, string>();
  private lastAddressQueried: string | null = null;
  async getTransactionFeePayer(sig: string) {
    const listed = this.signatures.find((s) => s.signature === sig);
    const payer = this.feePayers.get(sig) ?? (listed ? this.lastAddressQueried : null);
    if (!payer) return null;
    return { feePayer: payer, err: listed?.err ?? this.statuses.get(sig)?.err ?? null };
  }
  /** A wallet's own tx landing with this memo: confirmed status + visible in getSignaturesForAddress. */
  land(sig: string, wallet: string, memo: string, err: unknown = null) {
    this.statuses.set(sig, { slot: 1, err, confirmationStatus: "confirmed" });
    this.feePayers.set(sig, wallet);
    this.signatures = [{ signature: sig, slot: 1, err, memo: `[${memo.length}] ${memo}`, blockTime: null }, ...this.signatures];
  }
  async getAddressLookupTable() {
    return this.alt;
  }
  async getPriorityFeeEstimate() {
    return this.priorityFee;
  }

  confirm(sig: string) {
    this.statuses.set(sig, { slot: 1, err: null, confirmationStatus: "confirmed" });
  }
  failTx(sig: string) {
    this.statuses.set(sig, { slot: 1, err: { InstructionError: [2, { Custom: 1 }] }, confirmationStatus: "confirmed" });
  }
  static preflightError(): RpcError {
    return new RpcError(-32002, "Transaction simulation failed: Error processing Instruction 2", { err: { InstructionError: [2, { Custom: 6 }] }, logs: [] });
  }
  static transportError(): RpcTransportError {
    return new RpcTransportError("socket hang up");
  }
}

export function position(o: Partial<PositionSummary> & { userPubkey: string }): PositionSummary {
  return {
    positionId: "pos-1",
    traderPdaIndex: 0,
    subaccountIndex: 1,
    marketSymbol: "SOL",
    side: "long",
    status: "open",
    openedAt: new Date().toISOString(),
    closedAt: null,
    openKey: { slot: 10, slotIndex: 0, eventIndex: 0 },
    closeKey: null,
    closeReason: null,
    entrySize: "1.52",
    exitSize: "0",
    peakSize: "1.52",
    avgEntryPrice: "61.07",
    avgExitPrice: null,
    realizedPnl: "0",
    fundingPayment: "0",
    fees: "0.08",
    netPnl: "-0.08",
    complete: true,
    ...o,
  };
}

const amt = (x: number) => ({ value: Math.round(x * 1e6), decimals: 6, ui: x.toFixed(6) });
/** `subaccounts[].collateral` is native USDC as an integer string (LIVE 2026-12-07). */
const native = (usd: number) => String(Math.round(usd * 1e6));

export function traderState(wallet: string, o: {
  cross?: number;
  isolated?: { sub: number; symbol: string; lots: number; collateral: number; entryTicks: number; liq?: number; tp?: number; sl?: number }[];
  idle?: { sub: number; collateral: number }[];
} = {}): TraderStateSnapshotResponse {
  const caps = {
    flags: 0,
    state: "active" as const,
    capabilities: {
      placeLimitOrder: { immediate: true },
      placeMarketOrder: { immediate: true },
      riskIncreasingTrade: { immediate: true },
      riskReducingTrade: { immediate: true },
      depositCollateral: { immediate: true },
      withdrawCollateral: { immediate: true },
    },
  };
  const margin = (collateral: number, positions: Record<string, unknown> = {}) =>
    ({
      effectiveCollateral: amt(collateral),
      effectiveCollateralForWithdrawals: amt(collateral),
      withdrawableQuoteCollateral: amt(collateral),
      lockedDepositRemaining: amt(0),
      unrealizedPnl: amt(0),
      discountedUnrealizedPnl: amt(0),
      unsettledFundingOwed: amt(0),
      accumulatedFunding: amt(0),
      portfolioValue: amt(collateral),
      maintenanceMargin: amt(0),
      cancelMargin: amt(0),
      initialMargin: amt(0),
      initialMarginForWithdrawals: amt(0),
      riskState: "healthy",
      riskTier: "safe",
      positions,
    }) as never;
  const trig = (price: number) => ({ triggerPriceTicks: String(price), executionPriceTicks: String(price), side: "ask" as const, kind: "ioc" as const, maxSizeLots: "0", fillableSizeLots: "0", filledSizeLots: "0", usePercent: true, percent: 100 });
  return {
    authority: wallet,
    traderPdaIndex: 0,
    slot: 1,
    slotIndex: 0,
    snapshot: {
      version: 1,
      capabilities: caps,
      makerFeeOverrideMultiplier: 1,
      takerFeeOverrideMultiplier: 1,
      subaccounts: [
        { subaccountIndex: 0, sequence: 0, collateral: native(o.cross ?? 0), margin: margin(o.cross ?? 0) },
        ...(o.isolated ?? []).map((p) => ({
          subaccountIndex: p.sub,
          sequence: 0,
          collateral: native(p.collateral),
          margin: margin(p.collateral, {
            [p.symbol]: { liquidationPrice: amt(p.liq ?? 0), positionValue: amt(0), positionInitialMargin: amt(0), initialMargin: amt(0), maintenanceMargin: amt(0), backstopMargin: amt(0), limitOrderMargin: amt(0) },
          }),
          positions: [
            {
              symbol: p.symbol,
              positionSequenceNumber: "1",
              basePositionLots: String(p.lots),
              entryPriceTicks: String(p.entryTicks),
              virtualQuotePositionLots: "0",
              unsettledFundingQuoteLots: "0",
              accumulatedFundingQuoteLots: "0",
              takeProfitTriggers: [],
              stopLossTriggers: [],
              conditionalTakeProfitTriggers: p.tp ? [{ conditionalTakeProfitId: "0", trigger: trig(p.tp), status: "active" }] : [],
              conditionalStopLossTriggers: p.sl ? [{ conditionalStopLossId: "0", trigger: trig(p.sl), status: "active" }] : [],
            },
          ],
        })),
        ...(o.idle ?? []).map((i) => ({ subaccountIndex: i.sub, sequence: 0, collateral: native(i.collateral) })),
      ],
    },
  };
}

export class FakeTrading implements PhoenixTrading {
  view: TraderViewSummary = { state: "active", registered: true };
  whitelisted = true;
  /** All positions (open + closed); filtered per call. */
  allPositions: PositionSummary[] = [];
  state: TraderStateSnapshotResponse | null = null;
  liqEstimates: (number | null)[] = [];
  openBodies: PlaceIsolatedMarketOrderRequest[] = [];
  closeBodies: PlaceIsolatedMarketOrderRequest[] = [];
  cancelBodies: unknown[] = [];
  builderError: Error | null = null;
  extraProgram: string | null = null;
  extraSigner: string | null = null;
  registered: { transaction: string }[] = [];
  book: OrderbookView = orderbookSOL as OrderbookView;
  failReads = false;

  async positions(_wallet: string, q: { symbol?: string; status?: "open" | "closed" } = {}) {
    if (this.failReads) throw new Error("phoenix down");
    return this.allPositions.filter((p) => (!q.symbol || p.marketSymbol === q.symbol) && (!q.status || p.status === q.status));
  }
  async traderState(wallet: string) {
    if (this.failReads) throw new Error("phoenix down");
    return this.state ?? traderState(wallet);
  }
  async traderView() {
    return this.view;
  }
  async inviteCheck() {
    return { whitelisted: this.whitelisted };
  }
  async orderbook() {
    return this.book;
  }
  async placeIsolatedMarketOrderEnhanced(body: PlaceIsolatedMarketOrderRequest) {
    if (this.builderError) throw this.builderError;
    this.openBodies.push(structuredClone(body));
    const ixs = [fakeIx(body.authority, FLIGHT, 1), fakeIx(body.authority, FLIGHT, 2)];
    if (this.extraProgram) ixs.push(fakeIx(body.authority, this.extraProgram, 3));
    if (this.extraSigner) ixs.push({ ...fakeIx(body.authority), keys: [...fakeIx(body.authority).keys, { pubkey: this.extraSigner, isSigner: true, isWritable: false }] });
    const est = this.liqEstimates.length > 0 ? this.liqEstimates.shift()! : null;
    return { instructions: ixs, estimatedLiquidationPriceUsd: est };
  }
  async placeIsolatedMarketOrder(body: PlaceIsolatedMarketOrderRequest) {
    if (this.builderError) throw this.builderError;
    this.closeBodies.push(structuredClone(body));
    return [fakeIx(body.authority, FLIGHT, 9)];
  }
  async cancelConditionalOrder(body: unknown) {
    this.cancelBodies.push(structuredClone(body));
    return [fakeIx((body as { authority: string }).authority, PHOENIX, 7)];
  }
  async buildRegisterIxs(req: { traderAuthority: string }): Promise<BuildRegisterIxsResponse> {
    return {
      instructions: [
        {
          programId: PHOENIX,
          keys: [
            { pubkey: req.traderAuthority, isSigner: true, isWritable: true },
            { pubkey: ONBOARDER_KEY, isSigner: true, isWritable: false },
            { pubkey: GLOBAL_CONFIG, isSigner: false, isWritable: true },
          ],
          data: [42],
        },
      ],
      traderPda: GLOBAL_CONFIG,
      traderOnboarder: ONBOARDER_KEY,
      txFeePayer: req.traderAuthority,
      maxPositions: 8,
      includeRegisterTrader: true,
    };
  }
  async sendRegisterIxs(req: { transaction: string }) {
    this.registered.push({ transaction: req.transaction });
    return { signature: "5".repeat(88) };
  }
}

/** A valid base58 32-byte key that is nobody's wallet (Flight builder-state style placeholder). */
export const ONBOARDER_KEY = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

export class FakeDeposits implements DepositBuilder {
  calls: { authority: string; amount: bigint }[] = [];
  async buildDeposit(authority: string, amount: bigint): Promise<Instruction[]> {
    this.calls.push({ authority, amount });
    return [
      {
        programAddress: address(PHOENIX),
        accounts: [
          { address: address(authority), role: AccountRole.WRITABLE_SIGNER },
          { address: address(GLOBAL_CONFIG), role: AccountRole.WRITABLE },
        ],
        data: new Uint8Array([99]),
      },
    ];
  }
}
