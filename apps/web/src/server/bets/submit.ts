/**
 * POST /api/bets/:id/submit (PLAN §7.3 submit path, D10, §4.9 PENDING / PENDING_UNKNOWN).
 *
 * {signature}: Phantom `signAndSendTransaction` already sent it; we record it and watch it.
 * {signedTx}: other wallets `signTransaction`; we verify it is exactly a Before transaction for this
 * bet (fee payer = bet wallet, allow-listed programs, our memo, valid fee-payer signature), relay it
 * (skipPreflight false, maxRetries 0) and rebroadcast every 2 s until confirmed or the blockhash
 * expires. The server only relays bytes the user's wallet signed; it never signs.
 *
 * `kind: "close"` does the same for the cash-out transaction from POST /api/bets/:id/close.
 */
import { z } from "zod";
import type { BetSubmitResponse } from "@/lib/api-types";
import { track } from "../analytics";
import { RpcError, RpcTransportError, betMemo, closeMemo, verifyClaimedSignature } from "../chain/rpc";
import { allowListCheck, decodeWireTransaction, signatureOf, TxBuildError, verifyEd25519 } from "../chain/tx";
import type { ServerDeps } from "../deps";
import { ApiError } from "../http";
import { isLive, isPreOpen, type BetRecord } from "./model";
import { buildFactsOf, reconcileWallet } from "./reconcile";
import { solscanTx, toMyBetView } from "./views";

const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export const submitSchema = z
  .object({
    signature: z.string().trim().regex(SIG, "signature must be a base58 transaction signature").optional(),
    signedTx: z.string().trim().min(100).max(2400).optional(),
    /** Default: "open" while the bet is being placed, "close" once it is live. */
    kind: z.enum(["open", "close"]).optional(),
  })
  .strict()
  .refine((b) => (b.signature === undefined) !== (b.signedTx === undefined), { message: "send exactly one of signature or signedTx" });
export type SubmitInput = z.infer<typeof submitSchema>;

/** How long one request waits for confirmation (route maxDuration is 60 s). */
export const SUBMIT_WAIT = { signedTxMs: 45_000, signatureMs: 20_000, pollMs: 2_000 } as const;

type Outcome = BetSubmitResponse["outcome"];

async function lastValidFor(d: ServerDeps, bet: BetRecord, kind: "open" | "close"): Promise<number | null> {
  if (kind === "open") {
    const q = bet.quoteId ? await d.store.getQuote(bet.quoteId) : null;
    return buildFactsOf(q).lastValidBlockHeight ?? null;
  }
  const ev = (await d.store.listEvents(bet.id)).filter((e) => e.type === "close_built").at(-1);
  const v = ev?.payload?.["lastValidBlockHeight"];
  return typeof v === "number" ? v : null;
}

/** Polls status (and rebroadcasts when we hold the bytes) until confirmed / failed / expired / deadline. */
async function watch(d: ServerDeps, sig: string, wire: string | null, lastValid: number | null, budgetMs: number): Promise<{ outcome: Outcome; err?: unknown }> {
  const rounds = Math.max(1, Math.ceil(budgetMs / SUBMIT_WAIT.pollMs));
  for (let i = 0; i < rounds; i++) {
    try {
      const [st] = await d.rpc.getSignatureStatuses([sig]);
      if (st?.err) return { outcome: "failed", err: st.err };
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return { outcome: "confirmed" };
      if (!st && lastValid !== null && (await d.rpc.getBlockHeight()) > lastValid) {
        // One last status read: it may have landed in the final block.
        const [again] = await d.rpc.getSignatureStatuses([sig]);
        if (again?.err) return { outcome: "failed", err: again.err };
        if (again) return { outcome: "confirmed" };
        return { outcome: "expired" };
      }
    } catch {
      /* transient RPC failure: keep waiting */
    }
    if (i === rounds - 1) break;
    await d.sleep(SUBMIT_WAIT.pollMs);
    if (wire) await d.rpc.sendRawTransaction(wire, { skipPreflight: true }).catch(() => undefined);
  }
  return { outcome: "pending" };
}

