/**
 * Live-run pipeline (operator only; never run by CI or by an agent):
 * compose → print (bytes, programs, base64) → refuse unknown programs → simulate (sigVerify off)
 * → type YES → sign with the test keypair → send (skipPreflight false, maxRetries 0) → rebroadcast
 * every 2 s until confirmed or the blockhash expires → print the Explorer link.
 */
import {
  createSolanaRpc,
  fetchAddressesForLookupTables,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  isWritableRole,
  signTransactionMessageWithSigners,
  address,
  type Address,
  type Base64EncodedWireTransaction,
  type Instruction,
  type KeyPairSigner,
  type Signature,
} from "@solana/kit";
import { requireYes } from "./confirm";
import { toJson } from "./json";
import { classifyPrograms } from "./rise";
import { composeMessage, inspectMessage, type LookupTables, type TxReport } from "./tx";

export type Rpc = ReturnType<typeof createSolanaRpc>;

export interface LiveContext {
  readonly rpc: Rpc;
  readonly rpcUrl: string;
  readonly signer: KeyPairSigner;
  readonly lookupTables?: LookupTables;
  /** Fallback priority fee if the Helius estimate fails (µlamports/CU). */
  readonly fallbackCuPrice: bigint;
}

export const explorerTx = (sig: string) => `https://solscan.io/tx/${sig}`;

export async function loadLookupTables(rpc: Rpc, alt: string | undefined): Promise<LookupTables | undefined> {
  if (alt === undefined) return undefined;
  return fetchAddressesForLookupTables([address(alt)], rpc);
}

/**
 * Helius `getPriorityFeeEstimate` (priorityLevel "Medium", PLAN §7.3 step 2) for the accounts the
 * tx write-locks. Returns undefined when the RPC is not Helius or the call fails.
 */
export async function heliusPriorityFee(rpcUrl: string, accountKeys: readonly string[]): Promise<bigint | undefined> {
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "before-spike",
        method: "getPriorityFeeEstimate",
        params: [{ accountKeys: accountKeys.slice(0, 64), options: { priorityLevel: "Medium" } }],
      }),
    });
    const json = (await res.json()) as { result?: { priorityFeeEstimate?: number } };
    const fee = json.result?.priorityFeeEstimate;
    return typeof fee === "number" && Number.isFinite(fee) ? BigInt(Math.ceil(fee)) : undefined;
  } catch {
    return undefined;
  }
}

export function printReport(label: string, report: TxReport): void {
  const { labels, unknown } = classifyPrograms(report.programs);
  console.log(`\n── tx: ${label}`);
  console.log(`   bytes ${report.bytes} (limit 1232: ${report.withinLimit ? "ok" : "OVER"}; budget 1100: ${report.withinBudget ? "ok" : "over"})`);
  console.log(`   instructions ${report.instructionCount}; programs ${labels.join(", ")}`);
  console.log(`   signers ${report.signers.join(", ")}`);
  if (unknown.length > 0) console.log(`   !! programs outside the PLAN §7.8 allow-list: ${unknown.join(", ")}`);
  console.log(`   base64 (unsigned):\n${report.base64}`);
}

export interface SimulationResult {
  readonly ok: boolean;
  readonly unitsConsumed?: bigint;
  readonly err?: unknown;
  readonly logs: readonly string[];
}

export async function simulate(rpc: Rpc, base64: string): Promise<SimulationResult> {
  const { value } = await rpc
    .simulateTransaction(base64 as Base64EncodedWireTransaction, {
      encoding: "base64",
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: "confirmed",
    })
    .send();
  const result: { ok: boolean; logs: readonly string[]; unitsConsumed?: bigint; err?: unknown } = {
    ok: value.err === null,
    logs: value.logs ?? [],
  };
  if (value.unitsConsumed !== undefined) result.unitsConsumed = value.unitsConsumed;
  if (value.err !== null) result.err = value.err;
  return result;
}

function printSimulation(sim: SimulationResult): void {
  console.log(`   simulation: ${sim.ok ? "OK" : "FAILED"}; CU consumed ${sim.unitsConsumed ?? "?"}`);
  if (!sim.ok) console.log(`   error: ${toJson(sim.err, 0)}`);
  const tail = sim.logs.slice(-12);
  if (tail.length > 0) console.log(`   last logs:\n     ${tail.join("\n     ")}`);
}

