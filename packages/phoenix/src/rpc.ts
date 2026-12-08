/**
 * Minimal Solana JSON-RPC client for what the composer needs (PLAN §7.2): latest blockhash,
 * simulateTransaction (sigVerify false, replaceRecentBlockhash true), address-lookup-table
 * reads, and Helius `getPriorityFeeEstimate`. Read/simulate only: there is deliberately no submit
 * method here (submitting user-signed transactions is the web submit route's job).
 *
 * Endpoint choice (env-driven, see ./tx-config.ts): HELIUS_RPC_URL → ORBITFLARE_RPC_URL →
 * the public mainnet endpoint, which is fine for reads and simulation but rate-limited.
 */
import { base64ToBytes } from "@before/core";
import { getAddressDecoder } from "@solana/kit";
import type { FetchLike } from "./http";

export const PUBLIC_MAINNET_RPC = "https://api.mainnet-beta.solana.com" as const;

export class SolanaRpcError extends Error {
  override readonly name = "SolanaRpcError";
  constructor(
    message: string,
    readonly method: string,
    readonly code?: number,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

export interface LatestBlockhash {
  blockhash: string;
  lastValidBlockHeight: bigint;
}

export interface SimulationResult {
  ok: boolean;
  /** RPC `err` (null when ok). Instruction errors look like `{InstructionError:[i, …]}`. */
  err: unknown;
  logs: string[];
  unitsConsumed: number | undefined;
  /** Index of the failing instruction, when the error names one. */
  failedInstruction: number | undefined;
}

export interface SolanaRpcOptions {
  url: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

export interface SolanaRpc {
  readonly url: string;
  /** True when the URL is a Helius endpoint (enables getPriorityFeeEstimate). */
  readonly isHelius: boolean;
  call<T>(method: string, params: unknown[]): Promise<T>;
  getLatestBlockhash(): Promise<LatestBlockhash>;
  simulate(base64Tx: string): Promise<SimulationResult>;
  /** Addresses stored in an address lookup table; throws if the account is missing. */
  getLookupTableAddresses(table: string): Promise<string[]>;
  /** Helius only. `undefined` when the endpoint is not Helius or the estimate fails. */
  getPriorityFeeEstimate(accountKeys: readonly string[], priorityLevel?: "Low" | "Medium" | "High"): Promise<number | undefined>;
}

/** Hide API keys in URLs before logging or returning them. */
export function redactRpcUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) u.searchParams.set(k, "***");
    return u.toString().replace(/%2A/g, "*");
  } catch {
    return "<invalid url>";
  }
}

/** Address lookup table account layout: 56-byte header, then 32-byte addresses. */
export const LOOKUP_TABLE_META_SIZE = 56;

export function decodeLookupTableAddresses(data: Uint8Array): string[] {
  if (data.length < LOOKUP_TABLE_META_SIZE || (data.length - LOOKUP_TABLE_META_SIZE) % 32 !== 0) {
    throw new Error(`not an address lookup table account (${data.length} bytes)`);
  }
  const dec = getAddressDecoder();
  const out: string[] = [];
  for (let o = LOOKUP_TABLE_META_SIZE; o < data.length; o += 32) out.push(dec.decode(data.subarray(o, o + 32)));
  return out;
}

function failedIndex(err: unknown): number | undefined {
  if (err && typeof err === "object" && "InstructionError" in err) {
    const ie = (err as { InstructionError: unknown }).InstructionError;
    if (Array.isArray(ie) && typeof ie[0] === "number") return ie[0];
  }
  return undefined;
}

export function createSolanaRpc(options: SolanaRpcOptions): SolanaRpc {
  const { url, timeoutMs = 15_000 } = options;
  const doFetch: FetchLike = options.fetch ?? ((i, init) => globalThis.fetch(i, init));
  let id = 0;

  async function call<T>(method: string, params: unknown[]): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      throw new SolanaRpcError(`RPC ${method} failed to reach ${redactRpcUrl(url)}: ${(cause as Error).message}`, method);
    }
    const text = await res.text();
    let json: { result?: T; error?: { code?: number; message?: string; data?: unknown } };
    try {
      json = JSON.parse(text) as typeof json;
    } catch {
      throw new SolanaRpcError(`RPC ${method}: HTTP ${res.status}, non-JSON body`, method, res.status);
    }
    if (json.error) throw new SolanaRpcError(`RPC ${method}: ${json.error.message ?? "error"}`, method, json.error.code, json.error.data);
    if (!res.ok) throw new SolanaRpcError(`RPC ${method}: HTTP ${res.status}`, method, res.status);
    return json.result as T;
  }

  return {
    url,
    isHelius: /helius/i.test(url),
    call,

    async getLatestBlockhash() {
      const r = await call<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
      return { blockhash: r.value.blockhash, lastValidBlockHeight: BigInt(r.value.lastValidBlockHeight) };
    },

    async simulate(base64Tx) {
      const r = await call<{ value: { err: unknown; logs: string[] | null; unitsConsumed?: number } }>("simulateTransaction", [
        base64Tx,
        { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" },
      ]);
      const err = r.value.err ?? null;
      return {
        ok: err === null,
        err,
        logs: r.value.logs ?? [],
        unitsConsumed: r.value.unitsConsumed,
        failedInstruction: failedIndex(err),
      };
    },

    async getLookupTableAddresses(table) {
      const r = await call<{ value: { data: [string, string] } | null }>("getAccountInfo", [table, { encoding: "base64", commitment: "confirmed" }]);
      if (!r.value) throw new SolanaRpcError(`lookup table ${table} not found`, "getAccountInfo");
      return decodeLookupTableAddresses(base64ToBytes(r.value.data[0]));
    },

    async getPriorityFeeEstimate(accountKeys, priorityLevel = "Medium") {
      if (!/helius/i.test(url)) return undefined;
      try {
        const r = await call<{ priorityFeeEstimate?: number }>("getPriorityFeeEstimate", [
          { accountKeys: accountKeys.slice(0, 64), options: { priorityLevel } },
        ]);
        const fee = r?.priorityFeeEstimate;
        return typeof fee === "number" && Number.isFinite(fee) && fee >= 0 ? fee : undefined;
      } catch {
        return undefined;
      }
    },
  };
}