function verifySignedTx(bet: BetRecord, signedTx: string, memo: string): string {
  let decoded;
  try {
    decoded = decodeWireTransaction(signedTx);
  } catch (err) {
    throw new ApiError(400, "TX_MISMATCH", `That is not a valid signed transaction: ${(err as TxBuildError).message}`);
  }
  if (decoded.feePayer !== bet.wallet) throw new ApiError(400, "TX_MISMATCH", "The transaction was signed by another wallet.");
  const programs = allowListCheck(signedTx);
  if (!programs.ok) throw new ApiError(400, "TX_MISMATCH", "The transaction calls a program outside our allow-list.", { unknown: programs.unknown });
  if (!decoded.memos.includes(memo)) throw new ApiError(400, "TX_MISMATCH", "This transaction does not belong to this bet.");
  for (const s of decoded.signatures) {
    if (!s.signature || !verifyEd25519(s.signer, decoded.messageBytes, s.signature)) {
      throw new ApiError(400, "BAD_SIGNATURE", "The transaction is not fully signed by the wallet.");
    }
  }
  const sig = signatureOf(decoded);
  if (!sig) throw new ApiError(400, "BAD_SIGNATURE", "The transaction is not signed.");
  return sig;
}

export async function submitBet(d: ServerDeps, betId: string, input: SubmitInput): Promise<BetSubmitResponse> {
  let bet = await d.store.getBet(betId);
  if (!bet) throw new ApiError(404, "NOT_FOUND", "Bet not found.");
  const kind = input.kind ?? (isPreOpen(bet.status) || (input.signature !== undefined && input.signature === bet.openSig) ? "open" : "close");
  const memo = kind === "open" ? betMemo(bet.id) : closeMemo(bet.id);

  // State gate (idempotent for the same signature).
  const known = kind === "open" ? bet.openSig : bet.closeSig;
  if (kind === "open" && !isPreOpen(bet.status)) {
    if (input.signature && input.signature === bet.openSig) return respond(d, bet, kind, "confirmed", "Your bet is already placed.");
    throw new ApiError(409, "INVALID_STATE", "This bet was already submitted or settled.");
  }
  if (kind === "close") {
    if (!isLive(bet.status)) throw new ApiError(409, "INVALID_STATE", "This bet is not open.");
    if (!(await d.store.listEvents(bet.id)).some((e) => e.type === "close_built")) {
      throw new ApiError(409, "INVALID_STATE", "Ask for a cash-out transaction first.");
    }
  }

  // A bare signature (Phantom signAndSend) is only a claim: we never saw the bytes, and anyone can
  // read bet ids from GET /api/me/bets. Nothing is recorded until the chain proves it (§7.8).
  if (input.signature !== undefined && input.signature !== known) return submitClaimed(d, bet, kind, memo, input.signature);

  let sig: string;
  let wire: string | null = null;
  if (input.signedTx) {
    sig = verifySignedTx(bet, input.signedTx, memo);
    wire = input.signedTx;
  } else {
    sig = input.signature!;
  }
  if (known && known !== sig) {
    const st = await d.rpc.getSignatureStatuses([known]).catch(() => [null]);
    if (st[0] && !st[0].err) throw new ApiError(409, "CONFLICT", "Another transaction for this bet is already on its way.");
  }

  const patch = kind === "open" ? { openSig: sig, submitMode: (wire ? "server" : "wallet") as "server" | "wallet" } : { closeSig: sig };
  const updated = await d.store.updateBet(bet.id, patch, [bet.status]);
  if (!updated) throw new ApiError(409, "CONFLICT", "This bet changed while you were signing. Refresh and try again.");
  bet = updated;
  await d.store.appendEvent({ betId: bet.id, type: kind === "open" ? "submitted" : "close_submitted", sig, payload: { mode: wire ? "server" : "wallet" } });
  if (kind === "open") await track(d, "bet_signed", { wallet: bet.wallet, props: { mode: wire ? "server" : "wallet", symbol: bet.symbol } });

  const lastValid = await lastValidFor(d, bet, kind);

  if (wire) {
    try {
      await d.rpc.sendRawTransaction(wire, { skipPreflight: false });
    } catch (err) {
      // Preflight refuses a re-send of a tx that already landed ("already processed"): look the
      // signature up before calling it failed, or a live position would be marked FAILED_OPEN.
      const [seen] = err instanceof RpcError ? await d.rpc.getSignatureStatuses([sig]).catch(() => [null]) : [null];
      if (err instanceof RpcError && !seen) {
        // Preflight/validation refused it: nothing landed.
        return fail(d, bet, kind, sig, { rpc: err.message, data: err.data ?? null }, "This transaction would fail right now, so it was not sent. Nothing was charged.");
      }
      if (!(err instanceof RpcError) && !(err instanceof RpcTransportError)) throw err;
      // Transport failure: it may or may not have reached the cluster (§4.9 PENDING_UNKNOWN).
      if (kind === "open" && !seen) {
        const u = await d.store.updateBet(bet.id, { status: "PENDING_UNKNOWN" }, [bet.status]);
        if (u) bet = u;
      }
    }
  }

  const w = await watch(d, sig, wire, lastValid, wire ? SUBMIT_WAIT.signedTxMs : SUBMIT_WAIT.signatureMs);
  if (w.outcome === "failed") return fail(d, bet, kind, sig, { err: w.err }, "The transaction failed on chain. Nothing was charged beyond the network fee.");
  if (w.outcome === "expired") {
    return fail(d, bet, kind, sig, { reason: "blockhash expired" }, "Network busy: the transaction expired before it landed. Nothing was charged. Try again.");
  }
  if (w.outcome === "pending") {
    if (kind === "open" && bet.status === "PENDING") {
      const u = await d.store.updateBet(bet.id, { status: "PENDING_UNKNOWN" }, ["PENDING"]);
      if (u) bet = u;
    }
    return respond(d, bet, kind, "pending", kind === "open" ? "Checking your bet…" : "Checking your cash-out…");
  }

  return confirmed(d, bet, kind, sig);
}

