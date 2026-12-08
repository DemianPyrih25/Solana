/**
 * v0 transaction composition with @solana/kit (PLAN §7.3): the user is fee payer and sole signer,
 * ComputeBudget limit + price first, then the given instructions, then `Memo("before:v1:<betId>")`,
 * optionally compressed against our address lookup table. Pure: no network, no keys. The output
 * is the UNSIGNED wire transaction (zeroed signature slots) for the user's wallet to sign.
 */
import { ALLOWED_PROGRAMS, base64ToBytes, programIdsOfWireTransaction } from "@before/core";
import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
} from "@solana-program/compute-budget";
import { getAddMemoInstruction, LEGACY_MEMO_PROGRAM_ADDRESS_V3 } from "@solana-program/memo";
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type AddressesByLookupTableAddress,
  type Blockhash,
  type Instruction,
} from "@solana/kit";
import type { ApiInstruction } from "./ix-client";
import { TX_SIZE_BUDGET, TX_SIZE_LIMIT } from "./tx-config";

/** SPL Memo v2 `MemoSq4gq…` (PLAN §7.3 step 6). @solana-program/memo defaults to a newer id. */
export const MEMO_PROGRAM_ADDRESS = LEGACY_MEMO_PROGRAM_ADDRESS_V3;
export const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";

/** `before:v1:<betId>` (open) or `before:v1:<betId>:close` (cash-out). Reconciliation keys on it. */
export function betMemo(betId: string, suffix?: "close" | "fund"): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(betId)) throw new RangeError(`betId must be 1–64 chars of [A-Za-z0-9_-], got "${betId}"`);
  return suffix === undefined ? `before:v1:${betId}` : `before:v1:${betId}:${suffix}`;
}

/** REST instruction DTO → @solana/kit instruction (addresses and bytes validated). */
export function toKitInstruction(ix: ApiInstruction): Instruction {
  return {
    programAddress: address(ix.programId),
    accounts: ix.keys.map((k) => ({
      address: address(k.pubkey),
      role: k.isSigner
        ? k.isWritable
          ? AccountRole.WRITABLE_SIGNER
          : AccountRole.READONLY_SIGNER
        : k.isWritable
          ? AccountRole.WRITABLE
          : AccountRole.READONLY,
    })),
    data: Uint8Array.from(ix.data),
  };
}

/** Accounts a set of instructions write-locks (input for priority-fee estimation). */
export function writableAccounts(instructions: readonly Instruction[]): string[] {
  const out = new Set<string>();
  for (const ix of instructions) {
    for (const a of ix.accounts ?? []) {
      if (a.role === AccountRole.WRITABLE || a.role === AccountRole.WRITABLE_SIGNER) out.add(a.address);
    }
  }
  return [...out];
}

export interface ComposeInput {
  feePayer: string;
  blockhash: string;
  lastValidBlockHeight: bigint;
  instructions: readonly Instruction[];
  computeUnitLimit: number;
  /** µlamports per CU; undefined = no price instruction. */
  computeUnitPriceMicroLamports?: bigint;
  memo?: string;
  /** ALT address → addresses it holds. */
  lookupTables?: AddressesByLookupTableAddress;
}

export interface ComposedTransaction {
  /** Unsigned wire transaction (base64). */
  base64: string;
  bytes: number;
  withinLimit: boolean;
  withinBudget: boolean;
  /** Programs invoked, first-use order. */
  programs: string[];
  /** Required signers (fee payer first). */
  signers: string[];
  instructionCount: number;
  computeUnitLimit: number;
  computeUnitPriceMicroLamports: bigint | undefined;
  memo: string | undefined;
  blockhash: string;
  lastValidBlockHeight: bigint;
  usesLookupTable: boolean;
}

export function composeTransaction(input: ComposeInput): ComposedTransaction {
  const head: Instruction[] = [getSetComputeUnitLimitInstruction({ units: input.computeUnitLimit })];
  if (input.computeUnitPriceMicroLamports !== undefined) {
    head.push(getSetComputeUnitPriceInstruction({ microLamports: input.computeUnitPriceMicroLamports }));
  }
  const tail: Instruction[] =
    input.memo === undefined ? [] : [getAddMemoInstruction({ memo: input.memo }, { programAddress: MEMO_PROGRAM_ADDRESS })];
  const all = [...head, ...input.instructions, ...tail];
  return compileUnsigned(input, all);
}

/** Compose without ComputeBudget or Memo (Phoenix's send-register-ixs validates the exact tx). */
export function composeBareTransaction(input: Omit<ComposeInput, "computeUnitLimit" | "computeUnitPriceMicroLamports" | "memo">): ComposedTransaction {
  return compileUnsigned({ ...input, computeUnitLimit: 0 }, [...input.instructions]);
}

