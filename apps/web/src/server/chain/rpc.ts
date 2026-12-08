/**
 * Minimal Solana JSON-RPC client for the bet lifecycle (PLAN §7.3 submit path, §4.9 PENDING_UNKNOWN):
 * blockhash, simulation (sigVerify off), raw send, signature statuses, memo search, ALT contents and
 * the Helius priority-fee estimate. Plain fetch so tests swap in a fake without a network.
 *
 * The server never signs: `sendRawTransaction` only relays bytes the USER's wallet already signed.
 */

export interface SimulationResult {
  readonly ok: boolean;
  readonly err: unknown;
  readonly logs: readonly string[];
  readonly unitsConsumed: number | null;
}

export type Commitment = "processed" | "confirmed" | "finalized";

export interface SignatureStatus {
  readonly slot: number;
  readonly err: unknown;
  readonly confirmationStatus: Commitment | null;
}

export interface SignatureInfo {
  readonly signature: string;
  readonly slot: number;
  readonly err: unknown;
  /** As returned by getSignaturesForAddress, e.g. "[22] before:v1:<betId>". */
  readonly memo: string | null;
  readonly blockTime: number | null;
}

export interface SolanaRpc {
  readonly url: string;
  getLatestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }>;
  getBlockHeight(): Promise<number>;
  simulate(txBase64: string): Promise<SimulationResult>;
  /** Relays a wallet-signed transaction (skipPreflight false on the first send, maxRetries 0). Returns the signature. */
  sendRawTransaction(txBase64: string, opts?: { skipPreflight?: boolean }): Promise<string>;
  getSignatureStatuses(signatures: readonly string[]): Promise<(SignatureStatus | null)[]>;
  getSignaturesForAddress(address: string, opts?: { limit?: number }): Promise<SignatureInfo[]>;
  /**
   * Fee payer (first static account key) and error of a landed transaction; null when the cluster
   * does not know it (yet). Used to prove a memo / claimed signature is the wallet's own tx: anyone
   * can send a tx that merely references a wallet and carries `before:v1:<betId>`.
   */
  getTransactionFeePayer(signature: string): Promise<{ feePayer: string; err: unknown } | null>;
  /** Addresses stored in an address lookup table, or null when the account does not exist. */
  getAddressLookupTable(address: string): Promise<string[] | null>;
  /** Helius `getPriorityFeeEstimate` (Medium). Null when unsupported or failing. */
  getPriorityFeeEstimate(accountKeys: readonly string[]): Promise<number | null>;
}

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "RpcError";
  }

  /** Preflight simulation failure on sendTransaction (the tx did NOT land). */
  get isPreflightFailure(): boolean {
    return this.code === -32002;
  }
}

/** Network failure / timeout: the request may or may not have reached the cluster. */
export class RpcTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RpcTransportError";
  }
}

export interface HttpRpcOptions {
  url: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

// ALT account layout: 56-byte header (type, deactivation slot, last extended slot, start index,
// authority option + key, padding), then 32-byte addresses.
const ALT_HEADER = 56;

export function parseAddressLookupTable(data: Uint8Array, encodeBase58: (b: Uint8Array) => string): string[] {
  if (data.length < ALT_HEADER || (data.length - ALT_HEADER) % 32 !== 0) throw new Error("not an address lookup table");
  const out: string[] = [];
  for (let o = ALT_HEADER; o < data.length; o += 32) out.push(encodeBase58(data.subarray(o, o + 32)));
  return out;
}

export function createHttpSolanaRpc(opts: HttpRpcOptions, encodeBase58: (b: Uint8Array) => string): SolanaRpc {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  let id = 0;

  async function call<T>(method: string, params: unknown[]): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(opts.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new RpcTransportError(`RPC ${method} failed: ${(err as Error).message}`);
    }
    if (!res.ok) throw new RpcTransportError(`RPC ${method} returned HTTP ${res.status}`);
    const body = (await res.json()) as { result?: T; error?: { code: number; message: string; data?: unknown } };
    if (body.error) throw new RpcError(body.error.code, body.error.message, body.error.data);
    return body.result as T;
  }

  return {
    url: opts.url,

    async getLatestBlockhash() {
      const r = await call<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [
        { commitment: "confirmed" },
      ]);
      return { blockhash: r.value.blockhash, lastValidBlockHeight: Number(r.value.lastValidBlockHeight) };
    },

    async getBlockHeight() {
      return Number(await call<number>("getBlockHeight", [{ commitment: "confirmed" }]));
    },

