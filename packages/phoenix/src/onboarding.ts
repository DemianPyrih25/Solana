/**
 * API onboarding (PLAN §5.2 F2 step 3, https://docs.phoenix.trade/sdk/register.md):
 *
 *   1. POST /v1/exchange/build-register-ixs {traderAuthority, txFeePayer}  → instructions
 *   2. compose a v0 tx with ONLY those instructions (Phoenix validates the exact tx: no
 *      ComputeBudget, no Memo), user = fee payer → unsigned base64
 *   3. the user's wallet partially signs it (Phoenix's onboarder is the second signer)
 *   4. POST /v1/exchange/send-register-ixs {transaction, …} → Phoenix co-signs and sends
 *
 * Flight onboarding (builder-signed, no user signature) needs our onboarding key, which only the
 * operator can register (PLAN §8.1). It is not implemented here.
 */
import { assertTransactionSafe, composeBareTransaction, toKitInstruction } from "./compose";
import type { PhoenixIxClient, SendRegisterIxsResponse } from "./ix-client";
import { inspectWireTransaction, type WireInspection } from "./describe";
import type { LatestBlockhash, SimulationResult, SolanaRpc } from "./rpc";

export interface RegisterTxDeps {
  ix: Pick<PhoenixIxClient, "buildRegisterIxs" | "sendRegisterIxs">;
  rpc?: SolanaRpc;
}

export interface BuiltRegisterTx {
  base64: string;
  bytes: number;
  traderPda: string;
  /** Phoenix's onboarding signer; it signs in send-register-ixs, not the user. */
  traderOnboarder: string;
  /** Signatures the USER's wallet must add (just the wallet). */
  userSigners: string[];
  maxPositions: number;
  lastValidBlockHeight: bigint;
  simulation?: SimulationResult;
  wire: WireInspection;
  description: { summary: string; plain: string[] };
}

export async function buildRegisterTransaction(
  input: { authority: string; maxPositions?: number; blockhash?: LatestBlockhash; simulate?: boolean; signal?: AbortSignal },
  deps: RegisterTxDeps,
): Promise<BuiltRegisterTx> {
  const res = await deps.ix.buildRegisterIxs(
    { traderAuthority: input.authority, txFeePayer: input.authority, ...(input.maxPositions === undefined ? {} : { maxPositions: input.maxPositions }) },
    input.signal,
  );
  if (!input.blockhash && !deps.rpc) throw new Error("An RPC (or an explicit blockhash) is required to build the onboarding transaction.");
  const bh = input.blockhash ?? (await deps.rpc!.getLatestBlockhash());
  const tx = composeBareTransaction({
    feePayer: input.authority,
    blockhash: bh.blockhash,
    lastValidBlockHeight: bh.lastValidBlockHeight,
    instructions: res.instructions.map(toKitInstruction),
  });
  assertTransactionSafe(tx.base64, { feePayer: input.authority, extraSigners: [res.traderOnboarder] });
  const simulation = input.simulate !== false && deps.rpc ? await deps.rpc.simulate(tx.base64) : undefined;
  return {
    base64: tx.base64,
    bytes: tx.bytes,
    traderPda: res.traderPda,
    traderOnboarder: res.traderOnboarder,
    userSigners: [input.authority],
    maxPositions: res.maxPositions,
    lastValidBlockHeight: bh.lastValidBlockHeight,
    ...(simulation ? { simulation } : {}),
    wire: inspectWireTransaction(tx.base64),
    description: {
      summary: `This transaction: register a Phoenix trader account (${res.traderPda}) for this wallet; Phoenix co-signs as onboarder`,
      plain: ["Set up your Before balance (one time). The network setup cost in SOL is shown before you sign."],
    },
  };
}

/**
 * Relay the wallet-signed onboarding tx to Phoenix. Re-verifies programs and signers first, so a
 * tampered transaction is never forwarded. Never retried (Phoenix sends it).
 */
export async function submitRegisterTransaction(
  input: { authority: string; signedBase64: string; traderOnboarder: string; maxPositions?: number; signal?: AbortSignal },
  deps: Pick<RegisterTxDeps, "ix">,
): Promise<SendRegisterIxsResponse> {
  assertTransactionSafe(input.signedBase64, { feePayer: input.authority, extraSigners: [input.traderOnboarder] });
  return deps.ix.sendRegisterIxs(
    {
      transaction: input.signedBase64,
      traderAuthority: input.authority,
      txFeePayer: input.authority,
      ...(input.maxPositions === undefined ? {} : { maxPositions: input.maxPositions }),
    },
    input.signal,
  );
}
