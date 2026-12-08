import { describe, expect, it } from "vitest";
import { BLOCKHASH, fakeAddress, fakeIx, fakeRpc, LIVE_TRADER, PHOENIX } from "../test/tx-helpers";
import { inspectWireTransaction } from "./describe";
import type { BuildRegisterIxsResponse } from "./ix-client";
import { buildRegisterTransaction, submitRegisterTransaction } from "./onboarding";

const USER = fakeAddress(11);
const ONBOARDER = fakeAddress(12);

function registerResponse(extraProgram?: string): BuildRegisterIxsResponse {
  return {
    instructions: [
      {
        programId: PHOENIX,
        keys: [
          { pubkey: USER, isSigner: true, isWritable: true },
          { pubkey: ONBOARDER, isSigner: true, isWritable: false },
          { pubkey: fakeAddress(13), isSigner: false, isWritable: true },
          { pubkey: "11111111111111111111111111111111", isSigner: false, isWritable: false },
        ],
        data: [42, 0, 0, 0],
      },
      ...(extraProgram ? [{ programId: extraProgram, keys: [], data: [1] }] : []),
    ],
    traderPda: fakeAddress(13),
    traderOnboarder: ONBOARDER,
    txFeePayer: USER,
    maxPositions: 128,
    includeRegisterTrader: true,
  };
}

describe("API onboarding (F2 step 3)", () => {
  it("composes ONLY Phoenix's instructions; user pays; onboarder is the only other signer", async () => {
    const ix = fakeIx({ buildRegisterIxs: async (b) => (ix.calls.push({ route: "build-register", body: b }), registerResponse()) });
    const rpc = fakeRpc();
    const built = await buildRegisterTransaction({ authority: USER }, { ix, rpc });
    expect(ix.calls[0]).toEqual({ route: "build-register", body: { traderAuthority: USER, txFeePayer: USER } });
    const w = inspectWireTransaction(built.base64);
    expect(w.feePayer).toBe(USER);
    expect(w.signers).toEqual([USER, ONBOARDER]);
    expect(w.instructions.map((i) => i.program)).toEqual(["Phoenix"]);
    expect(w.computeUnitLimit).toBeUndefined();
    expect(w.memo).toBeUndefined();
    expect(built.userSigners).toEqual([USER]);
    expect(built.simulation?.ok).toBe(true);
    expect(rpc.simulated).toHaveLength(1);
  });

  it("refuses an onboarding tx that calls a program outside the allow-list", async () => {
    const ix = fakeIx({ buildRegisterIxs: async () => registerResponse(fakeAddress(66)) });
    await expect(buildRegisterTransaction({ authority: USER, blockhash: BLOCKHASH }, { ix })).rejects.toThrow(/allow-list/);
  });

  it("re-verifies before relaying the signed tx; never relays a tampered one", async () => {
    const sent: unknown[] = [];
    const ix = fakeIx({
      buildRegisterIxs: async () => registerResponse(),
      sendRegisterIxs: async (b) => (sent.push(b), { signature: "sig", traderPda: fakeAddress(13), traderOnboarder: ONBOARDER, txFeePayer: USER, maxPositions: 128, includeRegisterTrader: true }),
    });
    const built = await buildRegisterTransaction({ authority: USER, blockhash: BLOCKHASH, simulate: false }, { ix });
    await expect(submitRegisterTransaction({ authority: USER, signedBase64: built.base64, traderOnboarder: ONBOARDER }, { ix })).resolves.toMatchObject({ signature: "sig" });
    expect(sent[0]).toMatchObject({ transaction: built.base64, traderAuthority: USER, txFeePayer: USER });
    // A different wallet as fee payer (e.g. someone else's tx) is refused.
    await expect(submitRegisterTransaction({ authority: LIVE_TRADER, signedBase64: built.base64, traderOnboarder: ONBOARDER }, { ix })).rejects.toThrow(/fee payer/);
    expect(sent).toHaveLength(1);
  });
});