    async simulate(txBase64) {
      const r = await call<{ value: { err: unknown; logs: string[] | null; unitsConsumed?: number } }>("simulateTransaction", [
        txBase64,
        { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" },
      ]);
      return {
        ok: r.value.err === null || r.value.err === undefined,
        err: r.value.err ?? null,
        logs: r.value.logs ?? [],
        unitsConsumed: typeof r.value.unitsConsumed === "number" ? r.value.unitsConsumed : null,
      };
    },

    async sendRawTransaction(txBase64, o = {}) {
      return call<string>("sendTransaction", [
        txBase64,
        { encoding: "base64", skipPreflight: o.skipPreflight ?? false, preflightCommitment: "confirmed", maxRetries: 0 },
      ]);
    },

    async getSignatureStatuses(signatures) {
      if (signatures.length === 0) return [];
      const r = await call<{ value: ({ slot: number; err: unknown; confirmationStatus: Commitment | null } | null)[] }>(
        "getSignatureStatuses",
        [signatures, { searchTransactionHistory: true }],
      );
      return r.value.map((s) => (s ? { slot: s.slot, err: s.err ?? null, confirmationStatus: s.confirmationStatus ?? null } : null));
    },

    async getSignaturesForAddress(address, o = {}) {
      const r = await call<{ signature: string; slot: number; err: unknown; memo: string | null; blockTime: number | null }[]>(
        "getSignaturesForAddress",
        [address, { limit: o.limit ?? 25, commitment: "confirmed" }],
      );
      return r.map((s) => ({ signature: s.signature, slot: s.slot, err: s.err ?? null, memo: s.memo ?? null, blockTime: s.blockTime ?? null }));
    },

    async getTransactionFeePayer(signature) {
      const r = await call<{ transaction?: { message?: { accountKeys?: unknown[] } }; meta?: { err?: unknown } | null } | null>("getTransaction", [
        signature,
        { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
      ]);
      const first = r?.transaction?.message?.accountKeys?.[0];
      const feePayer = typeof first === "string" ? first : typeof (first as { pubkey?: unknown })?.pubkey === "string" ? (first as { pubkey: string }).pubkey : null;
      return feePayer ? { feePayer, err: r?.meta?.err ?? null } : null;
    },

    async getAddressLookupTable(address) {
      const r = await call<{ value: { data: [string, string] } | null }>("getAccountInfo", [address, { encoding: "base64" }]);
      if (!r.value) return null;
      return parseAddressLookupTable(Uint8Array.from(Buffer.from(r.value.data[0], "base64")), encodeBase58);
    },

    async getPriorityFeeEstimate(accountKeys) {
      try {
        const r = await call<{ priorityFeeEstimate?: number }>("getPriorityFeeEstimate", [
          { accountKeys: accountKeys.slice(0, 64), options: { priorityLevel: "Medium" } },
        ]);
        const fee = r.priorityFeeEstimate;
        return typeof fee === "number" && Number.isFinite(fee) && fee >= 0 ? Math.ceil(fee) : null;
      } catch {
        return null;
      }
    },
  };
}

/** Memo text Before attaches to every bet transaction (PLAN §7.3 step 6). */
export const betMemo = (betId: string) => `before:v1:${betId}`;
export const closeMemo = (betId: string) => `before:v1:${betId}:close`;

/** True when a getSignaturesForAddress memo field ("[len] text; [len] text") contains exactly this memo. */
export function memoMatches(field: string | null, memo: string): boolean {
  if (!field) return false;
  return field
    .split(/;\s*/)
    .map((part) => part.replace(/^\[\d+\]\s*/, "").trim())
    .some((m) => m === memo);
}

/** How many memo matches one lookup verifies (bounds getTransaction calls if someone spams memos). */
export const MEMO_MATCH_CHECKS = 5;

/**
 * The newest signature in `sigs` that carries `memo` AND was paid for by `wallet` (PLAN §7.8).
 * getSignaturesForAddress lists every tx that merely references the wallet, so a third party can
 * put `before:v1:<betId>` on chain next to a victim's address; only the fee payer proves it is the
 * wallet's own transaction (our bet/cash-out txs always have the bettor as fee payer and sole signer).
 */
export async function findOwnMemo(
  rpc: Pick<SolanaRpc, "getTransactionFeePayer">,
  wallet: string,
  sigs: readonly SignatureInfo[],
  memo: string,
): Promise<SignatureInfo | null> {
  let checked = 0;
  for (const s of sigs) {
    if (!memoMatches(s.memo, memo)) continue;
    if (++checked > MEMO_MATCH_CHECKS) break;
    const tx = await rpc.getTransactionFeePayer(s.signature).catch(() => null);
    if (tx && tx.feePayer === wallet) return s;
  }
  return null;
}

/**
 * Checks a signature a client CLAIMS is its bet / cash-out tx (Phantom signAndSend path, where we
 * never see the bytes): "ok" = landed, carries `memo` and `wallet` paid for it; "mismatch" = landed
 * but it is some other transaction; "unseen" = not visible yet (leave it to memo reconciliation).
 */
export async function verifyClaimedSignature(
  rpc: Pick<SolanaRpc, "getSignaturesForAddress" | "getTransactionFeePayer">,
  wallet: string,
  signature: string,
  memo: string,
): Promise<"ok" | "mismatch" | "unseen"> {
  const sigs = await rpc.getSignaturesForAddress(wallet, { limit: 100 });
  const entry = sigs.find((s) => s.signature === signature);
  if (!entry) return "unseen"; // not landed yet, or the address index trails the tx by a moment
  if (!memoMatches(entry.memo, memo)) return "mismatch";
  const tx = await rpc.getTransactionFeePayer(signature);
  if (!tx) return "unseen";
  return tx.feePayer === wallet ? "ok" : "mismatch";
}
