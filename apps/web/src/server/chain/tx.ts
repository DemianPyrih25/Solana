/**
 * Unsigned transaction composition and signed-transaction inspection (PLAN §7.3, §7.8).
 *
 * Compose: v0 message, USER = fee payer and sole signer, [CU limit, CU price, …instructions, Memo],
 * compressed against our ALT when configured. The result is unsigned (zeroed signature slots) and
 * goes to the user's wallet; the server never holds a user key.
 *
 * Inspect: decode a wallet-signed wire transaction, check the fee payer, the program allow-list
 * (@before/core `checkTransactionPrograms`), the Before memo, and verify the fee payer's ed25519
 * signature over the message bytes before relaying it.
 */
import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { ALLOWED_PROGRAMS, checkTransactionPrograms } from "@before/core";
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  getBase58Decoder,
  getBase58Encoder,
  getBase64EncodedWireTransaction,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  getUtf8Decoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Blockhash,
  type Instruction,
} from "@solana/kit";
import { getSetComputeUnitLimitInstruction, getSetComputeUnitPriceInstruction } from "@solana-program/compute-budget";
import { getAddMemoInstruction } from "@solana-program/memo";

/** SPL Memo `MemoSq4gq…` (PLAN §7.3 step 6). @solana-program/memo defaults to a newer id, so pin it. */
export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const TX_SIZE_LIMIT = 1232;
/** PLAN §7.3: leave room for wallet-injected instructions (Phantom Lighthouse). */
export const TX_SIZE_BUDGET = 1100;
export const DEFAULT_CU_LIMIT = 350_000;

const b58enc = getBase58Encoder();
const b58dec = getBase58Decoder();
export const base58ToBytes = (s: string): Uint8Array => Uint8Array.from(b58enc.encode(s));
export const bytesToBase58 = (b: Uint8Array): string => b58dec.decode(b);

/** REST instruction DTO (OpenAPI `ApiInstructionResponse`). */
export interface ApiInstruction {
  readonly programId: string;
  readonly keys: readonly { readonly pubkey: string; readonly isSigner: boolean; readonly isWritable: boolean }[];
  readonly data: readonly number[];
}

export class TxBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TxBuildError";
  }
}

/** Converts a REST instruction into a kit instruction, validating every address and byte. */
export function fromApiInstruction(ix: ApiInstruction): Instruction {
  if (!ix || typeof ix.programId !== "string" || !Array.isArray(ix.keys) || !Array.isArray(ix.data)) {
    throw new TxBuildError("malformed instruction from the Phoenix builder");
  }
  const data = Uint8Array.from(ix.data, (b) => {
    if (!Number.isInteger(b) || b < 0 || b > 255) throw new TxBuildError(`instruction data byte out of range: ${b}`);
    return b;
  });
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
    data,
  };
}

/**
 * Top-level programs a Phoenix REST trading builder (order, bracket, cancel, close) may return
 * (PLAN §7.3: Phoenix instructions, Flight-wrapped). The tx-wide allow-list also admits System,
 * Token and ATA for OUR deposit instructions; a builder response must never use them, or a
 * tampered upstream reply could slip a plain `transfer` from the user's wallet past the allow-list.
 */
export const BUILDER_PROGRAM_LABELS: ReadonlySet<string> = new Set(["Phoenix", "Flight", "Ember"]);

/** {@link fromApiInstruction} for instructions from a Phoenix trading builder; refuses other programs. */
export function fromBuilderInstruction(ix: ApiInstruction): Instruction {
  const label = typeof ix?.programId === "string" && Object.hasOwn(ALLOWED_PROGRAMS, ix.programId) ? ALLOWED_PROGRAMS[ix.programId] : undefined;
  if (!label || !BUILDER_PROGRAM_LABELS.has(label)) {
    throw new TxBuildError(`the order builder returned an instruction for a program outside its allow-list (${String(ix?.programId)})`);
  }
  return fromApiInstruction(ix);
}

export interface ComposeInput {
  readonly feePayer: string;
  readonly blockhash: string;
  readonly lastValidBlockHeight: number;
  readonly instructions: readonly Instruction[];
  /** Priority fee, µlamports per CU. Omit to skip the price instruction. */
  readonly cuPriceMicroLamports?: number;
  readonly cuLimit?: number;
  /** false: no ComputeBudget instructions (Phoenix's send-register-ixs validates the exact tx). */
  readonly computeBudget?: boolean;
  readonly memo?: string;
  readonly lookupTable?: { readonly address: string; readonly addresses: readonly string[] };
}

export interface ComposedTx {
  /** Unsigned wire transaction (signature slots zeroed). */
  readonly base64: string;
  readonly bytes: number;
  /** Required signers, fee payer first. */
  readonly signers: readonly string[];
  /** Programs invoked, in first-use order. */
  readonly programs: readonly string[];
  readonly blockhash: string;
  readonly lastValidBlockHeight: number;
}