function compileUnsigned(input: ComposeInput, all: Instruction[]): ComposedTransaction {
  const base = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(input.feePayer), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: input.blockhash as Blockhash, lastValidBlockHeight: input.lastValidBlockHeight },
        m,
      ),
    (m) => appendTransactionMessageInstructions(all, m),
  );
  const useAlt = input.lookupTables !== undefined && Object.keys(input.lookupTables).length > 0;
  const message = useAlt ? compressTransactionMessageUsingAddressLookupTables(base, input.lookupTables!) : base;
  const tx = compileTransaction(message);
  const bytes = getTransactionEncoder().encode(tx).length;
  return {
    base64: getBase64EncodedWireTransaction(tx),
    bytes,
    withinLimit: bytes <= TX_SIZE_LIMIT,
    withinBudget: bytes <= TX_SIZE_BUDGET,
    programs: [...new Set(all.map((ix) => ix.programAddress as string))],
    signers: Object.keys(tx.signatures),
    instructionCount: all.length,
    computeUnitLimit: input.computeUnitLimit,
    computeUnitPriceMicroLamports: input.computeUnitPriceMicroLamports,
    memo: input.memo,
    blockhash: input.blockhash,
    lastValidBlockHeight: input.lastValidBlockHeight,
    usesLookupTable: useAlt,
  };
}

// ───────────────────────── verification (PLAN §7.8) ─────────────────────────

export interface TransactionVerification {
  ok: boolean;
  bytes: number;
  programs: string[];
  /** Programs outside the PLAN §7.8 allow-list (ComputeBudget, Phoenix, Flight, Ember, Token, ATA, System, Memo). */
  unknownPrograms: string[];
  /** Required signers, fee payer first. */
  signers: string[];
  unexpectedSigners: string[];
  feePayer: string | undefined;
  problems: string[];
}

export interface VerifyOptions {
  /** Must be the fee payer (MVP: the user, D9). */
  feePayer: string;
  /** Signers allowed besides the fee payer (onboarding: Phoenix's onboarder). Default none. */
  extraSigners?: readonly string[];
  allowedPrograms?: Readonly<Record<string, string>>;
  /** Hard size cap. Default 1232. */
  maxBytes?: number;
}

/**
 * Check an unsigned or signed wire transaction before it goes to a wallet: every program on the
 * allow-list, the fee payer is the user, no unexpected signer, fits in a packet. Pure.
 */
export function verifyTransaction(base64: string, opts: VerifyOptions): TransactionVerification {
  const wire = base64ToBytes(base64);
  const allowed = opts.allowedPrograms ?? ALLOWED_PROGRAMS;
  const programs = programIdsOfWireTransaction(wire);
  const unknownPrograms = programs.filter((p) => !Object.hasOwn(allowed, p));
  const decoded = getTransactionDecoder().decode(wire);
  const compiled = getCompiledTransactionMessageDecoder().decode(decoded.messageBytes);
  const n = compiled.header.numSignerAccounts;
  const signers = compiled.staticAccounts.slice(0, n).map(String);
  const feePayer = signers[0];
  const okSigners = new Set([opts.feePayer, ...(opts.extraSigners ?? [])]);
  const unexpectedSigners = signers.filter((s) => !okSigners.has(s));
  const maxBytes = opts.maxBytes ?? TX_SIZE_LIMIT;
  const problems: string[] = [];
  if (unknownPrograms.length > 0) problems.push(`programs outside the allow-list: ${unknownPrograms.join(", ")}`);
  if (feePayer !== opts.feePayer) problems.push(`fee payer is ${feePayer ?? "missing"}, expected ${opts.feePayer}`);
  if (unexpectedSigners.length > 0) problems.push(`unexpected signers: ${unexpectedSigners.join(", ")}`);
  if (wire.length > maxBytes) problems.push(`${wire.length} bytes exceeds ${maxBytes}`);
  return {
    ok: problems.length === 0,
    bytes: wire.length,
    programs,
    unknownPrograms,
    signers,
    unexpectedSigners,
    feePayer,
    problems,
  };
}

export class TransactionRejectedError extends Error {
  override readonly name = "TransactionRejectedError";
  constructor(readonly verification: TransactionVerification) {
    super(`Refusing to return this transaction: ${verification.problems.join("; ")}`);
  }
}

/** {@link verifyTransaction} that throws {@link TransactionRejectedError}. */
export function assertTransactionSafe(base64: string, opts: VerifyOptions): TransactionVerification {
  const v = verifyTransaction(base64, opts);
  if (!v.ok) throw new TransactionRejectedError(v);
  return v;
}

export type { Address, Instruction, AddressesByLookupTableAddress };

/**
 * Addresses an ALT could hold for these instructions: every non-signer account that is not an
 * invoked program (program ids must stay static). Used by tools/create-alt and to MEASURE the
 * compressed size offline with a hypothetical table (no RPC needed).
 */
export function lookupTableCandidates(instructions: readonly Instruction[], exclude: readonly string[] = []): string[] {
  const programs = new Set(instructions.map((ix) => ix.programAddress as string));
  const signers = new Set<string>(exclude);
  for (const ix of instructions) {
    for (const a of ix.accounts ?? []) {
      if (a.role === AccountRole.READONLY_SIGNER || a.role === AccountRole.WRITABLE_SIGNER) signers.add(a.address);
    }
  }
  const out = new Set<string>();
  for (const ix of instructions) {
    for (const a of ix.accounts ?? []) {
      if (!signers.has(a.address) && !programs.has(a.address)) out.add(a.address);
    }
  }
  return [...out];
}
