/**
 * Client-side check of a server-built transaction before the wallet is asked to sign it
 * (PLAN §7.8): every program must be on the allow-list (ComputeBudget, Phoenix, Flight, Ember,
 * Token, ATA, System, Memo), the connected wallet must be the fee payer, and no other signer may be
 * required except the ones the caller expects (Phoenix's onboarder co-signs the register tx).
 * Bet transactions must also carry our Memo ("before:v1:<betId>").
 */
import { ALLOWED_PROGRAMS, checkTransactionPrograms } from "@before/core";
import { getCompiledTransactionMessageDecoder, getTransactionDecoder, getUtf8Decoder } from "@solana/kit";
import { base64ToBytes } from "./encoding";

const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
/** Solana packet limit (PLAN §7.3). */
export const TX_SIZE_LIMIT = 1232;

export interface TxInspection {
  readonly bytes: number;
  readonly feePayer: string;
  readonly signers: readonly string[];
  /** Program ids in first-use order. */
  readonly programs: readonly string[];
  /** Human labels ("Phoenix", "Flight", …) for the review sheet. */
  readonly programLabels: readonly string[];
  readonly memos: readonly string[];
}

export class UnsafeTransactionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeTransactionError";
  }
}

export function inspectTransaction(txBase64: string): TxInspection {
  let raw: Uint8Array;
  try {
    raw = base64ToBytes(txBase64);
  } catch {
    throw new UnsafeTransactionError("The transaction could not be read.");
  }
  if (raw.length === 0 || raw.length > TX_SIZE_LIMIT) throw new UnsafeTransactionError("The transaction has an invalid size.");
  let check: ReturnType<typeof checkTransactionPrograms>;
  let signers: string[];
  const memos: string[] = [];
  try {
    check = checkTransactionPrograms(raw);
    const tx = getTransactionDecoder().decode(raw);
    signers = Object.keys(tx.signatures);
    const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
    if (!("instructions" in msg)) throw new UnsafeTransactionError("This transaction uses an unsupported format.");
    const keys = msg.staticAccounts.map(String);
    const text = getUtf8Decoder();
    for (const ix of msg.instructions) {
      if (keys[ix.programAddressIndex] === MEMO_PROGRAM && ix.data) memos.push(text.decode(ix.data));
    }
  } catch (err) {
    if (err instanceof UnsafeTransactionError) throw err;
    throw new UnsafeTransactionError("The transaction could not be read.");
  }
  const feePayer = signers[0];
  if (!feePayer) throw new UnsafeTransactionError("The transaction has no fee payer.");
  return {
    bytes: raw.length,
    feePayer,
    signers,
    programs: check.programs,
    programLabels: check.programs.map((p) => ALLOWED_PROGRAMS[p] ?? `Unknown (${p.slice(0, 4)}…${p.slice(-4)})`),
    memos,
  };
}

export interface VerifyOptions {
  /**
   * Signers besides the wallet that may appear: a list of addresses, or `{ count }` for co-signers
   * the server names but the client can't know (Phoenix's onboarder on the register tx).
   */
  readonly extraSigners?: readonly string[] | { readonly count: number };
  /** Memo the transaction must carry (bet and cash-out transactions). */
  readonly memo?: string;
}

/** Throws {@link UnsafeTransactionError} unless the transaction is safe to hand to this wallet. */
export function verifyTransactionForWallet(txBase64: string, wallet: string, opts: VerifyOptions = {}): TxInspection {
  const t = inspectTransaction(txBase64);
  const unknown = t.programs.filter((p) => !Object.hasOwn(ALLOWED_PROGRAMS, p));
  if (unknown.length > 0) throw new UnsafeTransactionError("This transaction calls a program outside Before's allow-list, so we won't ask you to sign it.");
  if (t.feePayer !== wallet) throw new UnsafeTransactionError("This transaction was built for another wallet.");
  const extra = opts.extraSigners ?? [];
  const others = t.signers.filter((s) => s !== wallet);
  const unexpected = "count" in extra ? others.length > extra.count : others.some((s) => !extra.includes(s));
  if (unexpected) throw new UnsafeTransactionError("This transaction asks for an unexpected signer.");
  if (opts.memo !== undefined && !t.memos.includes(opts.memo)) throw new UnsafeTransactionError("This transaction does not belong to this bet.");
  return t;
}
