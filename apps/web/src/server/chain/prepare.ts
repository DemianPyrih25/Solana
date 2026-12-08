/**
 * The one path every unsigned transaction takes before it is returned to a wallet (PLAN §7.3, §7.8):
 * fresh blockhash → priority fee (Helius estimate, else env fallback) → compose (v0, ALT when
 * configured) → refuse unknown programs, unexpected signers and oversize → simulate
 * (sigVerify false, replaceRecentBlockhash true) → return base64.
 *
 * Compute units: the simulation runs with a 1.4M CU probe limit, then the returned tx carries
 * `tightenedCuLimit(unitsConsumed)` (+15 % + 20k, from @before/phoenix). A fixed 350k limit is not
 * enough: Phase 0 measured ~825k CU for a live bet, which would fail with "exceeded CUs meter".
 * The probe and the final tx differ only in that one u32, so the simulation result carries over.
 */
import { SIMULATION_CU_LIMIT, tightenedCuLimit } from "@before/phoenix";
import { isWritableRole, type Instruction } from "@solana/kit";
import type { ServerDeps } from "../deps";
import { ApiError, isApiError } from "../http";
import { RpcError, RpcTransportError, type SimulationResult } from "./rpc";
import { allowListCheck, composeTransaction, DEFAULT_CU_LIMIT, TX_SIZE_LIMIT, type ComposedTx } from "./tx";

export interface PreparedTx {
  composed: ComposedTx;
  simulation: SimulationResult;
  programLabels: string[];
  cuLimit: number;
  cuPriceMicroLamports: number;
  /** Base fee (5000 lamports per signature) + priority fee. */
  feeLamports: number;
}

export interface PrepareInput {
  wallet: string;
  instructions: readonly Instruction[];
  memo?: string;
  /** Register tx: Phoenix co-signs as onboarder, so a second signer is expected. */
  extraSigners?: readonly string[];
  computeBudget?: boolean;
  /** Fixed CU limit (skips measuring). Default: measured in simulation (see header). */
  cuLimit?: number;
}

const altCache = new Map<string, { addresses: string[]; at: number }>();
const ALT_TTL_MS = 10 * 60_000;

async function lookupTable(d: Pick<ServerDeps, "env" | "rpc" | "now">) {
  const alt = d.env.altAddress;
  if (!alt) return undefined;
  const hit = altCache.get(alt);
  if (hit && d.now() - hit.at < ALT_TTL_MS) return { address: alt, addresses: hit.addresses };
  try {
    const addresses = await d.rpc.getAddressLookupTable(alt);
    if (!addresses) {
      console.warn(`[before] BEFORE_ALT_ADDRESS ${alt} not found; composing without it`);
      return undefined;
    }
    altCache.set(alt, { addresses, at: d.now() });
    return { address: alt, addresses };
  } catch (err) {
    console.warn("[before] ALT fetch failed; composing without it", (err as Error).message);
    return undefined;
  }
}

/** Maps a failed simulation to a user-facing error (program logs stay in `details`). */
export function simulationError(sim: SimulationResult): ApiError {
  const logs = sim.logs.slice(-15);
  const text = `${JSON.stringify(sim.err)} ${logs.join(" ")}`.toLowerCase();
  if (/insufficient (funds|lamports|transferable)|insufficientfunds|0x1\b/.test(text)) {
    return new ApiError(422, "NEEDS_FUNDING", "Your wallet doesn't have enough USDC for the stake, or SOL for network costs.", { err: sim.err, logs });
  }
  return new ApiError(422, "SIMULATION_FAILED", "This transaction would fail right now, so we did not send it. Nothing was charged.", { err: sim.err, logs });
}

export function rpcFailure(err: unknown): ApiError {
  if (err instanceof RpcTransportError || err instanceof RpcError) {
    return new ApiError(502, "UPSTREAM_UNAVAILABLE", "The Solana network is not answering right now. Try again shortly.", { rpc: err.message });
  }
  return isApiError(err) ? err : new ApiError(500, "INTERNAL", "Something went wrong.");
}

export async function prepareUserTx(d: Pick<ServerDeps, "env" | "rpc" | "now">, i: PrepareInput): Promise<PreparedTx> {
  const withBudget = i.computeBudget !== false;
  const measure = withBudget && i.cuLimit === undefined;
  let cuLimit = i.cuLimit ?? (measure ? SIMULATION_CU_LIMIT : DEFAULT_CU_LIMIT);
  let composed: ComposedTx;
  let compose: (limit: number) => ComposedTx;
  let cuPrice = 0;
  try {
    const writable = [
      ...new Set(i.instructions.flatMap((ix) => (ix.accounts ?? []).filter((a) => isWritableRole(a.role)).map((a) => String(a.address)))),
    ];
    const [{ blockhash, lastValidBlockHeight }, estimate, lookup] = await Promise.all([
      d.rpc.getLatestBlockhash(),
      withBudget ? d.rpc.getPriorityFeeEstimate(writable) : Promise.resolve(null),
      lookupTable(d),
    ]);
    cuPrice = withBudget ? (estimate ?? d.env.fallbackCuPriceMicroLamports) : 0;
    const price = cuPrice;
    compose = (limit: number) =>
      composeTransaction({
        feePayer: i.wallet,
        blockhash,
        lastValidBlockHeight,
        instructions: i.instructions,
        computeBudget: withBudget,
        ...(withBudget ? { cuPriceMicroLamports: price, cuLimit: limit } : {}),
        ...(i.memo !== undefined ? { memo: i.memo } : {}),
        ...(lookup ? { lookupTable: lookup } : {}),
      });
    composed = compose(cuLimit);
  } catch (err) {
    if (err instanceof RpcError || err instanceof RpcTransportError) throw rpcFailure(err);
    throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `Could not assemble the transaction: ${(err as Error).message}`);
  }

  // PLAN §7.8: refuse anything we would not ask a user to sign.
  const allowed = [i.wallet, ...(i.extraSigners ?? [])];
  if (composed.signers[0] !== i.wallet || composed.signers.some((s) => !allowed.includes(s))) {
    throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "The order builder asked for an unexpected signer, so we refused to build this transaction.", {
      signers: composed.signers,
    });
  }
  const check = allowListCheck(composed.base64);
  if (!check.ok) {
    throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "The transaction calls a program outside our allow-list, so we refused to build it.", {
      unknown: check.unknown,
    });
  }
  if (composed.bytes > TX_SIZE_LIMIT) {
    throw new ApiError(422, "SIMULATION_FAILED", "This bet does not fit in one Solana transaction yet. Try again without a deposit, or later.", {
      bytes: composed.bytes,
      alt: Boolean(d.env.altAddress),
    });
  }

  let simulation: SimulationResult;
  try {
    simulation = await d.rpc.simulate(composed.base64);
  } catch (err) {
    throw rpcFailure(err);
  }
  if (!simulation.ok) throw simulationError(simulation);
  if (measure) {
    // No measurement (null units) → keep the 350k default rather than paying for 1.4M.
    cuLimit = tightenedCuLimit(simulation.unitsConsumed ?? undefined, DEFAULT_CU_LIMIT);
    composed = compose(cuLimit);
  }

  const signatures = composed.signers.length;
  const priority = withBudget ? Math.ceil((cuPrice * cuLimit) / 1e6) : 0;
  return {
    composed,
    simulation,
    programLabels: [...check.labels],
    cuLimit: withBudget ? cuLimit : 0,
    cuPriceMicroLamports: cuPrice,
    feeLamports: 5000 * signatures + priority,
  };
}
