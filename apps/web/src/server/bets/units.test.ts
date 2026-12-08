/**
 * Unit tests for the pure lifecycle pieces: tx compose/decode/verify, memo matching, settlement
 * mapping, watchdog priority, store compare-and-set and event dedupe. No network.
 */
import { generateKeyPairSigner, signBytes } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { fakeIx, FLIGHT, position } from "../__fixtures__/chain";
import { closeMemo, memoMatches } from "../chain/rpc";
import { allowListCheck, composeTransaction, decodeWireTransaction, fromApiInstruction, signatureOf, TxBuildError, verifyEd25519 } from "../chain/tx";
import { canTransition } from "./model";
import { settleFromPosition, settlementSig, watchdogStatus } from "./settlement";
import { InMemoryBetStore } from "./store";

const BLOCKHASH = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

describe("composeTransaction / decodeWireTransaction", () => {
  it("user is fee payer and sole signer; CU limit + price first, memo last; signature verifies", async () => {
    const w = await generateKeyPairSigner();
    const c = composeTransaction({
      feePayer: w.address,
      blockhash: BLOCKHASH,
      lastValidBlockHeight: 100,
      instructions: [fromApiInstruction(fakeIx(w.address))],
      cuPriceMicroLamports: 1000,
      memo: "before:v1:abc",
    });
    expect(c.signers).toEqual([w.address]);
    expect(c.programs[0]).toBe("ComputeBudget111111111111111111111111111111");
    expect(c.programs).toContain(FLIGHT);
    expect(c.bytes).toBeLessThan(1232);
    expect(allowListCheck(c.base64).ok).toBe(true);
    const d = decodeWireTransaction(c.base64);
    expect(d).toMatchObject({ feePayer: w.address, recentBlockhash: BLOCKHASH, memos: ["before:v1:abc"] });
    expect(signatureOf(d)).toBeNull();
    const sig = new Uint8Array(await signBytes(w.keyPair.privateKey, d.messageBytes));
    expect(verifyEd25519(w.address, d.messageBytes, sig)).toBe(true);
    sig[0] = sig[0]! ^ 1;
    expect(verifyEd25519(w.address, d.messageBytes, sig)).toBe(false);
  });

  it("computeBudget:false emits no ComputeBudget instruction; unknown programs fail the allow-list", async () => {
    const w = await generateKeyPairSigner();
    const c = composeTransaction({
      feePayer: w.address,
      blockhash: BLOCKHASH,
      lastValidBlockHeight: 1,
      computeBudget: false,
      instructions: [fromApiInstruction(fakeIx(w.address, "Vote111111111111111111111111111111111111111"))],
    });
    expect(c.programs).toEqual(["Vote111111111111111111111111111111111111111"]);
    expect(allowListCheck(c.base64)).toMatchObject({ ok: false, unknown: ["Vote111111111111111111111111111111111111111"] });
  });

  it("rejects malformed instructions and garbage transactions", () => {
    expect(() => fromApiInstruction({ programId: FLIGHT, keys: [], data: [256] })).toThrow(TxBuildError);
    expect(() => decodeWireTransaction("AAAA")).toThrow(TxBuildError);
    expect(() => decodeWireTransaction("")).toThrow(TxBuildError);
  });
});

describe("memoMatches", () => {
  it("matches exactly one memo inside the RPC memo field", () => {
    expect(memoMatches("[46] before:v1:abc", "before:v1:abc")).toBe(true);
    expect(memoMatches("[52] before:v1:abc:close", "before:v1:abc")).toBe(false);
    expect(memoMatches("[3] foo; [52] before:v1:abc:close", closeMemo("abc"))).toBe(true);
    expect(memoMatches(null, "x")).toBe(false);
  });
});

