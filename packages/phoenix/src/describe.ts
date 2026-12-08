/**
 * Human descriptions of the transactions we build, for the ticket's "Under the hood" drawer and
 * for the wallet-confirm step (PLAN §1.5, §5.3, §7.8):
 *
 *   technical: "This transaction: deposit $10.11 USDC, open isolated long 1.52 SOL (worst price $62.22),
 *               attach TP $70 / SL $58 (stop fills no worse than $56.31)"
 *   plain:     Before vocabulary only (no leverage / long / short / liquidation words on main screens).
 *
 * `describeBetIntent` describes what we ASKED Phoenix to build (the request fields). `inspectWireTransaction`
 * reads facts back from the wire bytes (programs, compute budget, memo, signers) so the two can be shown
 * side by side and checked. Pure.
 */
import { ALLOWED_PROGRAMS, base64ToBytes, fromTicks, nativeToUsdc, tickDecimals } from "@before/core";
import { getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";

export interface TxDescription {
  /** "This transaction: a, b, c". */
  summary: string;
  /** Technical lines (drawer). */
  lines: string[];
  /** Before-vocabulary lines (main screens / wallet confirm). */
  plain: string[];
}

/** "$70" for whole dollars, else tick precision ("$56.31", "$1436.9"). */
export function formatUsd(price: number, tick = 0.01): string {
  if (Number.isInteger(price)) return `$${price}`;
  return `$${price.toFixed(Math.max(2, tickDecimals(tick)))}`;
}

function formatUsdc(native: bigint): string {
  return `$${nativeToUsdc(native).toFixed(2)}`;
}

function formatBase(size: number): string {
  return String(Number(size.toPrecision(10)));
}

export interface BetIntent {
  symbol: string;
  /** "up" = up first (long), "down" = down first (short). */
  direction: "up" | "down";
  /** q in base units (e.g. 1.52 SOL). */
  size: number;
  tick: number;
  entryLimitTicks: number;
  takeProfit: { triggerTicks: number; executionTicks: number };
  stopLoss: { triggerTicks: number; executionTicks: number };
  /** Stake moved into the isolated account (native USDC). */
  stakeNative: bigint;
  /** Wallet USDC deposited into the Before balance in this tx (native). 0 = none. */
  depositNative: bigint;
  /** Isolated children swept back to the Before balance first. */
  sweptChildren?: readonly number[];
  memo?: string;
}

export function describeBetIntent(i: BetIntent): TxDescription {
  const p = (ticks: number) => formatUsd(fromTicks(ticks, i.tick), i.tick);
  const long = i.direction === "up";
  const target = p(i.takeProfit.triggerTicks);
  const stop = p(i.stopLoss.triggerTicks);
  const lines: string[] = [];
  const plain: string[] = [];
  if ((i.sweptChildren?.length ?? 0) > 0) {
    lines.push(`collect idle collateral from isolated subaccount${i.sweptChildren!.length > 1 ? "s" : ""} ${i.sweptChildren!.join(", ")}`);
    plain.push("Collect leftover money from your settled bets into your Before balance");
  }
  if (i.depositNative > 0n) {
    lines.push(`deposit ${formatUsdc(i.depositNative)} USDC`);
    plain.push(`Move ${formatUsdc(i.depositNative)} USDC from your wallet into your Before balance`);
  }
  lines.push(
    `open isolated ${long ? "long" : "short"} ${formatBase(i.size)} ${i.symbol} with ${formatUsdc(i.stakeNative)} margin (worst price ${p(i.entryLimitTicks)})`,
  );
  lines.push(
    `attach TP ${target} / SL ${stop} (stop fills no worse than ${p(i.stopLoss.executionTicks)}, target no worse than ${p(i.takeProfit.executionTicks)})`,
  );
  plain.push(`Stake ${formatUsdc(i.stakeNative)} on "${i.symbol} hits ${target} before ${stop}"`);
  plain.push(`Settles automatically at ${target} (target) or ${stop} (stop-at)`);
  if (i.memo) lines.push(`memo "${i.memo}"`);
  return { summary: `This transaction: ${lines.filter((l) => !l.startsWith("memo")).join(", ")}`, lines, plain };
}

export interface CashOutIntent {
  symbol: string;
  positionSide: "long" | "short";
  size: number;
  tick: number;
  limitTicks: number;
  cancelledTriggers: number;
  subaccountIndex: number;
  memo?: string;
}

export function describeCashOutIntent(i: CashOutIntent): TxDescription {
  const lines: string[] = [];
  if (i.cancelledTriggers > 0) lines.push(`cancel ${i.cancelledTriggers} exit order${i.cancelledTriggers > 1 ? "s" : ""}`);
  lines.push(
    `close isolated ${i.positionSide} ${formatBase(i.size)} ${i.symbol} in subaccount ${i.subaccountIndex} (reduce-only, all or nothing, ${i.positionSide === "long" ? "no lower than" : "no higher than"} ${formatUsd(fromTicks(i.limitTicks, i.tick), i.tick)})`,
  );
  lines.push("return the proceeds to the cross account");
  if (i.memo) lines.push(`memo "${i.memo}"`);
  return {
    summary: `This transaction: ${lines.filter((l) => !l.startsWith("memo")).join(", ")}`,
    lines,
    plain: [`Cash out your ${i.symbol} bet now; the money goes to your Before balance`],
  };
}

// ───────────────────────── wire inspection ─────────────────────────

export interface WireInstructionInfo {
  programId: string;
  /** Allow-list label, or "UNKNOWN". */
  program: string;
  dataLength: number;
}

export interface WireInspection {
  bytes: number;
  version: "legacy" | 0;
  signers: string[];
  feePayer: string | undefined;
  instructions: WireInstructionInfo[];
  computeUnitLimit: number | undefined;
  computeUnitPriceMicroLamports: bigint | undefined;
  memo: string | undefined;
  lookupTables: string[];
  /** Base fee (5000 lamports per signature) + priority fee at the CU limit, in lamports. */
  maxNetworkFeeLamports: bigint;
}

const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const LAMPORTS_PER_SIGNATURE = 5000n;

function u32(data: Uint8Array, o: number): number {
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(o, true);
}
function u64(data: Uint8Array, o: number): bigint {
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(o, true);
}

/** Read programs, compute budget, memo and signers back from an (unsigned or signed) wire tx. */
export function inspectWireTransaction(base64: string): WireInspection {
  const wire = base64ToBytes(base64);
  const tx = getTransactionDecoder().decode(wire);
  const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  if (msg.version !== "legacy" && msg.version !== 0) throw new Error(`unsupported transaction message version ${String(msg.version)}`);
  const keys = msg.staticAccounts.map(String);
  let computeUnitLimit: number | undefined;
  let computeUnitPriceMicroLamports: bigint | undefined;
  let memo: string | undefined;
  const instructions: WireInstructionInfo[] = msg.instructions.map((ix) => {
    const programId = keys[ix.programAddressIndex] ?? "?";
    const data = ix.data ? new Uint8Array(ix.data) : new Uint8Array();
    if (programId === COMPUTE_BUDGET && data[0] === 2 && data.length >= 5) computeUnitLimit = u32(data, 1);
    if (programId === COMPUTE_BUDGET && data[0] === 3 && data.length >= 9) computeUnitPriceMicroLamports = u64(data, 1);
    if (programId === MEMO) memo = new TextDecoder().decode(data);
    return { programId, program: ALLOWED_PROGRAMS[programId] ?? "UNKNOWN", dataLength: data.length };
  });
  const n = msg.header.numSignerAccounts;
  const signers = keys.slice(0, n);
  const priority =
    computeUnitLimit !== undefined && computeUnitPriceMicroLamports !== undefined
      ? (BigInt(computeUnitLimit) * computeUnitPriceMicroLamports + 999_999n) / 1_000_000n
      : 0n;
  const lookups = "addressTableLookups" in msg ? (msg.addressTableLookups ?? []) : [];
  return {
    bytes: wire.length,
    version: msg.version === "legacy" ? "legacy" : 0,
    signers,
    feePayer: signers[0],
    instructions,
    computeUnitLimit,
    computeUnitPriceMicroLamports,
    memo,
    lookupTables: lookups.map((l) => String(l.lookupTableAddress)),
    maxNetworkFeeLamports: LAMPORTS_PER_SIGNATURE * BigInt(n) + priority,
  };
}