/** Confirmed: reconcile now to read the position (entry, q, subaccount) or the settlement. */
async function confirmed(d: ServerDeps, bet: BetRecord, kind: "open" | "close", sig: string): Promise<BetSubmitResponse> {
  if (kind === "close") await d.store.appendEvent({ betId: bet.id, type: "close_confirmed", sig });
  await reconcileWallet(d, bet.wallet).catch(() => null);
  bet = (await d.store.getBet(bet.id)) ?? bet;
  if (kind === "open") {
    if (isPreOpen(bet.status)) {
      // Reconcile could not reach Phoenix; the chain says confirmed.
      const u = await d.store.updateBet(bet.id, { status: "OPEN", openedAt: new Date(d.now()) }, [bet.status]);
      if (u) bet = u;
      await d.store.appendEvent({ betId: bet.id, type: "confirmed", sig });
    }
    await track(d, "bet_confirmed", { wallet: bet.wallet, props: { symbol: bet.symbol, canary: bet.isCanary } });
  }
  return respond(d, bet, kind, "confirmed", kind === "open" ? "Your bet is live." : closeMessage(bet));
}

/** A confirmed cash-out tx can still lose the race to a trigger: say what actually settled. */
function closeMessage(bet: BetRecord): string {
  switch (bet.status) {
    case "WON":
      return "Your target was reached first, so the bet settled as a win. Your money is in your Before balance.";
    case "LOST_STOP":
      return "Your stop was reached first, so the bet settled at the stop. Your money is in your Before balance.";
    case "LOST_LIQUIDATED":
    case "CLOSED_BY_EXCHANGE":
    case "CLOSED_EXTERNALLY":
    case "ERROR_REVERSED":
      return "The bet was already closed before your cash-out landed. See My bets for what came back.";
    default:
      return "Cashed out. Your money is in your Before balance.";
  }
}

/**
 * {signature} path (D10, Phantom signAndSend). The claim is recorded only after the chain shows a
 * tx with that signature, paid for by the bet's wallet, carrying this bet's memo. Until then the bet
 * state is untouched (except PENDING → PENDING_UNKNOWN, which only means "checking"), so a forged
 * or mistyped signature can neither open nor fail someone's bet; memo reconciliation (cron and
 * reconcile-on-read) still finds the real tx if the client never reports it.
 */