describe("settlement mapping (§4.9)", () => {
  const bet = { stakeNative: 10_000_000n };
  const pos = (closeReason: string, netPnl: string) =>
    position({ userPubkey: "x", status: "closed", closeReason: closeReason as never, netPnl, fundingPayment: "0.01", fees: "0.1", closeKey: { slot: 5, slotIndex: 1, eventIndex: 2 } });

  it("maps reasons and clamps the return at 0 (stake is the max loss)", () => {
    expect(settleFromPosition(bet, pos("takeProfit", "5"), false)).toMatchObject({ status: "WON", returnedNative: 15_000_000n, alert: null });
    expect(settleFromPosition(bet, pos("stopLoss", "-5.2"), false)).toMatchObject({ status: "LOST_STOP", returnedNative: 4_800_000n });
    expect(settleFromPosition(bet, pos("liquidated", "-12"), false)).toMatchObject({ status: "LOST_LIQUIDATED", returnedNative: 0n, alert: "liquidated" });
    expect(settleFromPosition(bet, pos("closed", "1"), true).status).toBe("CASHED_OUT");
    expect(settleFromPosition(bet, pos("closed", "1"), false).status).toBe("CLOSED_EXTERNALLY");
    expect(settleFromPosition(bet, pos("reversed", "0"), false)).toMatchObject({ status: "ERROR_REVERSED", alert: "reversed" });
  });

  it("settlement sig: our close sig, else a stable surrogate from the position close key", () => {
    expect(settlementSig({ closeSig: "SIG" }, pos("closed", "0"))).toBe("SIG");
    expect(settlementSig({ closeSig: null }, pos("takeProfit", "0"))).toBe("pos:pos-1:5.1.2");
  });
});

describe("watchdogStatus priority", () => {
  const bet = { direction: "up_first" as const, upperTicks: 6411, lowerTicks: 5801, tickUsd: 0.01, openedAt: new Date(0) };
  const base = { bet, mark: 61, now: 1_000, marketActive: true, beyondSince: null, liquidationPrice: null, p90Days: null };
  it("halted > liq risk > stuck > near > long open > open", () => {
    expect(watchdogStatus({ ...base, marketActive: false, liquidationPrice: 57.6 })).toBe("MARKET_HALTED");
    expect(watchdogStatus({ ...base, liquidationPrice: 57.6, beyondSince: 0, now: 100_000 })).toBe("LIQ_RISK");
    expect(watchdogStatus({ ...base, mark: 64.2, beyondSince: 0, now: 61_000 })).toBe("TRIGGER_STUCK");
    expect(watchdogStatus({ ...base, mark: 63.5 })).toBe("NEAR_TARGET");
    expect(watchdogStatus({ ...base, mark: 58.5 })).toBe("NEAR_STOP");
    expect(watchdogStatus({ ...base, p90Days: 1, now: 2 * 86_400_000 })).toBe("LONG_OPEN");
    expect(watchdogStatus(base)).toBe("OPEN");
  });
});

describe("state transitions", () => {
  it("terminal states never move; live never returns to pending", () => {
    expect(canTransition("WON", "OPEN")).toBe(false);
    expect(canTransition("OPEN", "PENDING")).toBe(false);
    expect(canTransition("PENDING_UNKNOWN", "OPEN")).toBe(true);
    expect(canTransition("NEAR_TARGET", "WON")).toBe(true);
  });
});

describe("InMemoryBetStore", () => {
  const newBet = (s: InMemoryBetStore) =>
    s.insertBet({
      wallet: "W",
      symbol: "SOL",
      direction: "up_first",
      upperTicks: 6411,
      lowerTicks: 5801,
      tickUsd: 0.01,
      stakeNative: 10_000_000n,
      lots: 152,
      entryPrice: null,
      notional: null,
      pEntry: null,
      quoteId: null,
      openSig: null,
      submitMode: null,
      subaccountIndex: null,
      phoenixPositionId: null,
      status: "OPEN",
      closeReason: null,
      closeSig: null,
      returnedNative: null,
      netPnl: null,
      fees: null,
      funding: null,
      builderFeeEst: null,
      setupRentLamports: null,
      isCanary: false,
      isDemo: false,
      openedAt: null,
      settledAt: null,
    });

  it("updateBet with expect is a compare-and-set", async () => {
    const s = new InMemoryBetStore();
    const b = await newBet(s);
    expect(await s.updateBet(b.id, { status: "WON" }, ["OPEN"])).toMatchObject({ status: "WON" });
    expect(await s.updateBet(b.id, { status: "LOST_STOP" }, ["OPEN"])).toBeNull();
    expect((await s.getBet(b.id))!.status).toBe("WON");
  });

  it("appendEvent dedupes on (bet, type, sig) for non-null sig only", async () => {
    const s = new InMemoryBetStore();
    const b = await newBet(s);
    expect(await s.appendEvent({ betId: b.id, type: "settled", sig: "S" })).toBe(true);
    expect(await s.appendEvent({ betId: b.id, type: "settled", sig: "S" })).toBe(false);
    expect(await s.appendEvent({ betId: b.id, type: "close_confirmed", sig: "S" })).toBe(true);
    expect(await s.appendEvent({ betId: b.id, type: "note" })).toBe(true);
    expect(await s.appendEvent({ betId: b.id, type: "note" })).toBe(true);
    expect(await s.listEvents(b.id)).toHaveLength(4);
  });
});
