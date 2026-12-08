/**
 * API onboarding of a test wallet (PLAN §8.1 step 1, T1 precondition "freshly onboarded wallet"):
 * POST /v1/exchange/build-register-ixs → compose (test wallet pays) → partially sign with the
 * test wallet → POST /v1/exchange/send-register-ixs (Phoenix's onboarder co-signs and sends).
 */
import {
  getBase64EncodedWireTransaction,
  partiallySignTransactionMessageWithSigners,
  signature as toSignature,
} from "@solana/kit";
import { requireYes } from "../lib/confirm";
import { errorMessage } from "../lib/json";
import { explorerTx, printReport, simulate } from "../lib/live";
import { classifyPrograms } from "../lib/rise";
import { saveRun } from "../lib/runlog";
import { composeMessage, fromApiInstruction, inspectMessage } from "../lib/tx";
import type { SpikeOptions } from "./options";
import { dryRunBanner, heading, printRequest } from "./print";
import { openLiveSession } from "./session";

export function dryRunOnboard(opts: SpikeOptions): void {
  dryRunBanner();
  const wallet = opts.authority ?? "<test wallet>";
  heading("Onboard (API onboarding, pdaIndex 0)");
  printRequest("GET", `/v1/trader/state/${wallet}?traderPdaIndex=0   (skip if subaccounts already exist)`);
  printRequest("POST", "/v1/exchange/build-register-ixs", { traderAuthority: wallet, txFeePayer: wallet });
  console.log("Compose v0 with ONLY the returned instructions (no ComputeBudget/Memo: Phoenix validates the tx),");
  console.log("print it, simulate (sigVerify false), type YES, partially sign with the test wallet, then:");
  printRequest("POST", "/v1/exchange/send-register-ixs", { transaction: "<base64>", traderAuthority: wallet, txFeePayer: wallet });
  console.log("\nRecord: onboarding signature (use it for T3 rent), lamports paid, whether Flight onboarding was needed instead.");
}

export async function liveOnboard(opts: SpikeOptions): Promise<void> {
  const s = await openLiveSession(opts, "onboard");
  const state = await s.phx.getTraderState(s.authority, { traderPdaIndex: 0 }).catch(() => undefined);
  if (state !== undefined && state.snapshot.subaccounts.length > 0) {
    console.log("Already onboarded (trader state has subaccounts). Nothing to do.");
    return;
  }
  const req = { traderAuthority: s.authority, txFeePayer: s.authority };
  printRequest("POST", "/v1/exchange/build-register-ixs", req);
  const built = await s.rise.api.exchange().buildRegisterIxs(req);
  console.log(`traderPda ${built.traderPda} · onboarder ${built.traderOnboarder} · maxPositions ${built.maxPositions} · includeRegisterTrader ${built.includeRegisterTrader}`);
  const { value: lifetime } = await s.ctx.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const message = composeMessage({
    feePayer: s.ctx.signer,
    lifetime,
    instructions: built.instructions.map(fromApiInstruction),
    computeBudget: false,
  });
  const report = inspectMessage(message);
  printReport("onboard (register trader)", report);
  const { unknown } = classifyPrograms(report.programs);
  const extraSigners = report.signers.filter((x) => x !== s.authority);
  if (unknown.length > 0 || extraSigners.some((x) => x !== built.traderOnboarder)) {
    console.log("REFUSING: unexpected program or signer. Nothing was sent.");
    return;
  }
  const sim = await simulate(s.ctx.rpc, report.base64);
  console.log(`simulation ${sim.ok ? "OK" : "FAILED"} (CU ${sim.unitsConsumed ?? "?"}) ${sim.ok ? "" : JSON.stringify(sim.err)}`);
  await requireYes(`Sign onboarding for ${s.authority} and hand it to Phoenix's send-register-ixs?`, "onboard");
  const partial = await partiallySignTransactionMessageWithSigners(message);
  const transaction = getBase64EncodedWireTransaction(partial);
  console.log(`partially signed base64:\n${transaction}`);
  try {
    const sent = await s.rise.api.exchange().sendRegisterIxs({ ...req, transaction });
    console.log(`Phoenix sent it: ${explorerTx(sent.signature)}`);
    for (let i = 0; i < 30; i++) {
      const { value } = await s.ctx.rpc.getSignatureStatuses([toSignature(sent.signature)]).send();
      const st = value[0];
      if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized" || st?.err) {
        console.log(`status ${st.err ? `FAILED ${JSON.stringify(st.err)}` : st.confirmationStatus}`);
        break;
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    console.log(`Run record: ${await saveRun("onboard", { signature: sent.signature, traderPda: sent.traderPda })}`);
    console.log(`Next: spike t3 --live --sig ${sent.signature}   (rent paid for the cross account)`);
  } catch (e) {
    console.log(`send-register-ixs REFUSED: ${errorMessage(e)}`);
  }
}
