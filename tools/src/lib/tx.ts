/**
 * Transaction composition with @solana/kit (PLAN §7.3): v0 message, user = fee payer and sole
 * signer, ComputeBudget limit + price first, Memo last, optional compression against our ALT.
 * Pure: nothing here touches the network, so dry runs and tests can compile and measure messages
 * with a placeholder blockhash and a no-op signer.
 */
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type AddressesByLookupTableAddress,
  type Blockhash,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
  COMPUTE_BUDGET_PROGRAM_ADDRESS,
} from "@solana-program/compute-budget";
import { getAddMemoInstruction, LEGACY_MEMO_PROGRAM_ADDRESS_V3 } from "@solana-program/memo";

/**
 * SPL Memo v2 `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` (PLAN §7.3 step 6; reconciliation keys
 * on it). @solana-program/memo defaults to a newer program id, so we pin this one explicitly.
 */
export const MEMO_PROGRAM_ADDRESS = LEGACY_MEMO_PROGRAM_ADDRESS_V3;

/** Hard Solana packet limit for a serialized transaction. */
export const TX_SIZE_LIMIT = 1232;
/** Our budget (PLAN §7.3): leave room for wallet-injected instructions (Phantom Lighthouse). */
export const TX_SIZE_BUDGET = 1100;
/** Draft observation ~277k CU (PLAN §7.3); re-measured in T1. */
export const DEFAULT_CU_LIMIT = 350_000;

/** Shape of `fetchAddressesForLookupTables` output: ALT address → the addresses it holds. */
export type LookupTables = AddressesByLookupTableAddress;

export interface ComposeInput {
  readonly feePayer: TransactionSigner;
  readonly lifetime: { readonly blockhash: Blockhash; readonly lastValidBlockHeight: bigint };
  readonly instructions: readonly Instruction[];
  readonly computeUnitLimit?: number;
  /** Priority fee in micro-lamports per CU. Omit to skip the price instruction. */
  readonly computeUnitPriceMicroLamports?: bigint;
  /** e.g. `before:v1:<betId>` (PLAN §7.3 step 6). */
  readonly memo?: string;
  readonly lookupTables?: LookupTables;
  /** false: no ComputeBudget instructions (Phoenix's send-register-ixs validates the exact tx). */
  readonly computeBudget?: boolean;
}

/** Build the v0 message: [CU limit, CU price?, …instructions, Memo?], compressed against ALTs if given. */
export function composeMessage(input: ComposeInput) {
  const budget: Instruction[] = [];
  if (input.computeBudget !== false) {
    budget.push(getSetComputeUnitLimitInstruction({ units: input.computeUnitLimit ?? DEFAULT_CU_LIMIT }));
  }
  if (input.computeBudget !== false && input.computeUnitPriceMicroLamports !== undefined) {
    budget.push(getSetComputeUnitPriceInstruction({ microLamports: input.computeUnitPriceMicroLamports }));
  }
  const tail: Instruction[] = input.memo === undefined ? [] : [getAddMemoInstruction({ memo: input.memo }, { programAddress: MEMO_PROGRAM_ADDRESS })];
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(input.feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(input.lifetime, m),
    (m) => appendTransactionMessageInstructions([...budget, ...input.instructions, ...tail], m),
  );
  return input.lookupTables === undefined
    ? message
    : compressTransactionMessageUsingAddressLookupTables(message, input.lookupTables);
}

export type ComposedMessage = ReturnType<typeof composeMessage>;

export interface TxReport {
  /** Wire size in bytes, signature slots included (64 bytes each). */
  readonly bytes: number;
  readonly withinLimit: boolean;
  readonly withinBudget: boolean;
  /** Base64 wire transaction (unsigned: signature slots are zero) for inspection or simulation. */
  readonly base64: string;
  readonly signers: readonly Address[];
  readonly programs: readonly Address[];
  readonly instructionCount: number;
}

/** Compile without signing and measure. Safe offline; the base64 is the unsigned wire format. */
export function inspectMessage(message: ComposedMessage): TxReport {
  const tx = compileTransaction(message);
  const bytes = getTransactionEncoder().encode(tx).length;
  return {
    bytes,
    withinLimit: bytes <= TX_SIZE_LIMIT,
    withinBudget: bytes <= TX_SIZE_BUDGET,
    base64: getBase64EncodedWireTransaction(tx),
    signers: Object.keys(tx.signatures) as Address[],
    programs: [...new Set(message.instructions.map((ix) => ix.programAddress))],
    instructionCount: message.instructions.length,
  };
}

/** REST instruction DTO (OpenAPI `ApiInstructionResponse`; also `RegisterIxInstruction`). */
export interface ApiInstruction {
  readonly programId: string;
  readonly keys: readonly { readonly pubkey: string; readonly isSigner: boolean; readonly isWritable: boolean }[];
  readonly data: readonly number[];
}

/** Convert a REST instruction DTO into a @solana/kit instruction. Validates every address and byte. */
export function fromApiInstruction(ix: ApiInstruction): Instruction {
  const data = Uint8Array.from(ix.data, (b) => {
    if (!Number.isInteger(b) || b < 0 || b > 255) throw new Error(`instruction data byte out of range: ${b}`);
    return b;
  });
  return {
    programAddress: address(ix.programId),
    accounts: ix.keys.map((k) => ({
      address: address(k.pubkey),
      role: k.isSigner
        ? k.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER
        : k.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY,
    })),
    data,
  };
}

/** Every non-user account key in a set of instructions: candidate ALT entries (PLAN §7.3). */
export function nonSignerAccounts(instructions: readonly Instruction[]): Address[] {
  const out = new Set<Address>();
  for (const ix of instructions) {
    out.add(ix.programAddress);
    for (const meta of ix.accounts ?? []) {
      const signer = meta.role === AccountRole.READONLY_SIGNER || meta.role === AccountRole.WRITABLE_SIGNER;
      if (!signer && !("lookupTableAddress" in meta)) out.add(meta.address);
    }
  }
  return [...out];
}

export { COMPUTE_BUDGET_PROGRAM_ADDRESS };