export function composeTransaction(i: ComposeInput): ComposedTx {
  const pre: Instruction[] = [];
  if (i.computeBudget !== false) {
    pre.push(getSetComputeUnitLimitInstruction({ units: i.cuLimit ?? DEFAULT_CU_LIMIT }));
    if (i.cuPriceMicroLamports !== undefined && i.cuPriceMicroLamports > 0) {
      pre.push(getSetComputeUnitPriceInstruction({ microLamports: BigInt(Math.ceil(i.cuPriceMicroLamports)) }));
    }
  }
  const tail: Instruction[] =
    i.memo === undefined ? [] : [getAddMemoInstruction({ memo: i.memo }, { programAddress: address(MEMO_PROGRAM) })];
  const base = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(i.feePayer), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: i.blockhash as Blockhash, lastValidBlockHeight: BigInt(i.lastValidBlockHeight) },
        m,
      ),
    (m) => appendTransactionMessageInstructions([...pre, ...i.instructions, ...tail], m),
  );
  const message = i.lookupTable
    ? compressTransactionMessageUsingAddressLookupTables(base, {
        [address(i.lookupTable.address)]: i.lookupTable.addresses.map((a) => address(a)),
      } as Record<Address, Address[]>)
    : base;
  const tx = compileTransaction(message);
  const bytes = getTransactionEncoder().encode(tx).length;
  const base64 = getBase64EncodedWireTransaction(tx);
  return {
    base64,
    bytes,
    signers: Object.keys(tx.signatures),
    programs: checkTransactionPrograms(base64).programs,
    blockhash: i.blockhash,
    lastValidBlockHeight: i.lastValidBlockHeight,
  };
}

export interface AllowListResult {
  readonly ok: boolean;
  readonly programs: readonly string[];
  readonly labels: readonly string[];
  readonly unknown: readonly string[];
}

/** PLAN §7.8 allow-list check on a wire transaction (ComputeBudget, Phoenix, Flight, Ember, Token, ATA, System, Memo). */
export function allowListCheck(base64: string): AllowListResult {
  const c = checkTransactionPrograms(base64);
  return { ok: c.ok, programs: c.programs, unknown: c.unknown, labels: c.programs.map((p) => ALLOWED_PROGRAMS[p] ?? `unknown(${p})`) };
}

export interface DecodedTx {
  readonly messageBytes: Uint8Array;
  /** Required signers in order (fee payer first) and their signatures (null = unsigned slot). */
  readonly signatures: readonly { readonly signer: string; readonly signature: Uint8Array | null }[];
  readonly feePayer: string;
  readonly recentBlockhash: string;
  readonly programs: readonly string[];
  /** UTF-8 payloads of every Memo instruction. */
  readonly memos: readonly string[];
}

export function decodeWireTransaction(base64: string): DecodedTx {
  let raw: Uint8Array;
  try {
    raw = Uint8Array.from(Buffer.from(base64, "base64"));
  } catch {
    throw new TxBuildError("transaction is not base64");
  }
  if (raw.length === 0 || raw.length > TX_SIZE_LIMIT) throw new TxBuildError("transaction size is out of range");
  let tx: ReturnType<ReturnType<typeof getTransactionDecoder>["decode"]>;
  let msg: ReturnType<ReturnType<typeof getCompiledTransactionMessageDecoder>["decode"]>;
  try {
    tx = getTransactionDecoder().decode(raw);
    msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  } catch (err) {
    throw new TxBuildError(`transaction cannot be decoded: ${(err as Error).message}`);
  }
  if (!("instructions" in msg)) throw new TxBuildError("unsupported transaction message version");
  const keys = msg.staticAccounts.map(String);
  const programs: string[] = [];
  const memos: string[] = [];
  const utf8 = getUtf8Decoder();
  for (const ix of msg.instructions) {
    const program = keys[ix.programAddressIndex];
    if (program === undefined) throw new TxBuildError("program id is not a static account");
    if (!programs.includes(program)) programs.push(program);
    if (program === MEMO_PROGRAM && ix.data) memos.push(utf8.decode(ix.data));
  }
  const signatures = Object.entries(tx.signatures).map(([signer, sig]) => ({
    signer,
    signature: sig ? Uint8Array.from(sig as Uint8Array) : null,
  }));
  return {
    messageBytes: Uint8Array.from(tx.messageBytes),
    signatures,
    feePayer: keys[0] ?? "",
    recentBlockhash: String(msg.lifetimeToken),
    programs,
    memos,
  };
}

// DER SubjectPublicKeyInfo prefix for a raw 32-byte Ed25519 key.
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** Ed25519 verification of `signature` over `message` by the base58 public key. Never throws. */
export function verifyEd25519(publicKeyBase58: string, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    const pk = base58ToBytes(publicKeyBase58);
    if (pk.length !== 32 || signature.length !== 64) return false;
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pk)]), format: "der", type: "spki" });
    return cryptoVerify(null, Buffer.from(message), key, Buffer.from(signature));
  } catch {
    return false;
  }
}

/** The transaction id is the fee payer's (first) signature, base58. */
export function signatureOf(d: DecodedTx): string | null {
  const first = d.signatures[0]?.signature;
  return first && first.some((b) => b !== 0) ? bytesToBase58(first) : null;
}
