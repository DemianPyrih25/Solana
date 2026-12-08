/**
 * POST /api/onboard (PLAN §5.2 F2): make sure the wallet has a Phoenix trader account.
 *
 * 1. Already registered → {status: "registered"} (recorded as `preexisting` the first time).
 * 2. Not whitelisted → 403 "Phoenix isn't accepting new accounts from this wallet right now".
 * 3. FLIGHT_ONBOARDING=1 and a Flight onboarder is wired in → Before onboards the wallet and pays
 *    (the user does not sign). Any failure falls back to API onboarding with an ops incident.
 * 4. API onboarding: `build-register-ixs` → unsigned tx for the wallet ({status: "needs_signature"});
 *    the client posts it back signed ({signedTx}) and Phoenix co-signs as onboarder and sends it
 *    (`send-register-ixs`). One extra signature.
 */
import { z } from "zod";
import type { OnboardResponse } from "@/lib/api-types";
import { track } from "./analytics";
import { requireAttested, walletSchema } from "./attest";
import { PhoenixBuildError } from "./chain/phoenix-trading";
import { prepareUserTx } from "./chain/prepare";
import { decodeWireTransaction, fromApiInstruction, TxBuildError, verifyEd25519, allowListCheck } from "./chain/tx";
import type { ServerDeps } from "./deps";
import { ApiError } from "./http";

/** Flight onboarding (Before's onboarding key signs and pays). Wired in only once Phase 0 sets it up. */
export interface FlightOnboarder {
  onboard(wallet: string): Promise<{ signature: string; rentPaidLamports?: bigint | null }>;
}

export const onboardSchema = z
  .object({
    wallet: walletSchema,
    signedTx: z.string().trim().min(100).max(2400).optional(),
  })
  .strict();
export type OnboardInput = z.infer<typeof onboardSchema>;

function phoenixError(err: unknown): never {
  if (err instanceof PhoenixBuildError && err.refused) throw new ApiError(422, "TX_REJECTED", `Phoenix refused the account setup: ${err.message}`);
  if (err instanceof PhoenixBuildError) throw new ApiError(502, "UPSTREAM_UNAVAILABLE", "Phoenix is unavailable right now. Try again shortly.");
  throw err;
}

export async function onboard(d: ServerDeps, input: OnboardInput): Promise<OnboardResponse> {
  const { wallet } = input;
  await requireAttested(d, wallet);
  const now = new Date(d.now());

  let view: Awaited<ReturnType<typeof d.trading.traderView>>;
  try {
    view = await d.trading.traderView(wallet);
  } catch (err) {
    phoenixError(err);
  }
  if (view.registered) {
    const existing = await d.store.getTraderAccount(wallet);
    if (!existing) await d.store.upsertTraderAccount({ wallet, registeredVia: "preexisting", onboardSig: null, rentPaidLamports: null, at: now });
    return { wallet, status: "registered", via: existing?.registeredVia ?? "preexisting", message: "Your Before balance is ready." };
  }

  // Step 2 of API onboarding: relay the user-signed register tx to Phoenix.
  if (input.signedTx) {
    let decoded;
    try {
      decoded = decodeWireTransaction(input.signedTx);
    } catch (err) {
      throw new ApiError(400, "TX_MISMATCH", `That is not a valid signed transaction: ${(err as TxBuildError).message}`);
    }
    if (decoded.feePayer !== wallet) throw new ApiError(400, "TX_MISMATCH", "The transaction was signed by another wallet.");
    const programs = allowListCheck(input.signedTx);
    if (!programs.ok) throw new ApiError(400, "TX_MISMATCH", "The transaction calls a program outside our allow-list.", { unknown: programs.unknown });
    const mine = decoded.signatures.find((s) => s.signer === wallet);
    if (!mine?.signature || !verifyEd25519(wallet, decoded.messageBytes, mine.signature)) {
      throw new ApiError(400, "BAD_SIGNATURE", "The transaction is not signed by this wallet.");
    }
    let res: { signature: string };
    try {
      res = await d.trading.sendRegisterIxs({ transaction: input.signedTx, traderAuthority: wallet, txFeePayer: wallet });
    } catch (err) {
      phoenixError(err);
    }
    await d.store.upsertTraderAccount({ wallet, registeredVia: "api", onboardSig: res.signature, rentPaidLamports: null, at: now });
    await track(d, "onboard_done", { wallet, props: { via: "api" } });
    return { wallet, status: "submitted", via: "api", signature: res.signature, message: "Setting up your betting balance (one time)…" };
  }

  let invite: { whitelisted: boolean };
  try {
    invite = await d.trading.inviteCheck(wallet);
  } catch (err) {
    phoenixError(err);
  }
  if (!invite.whitelisted) {
    throw new ApiError(403, "NOT_WHITELISTED", "Phoenix isn't accepting new accounts from this wallet right now. Contact support if this looks wrong.");
  }
  await track(d, "onboard_start", { wallet, props: { flight: d.env.flightOnboarding && d.flightOnboarder !== null } });

  if (d.env.flightOnboarding && d.flightOnboarder) {
    try {
      const r = await d.flightOnboarder.onboard(wallet);
      await d.store.upsertTraderAccount({ wallet, registeredVia: "flight", onboardSig: r.signature, rentPaidLamports: r.rentPaidLamports ?? null, at: now });
      await track(d, "onboard_done", { wallet, props: { via: "flight" } });
      return { wallet, status: "registered", via: "flight", signature: r.signature, message: "Setting up your betting balance (one time)…" };
    } catch (err) {
      await d.store.insertIncident({ kind: "flight_onboarding_failed", betId: null, detail: { wallet, error: (err as Error).message }, at: now });
    }
  } else if (d.env.flightOnboarding) {
    await d.store.insertIncident({ kind: "flight_onboarding_unavailable", betId: null, detail: { wallet }, at: now });
  }

  // API onboarding (§5.2 F2 step 3): the wallet signs, Phoenix co-signs as onboarder and sends.
  let built: Awaited<ReturnType<typeof d.trading.buildRegisterIxs>>;
  try {
    built = await d.trading.buildRegisterIxs({ traderAuthority: wallet, txFeePayer: wallet });
  } catch (err) {
    phoenixError(err);
  }
  let instructions;
  try {
    instructions = built.instructions.map(fromApiInstruction);
  } catch (err) {
    throw new ApiError(502, "UPSTREAM_UNAVAILABLE", `Phoenix returned an unusable instruction: ${(err as Error).message}`);
  }
  // Phoenix's send-register-ixs validates the exact tx: no ComputeBudget, no memo.
  const prepared = await prepareUserTx(d, { wallet, instructions, computeBudget: false, extraSigners: [built.traderOnboarder] });
  return {
    wallet,
    status: "needs_signature",
    via: "api",
    tx: prepared.composed.base64,
    message: "Sign once to set up your Before balance. Phoenix co-signs and sends it.",
  };
}