async function confirmSignature(rpc: Rpc, sig: Signature, wire: Base64EncodedWireTransaction, lastValid: bigint): Promise<"confirmed" | "failed" | "expired"> {
  for (;;) {
    const { value } = await rpc.getSignatureStatuses([sig]).send();
    const status = value[0];
    if (status?.err) return "failed";
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return "confirmed";
    const height = await rpc.getBlockHeight({ commitment: "confirmed" }).send();
    if (height > lastValid) return "expired";
    await new Promise((r) => setTimeout(r, 2000));
    await rpc.sendTransaction(wire, { encoding: "base64", skipPreflight: true, maxRetries: 0n }).send().catch(() => undefined);
  }
}

export interface SentTx {
  readonly label: string;
  readonly report: TxReport;
  readonly simulation: SimulationResult;
  readonly signature?: string;
  readonly outcome: "confirmed" | "failed" | "expired" | "not-sent";
}

export interface SendOptions {
  readonly memo?: string;
  readonly computeUnitLimit?: number;
  /** Send even when simulation fails (T4 wants the on-chain failure). Still asks YES. */
  readonly sendIfSimulationFails?: boolean;
  /** Programs allowed in addition to the PLAN §7.8 bet allow-list (create-alt: the ALT program). */
  readonly extraPrograms?: readonly Address[];
}

/**
 * The only function in tools/ that signs and sends. Asks YES for this specific transaction after
 * printing it; refuses outright if any program is outside the allow-list.
 */
export async function composeSimulateAndMaybeSend(
  ctx: LiveContext,
  label: string,
  instructions: readonly Instruction[],
  options: SendOptions = {},
): Promise<SentTx> {
  const writable = [
    ...new Set(instructions.flatMap((ix) => (ix.accounts ?? []).filter((a) => isWritableRole(a.role)).map((a) => a.address as string))),
  ];
  const cuPrice = (await heliusPriorityFee(ctx.rpcUrl, writable)) ?? ctx.fallbackCuPrice;
  const { value: lifetime } = await ctx.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const message = composeMessage({
    feePayer: ctx.signer,
    lifetime,
    instructions,
    computeUnitPriceMicroLamports: cuPrice,
    ...(options.memo === undefined ? {} : { memo: options.memo }),
    ...(options.computeUnitLimit === undefined ? {} : { computeUnitLimit: options.computeUnitLimit }),
    ...(ctx.lookupTables === undefined ? {} : { lookupTables: ctx.lookupTables }),
  });
  const report = inspectMessage(message);
  printReport(label, report);
  console.log(`   priority fee ${cuPrice} µlamports/CU`);
  const unknown = classifyPrograms(report.programs).unknown.filter((p) => !(options.extraPrograms ?? []).includes(p));
  if (unknown.length > 0) {
    console.log("   REFUSING to sign: unknown program(s). Nothing was sent.");
    return { label, report, simulation: { ok: false, logs: [] }, outcome: "not-sent" };
  }
  if (report.signers.some((s) => s !== ctx.signer.address)) {
    console.log("   REFUSING to sign: the tx needs a signer other than the test wallet. Nothing was sent.");
    return { label, report, simulation: { ok: false, logs: [] }, outcome: "not-sent" };
  }
  if (!report.withinLimit) {
    console.log("   Over 1232 bytes: cannot be sent. Record the size; try --alt or path C.");
    return { label, report, simulation: { ok: false, logs: [] }, outcome: "not-sent" };
  }
  const simulation = await simulate(ctx.rpc, report.base64);
  printSimulation(simulation);
  if (!simulation.ok && options.sendIfSimulationFails !== true) {
    console.log("   Simulation failed: not sending. Record the error above.");
    return { label, report, simulation, outcome: "not-sent" };
  }
  try {
    await requireYes(`Send "${label}" from ${ctx.signer.address} to MAINNET?`, label);
  } catch (e) {
    console.log(`   ${(e as Error).message}`);
    return { label, report, simulation, outcome: "not-sent" };
  }
  const signed = await signTransactionMessageWithSigners(message);
  const wire = getBase64EncodedWireTransaction(signed);
  const signature = getSignatureFromTransaction(signed);
  console.log(`   signed base64:\n${wire}`);
  await ctx.rpc
    .sendTransaction(wire, { encoding: "base64", skipPreflight: options.sendIfSimulationFails === true, maxRetries: 0n })
    .send();
  console.log(`   sent ${signature}; confirming…`);
  const outcome = await confirmSignature(ctx.rpc, signature, wire, lifetime.lastValidBlockHeight);
  console.log(`   ${outcome.toUpperCase()}: ${explorerTx(signature)}`);
  return { label, report, simulation, signature, outcome };
}