async function submitClaimed(d: ServerDeps, bet: BetRecord, kind: "open" | "close", memo: string, sig: string): Promise<BetSubmitResponse> {
  await d.store.appendEvent({ betId: bet.id, type: kind === "open" ? "signature_claimed" : "close_signature_claimed", sig, payload: { mode: "wallet" } });
  const w = await watch(d, sig, null, await lastValidFor(d, bet, kind), SUBMIT_WAIT.signatureMs);
  const verdict = w.outcome === "confirmed" || w.outcome === "failed" ? await verifyClaimedSignature(d.rpc, bet.wallet, sig, memo).catch(() => "unseen" as const) : "unseen";
  if (verdict === "mismatch") {
    throw new ApiError(400, "TX_MISMATCH", "That signature is not this bet's transaction from your wallet.");
  }
  if (verdict === "unseen") {
    if (kind === "open" && bet.status === "PENDING") {
      const u = await d.store.updateBet(bet.id, { status: "PENDING_UNKNOWN" }, ["PENDING"]);
      if (u) bet = u;
    }
    if (w.outcome === "expired") {
      return respond(d, bet, kind, "expired", "Network busy: the transaction expired before it landed. Nothing was charged. Try again.", sig);
    }
    return respond(d, bet, kind, "pending", kind === "open" ? "Checking your bet…" : "Checking your cash-out…", sig);
  }

  // Verified: the wallet's own tx for this bet. Record it, then the usual outcome handling.
  const known = kind === "open" ? bet.openSig : bet.closeSig;
  if (known && known !== sig) {
    const st = await d.rpc.getSignatureStatuses([known]).catch(() => [null]);
    if (st[0] && !st[0].err) throw new ApiError(409, "CONFLICT", "Another transaction for this bet is already on its way.");
  }
  const patch = kind === "open" ? { openSig: sig, submitMode: "wallet" as const } : { closeSig: sig };
  const updated = await d.store.updateBet(bet.id, patch, [bet.status]);
  if (!updated) throw new ApiError(409, "CONFLICT", "This bet changed while you were signing. Refresh and try again.");
  bet = updated;
  await d.store.appendEvent({ betId: bet.id, type: kind === "open" ? "submitted" : "close_submitted", sig, payload: { mode: "wallet" } });
  if (kind === "open") await track(d, "bet_signed", { wallet: bet.wallet, props: { mode: "wallet", symbol: bet.symbol } });
  if (w.outcome === "failed") return fail(d, bet, kind, sig, { err: w.err }, "The transaction failed on chain. Nothing was charged beyond the network fee.");
  return confirmed(d, bet, kind, sig);
}

async function fail(d: ServerDeps, bet: BetRecord, kind: "open" | "close", sig: string, detail: Record<string, unknown>, message: string): Promise<BetSubmitResponse> {
  if (kind === "open") {
    const u = await d.store.updateBet(bet.id, { status: "FAILED_OPEN" }, [bet.status]);
    if (!u) {
      // Someone else (the reconciler) moved it first, e.g. to OPEN: report the real state.
      const cur = (await d.store.getBet(bet.id)) ?? bet;
      return respond(d, cur, kind, cur.status === "FAILED_OPEN" ? "failed" : "pending", cur.status === "FAILED_OPEN" ? message : "Checking your bet…", sig);
    }
    bet = u;
    await d.store.appendEvent({ betId: bet.id, type: "open_failed", sig, payload: toPlain(detail) });
    await track(d, "bet_failed", { wallet: bet.wallet, props: { reason: String(detail["reason"] ?? detail["rpc"] ?? "failed").slice(0, 120) } });
  } else {
    await d.store.appendEvent({ betId: bet.id, type: "close_failed", sig, payload: toPlain(detail) });
    const u = await d.store.updateBet(bet.id, { closeSig: null }, [bet.status]);
    if (u) bet = u;
  }
  return respond(d, bet, kind, detail["reason"] === "blockhash expired" ? "expired" : "failed", message, sig);
}

function toPlain(v: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) ?? "{}");
}

async function respond(
  d: ServerDeps,
  bet: BetRecord,
  kind: "open" | "close",
  outcome: Outcome,
  message: string,
  sigOverride?: string,
): Promise<BetSubmitResponse> {
  const quote = bet.quoteId ? await d.store.getQuote(bet.quoteId) : null;
  const sig = kind === "open" ? bet.openSig : bet.closeSig;
  let view = null;
  try {
    view = toMyBetView(bet, quote, null, d.now());
  } catch {
    view = null;
  }
  const signature = sigOverride ?? sig;
  return { betId: bet.id, kind, status: bet.status, signature, outcome, solscanUrl: solscanTx(signature), message, bet: view };
}
