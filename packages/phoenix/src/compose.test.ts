import { checkTransactionPrograms } from "@before/core";
import { describe, expect, it } from "vitest";
import { jsonResponse, loadFixture } from "../test/helpers";
import { BLOCKHASH, enhanced, fakeAddress, LIVE_TRADER } from "../test/tx-helpers";
import {
  betMemo,
  composeBareTransaction,
  composeTransaction,
  lookupTableCandidates,
  toKitInstruction,
  verifyTransaction,
  type AddressesByLookupTableAddress,
} from "./compose";
import { describeBetIntent, describeCashOutIntent, formatUsd, inspectWireTransaction } from "./describe";
import type { FetchLike } from "./http";
import { createSolanaRpc, decodeLookupTableAddresses, PUBLIC_MAINNET_RPC, redactRpcUrl } from "./rpc";
import { DEFAULT_CU_LIMIT, readTxConfig, requireBuilderAuthority, TxConfigError } from "./tx-config";

const ixs = () => enhanced().instructions.map(toKitInstruction);
const base = () => ({ feePayer: LIVE_TRADER, blockhash: BLOCKHASH.blockhash, lastValidBlockHeight: BLOCKHASH.lastValidBlockHeight });

describe("composeTransaction", () => {
  it("reproduces the live-simulated tx byte-for-byte from the recorded instructions", () => {
    const live = loadFixture<{ base64: string; blockhash: string }>("live-bet-tx-base64.json");
    const wire = inspectWireTransaction(live.base64);
    const tx = composeTransaction({
      feePayer: LIVE_TRADER,
      blockhash: live.blockhash,
      lastValidBlockHeight: 1n,
      instructions: ixs(),
      computeUnitLimit: wire.computeUnitLimit!,
      computeUnitPriceMicroLamports: wire.computeUnitPriceMicroLamports!,
      memo: wire.memo!,
    });
    expect(tx.base64).toBe(live.base64);
    expect(tx.bytes).toBe(906);
  });

  it("orders ComputeBudget first and Memo last; user is the only signer", () => {
    const tx = composeTransaction({ ...base(), instructions: ixs(), computeUnitLimit: DEFAULT_CU_LIMIT, computeUnitPriceMicroLamports: 1n, memo: "before:v1:x" });
    const w = inspectWireTransaction(tx.base64);
    expect(w.instructions[0]!.program).toBe("ComputeBudget");
    expect(w.instructions[1]!.program).toBe("ComputeBudget");
    expect(w.instructions.at(-1)!.program).toBe("Memo");
    expect(w.signers).toEqual([LIVE_TRADER]);
    expect(tx.signers).toEqual([LIVE_TRADER]);
    expect(checkTransactionPrograms(tx.base64).ok).toBe(true);
  });

  it("compresses non-signer accounts through an ALT", () => {
    const table = fakeAddress(1);
    const lookupTables = { [table]: lookupTableCandidates(ixs()) } as AddressesByLookupTableAddress;
    const plain = composeTransaction({ ...base(), instructions: ixs(), computeUnitLimit: 1 });
    const alt = composeTransaction({ ...base(), instructions: ixs(), computeUnitLimit: 1, lookupTables });
    expect(alt.bytes).toBeLessThan(plain.bytes);
    expect(alt.usesLookupTable).toBe(true);
    expect(inspectWireTransaction(alt.base64).lookupTables).toEqual([table]);
    expect(verifyTransaction(alt.base64, { feePayer: LIVE_TRADER }).ok).toBe(true);
  });

  it("bare compose has no ComputeBudget/Memo (onboarding)", () => {
    const tx = composeBareTransaction({ ...base(), instructions: ixs() });
    expect(inspectWireTransaction(tx.base64).instructions.every((i) => i.program === "Phoenix")).toBe(true);
  });

  it("betMemo validates ids", () => {
    expect(betMemo("abc_1-2")).toBe("before:v1:abc_1-2");
    expect(betMemo("abc", "close")).toBe("before:v1:abc:close");
    expect(() => betMemo("has space")).toThrow(RangeError);
    expect(() => betMemo("")).toThrow(RangeError);
  });
});

describe("verifyTransaction (PLAN §7.8)", () => {
  it("flags unknown programs, wrong fee payer, extra signers and oversize", () => {
    const evil = { programAddress: fakeAddress(66) as never, accounts: [], data: new Uint8Array([1]) };
    const tx = composeTransaction({ ...base(), instructions: [...ixs(), evil], computeUnitLimit: 1 });
    const v = verifyTransaction(tx.base64, { feePayer: LIVE_TRADER });
    expect(v.ok).toBe(false);
    expect(v.unknownPrograms).toEqual([fakeAddress(66)]);
    expect(verifyTransaction(tx.base64, { feePayer: fakeAddress(2) }).problems.join()).toMatch(/fee payer/);
    const ok = composeTransaction({ ...base(), instructions: ixs(), computeUnitLimit: 1 });
    expect(verifyTransaction(ok.base64, { feePayer: LIVE_TRADER, maxBytes: 500 }).problems.join()).toMatch(/exceeds 500/);
  });
});

describe("describe", () => {
  it("formats prices like the ticket", () => {
    expect(formatUsd(70)).toBe("$70");
    expect(formatUsd(56.31)).toBe("$56.31");
    expect(formatUsd(1436.9, 0.1)).toBe("$1436.90");
  });

  it("PLAN example A wording, with the deposit", () => {
    const d = describeBetIntent({
      symbol: "SOL",
      direction: "up",
      size: 1.52,
      tick: 0.01,
      entryLimitTicks: 6222,
      takeProfit: { triggerTicks: 7000, executionTicks: 6965 },
      stopLoss: { triggerTicks: 5800, executionTicks: 5631 },
      stakeNative: 10_000_000n,
      depositNative: 10_110_000n,
      memo: "before:v1:a",
    });
    expect(d.summary).toBe(
      "This transaction: deposit $10.11 USDC, open isolated long 1.52 SOL with $10.00 margin (worst price $62.22), attach TP $70 / SL $58 (stop fills no worse than $56.31, target no worse than $69.65)",
    );
    expect(d.plain.join(" ")).not.toMatch(/long|short|leverage|liquidat|margin|PnL/i);
    expect(d.plain[1]).toBe('Stake $10.00 on "SOL hits $70 before $58"');
  });

  it("down-first wording swaps target and stop", () => {
    const d = describeBetIntent({
      symbol: "SOL", direction: "down", size: 0.91, tick: 0.01, entryLimitTicks: 6184,
      takeProfit: { triggerTicks: 5800, executionTicks: 5829 }, stopLoss: { triggerTicks: 7000, executionTicks: 7213 },
      stakeNative: 10_000_000n, depositNative: 0n,
    });
    expect(d.summary).toMatch(/open isolated short 0.91 SOL/);
    expect(d.plain[0]).toBe('Stake $10.00 on "SOL hits $58 before $70"');
  });

  it("cash-out wording", () => {
    const d = describeCashOutIntent({ symbol: "SOL", positionSide: "long", size: 1.52, tick: 0.01, limitTicks: 6100, cancelledTriggers: 2, subaccountIndex: 2 });
    expect(d.summary).toBe(
      "This transaction: cancel 2 exit orders, close isolated long 1.52 SOL in subaccount 2 (reduce-only, all or nothing, no lower than $61), return the proceeds to the cross account",
    );
  });
});

describe("rpc", () => {
  it("parses simulateTransaction, the failing instruction and sends sigVerify:false/replaceRecentBlockhash", async () => {
    let sent: unknown;
    const fetch: FetchLike = async (_u, init) => {
      sent = JSON.parse(String(init?.body));
      return jsonResponse({ jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value: { err: { InstructionError: [4, { Custom: 6007 }] }, logs: ["a"], unitsConsumed: 1234 } } });
    };
    const rpc = createSolanaRpc({ url: "https://x.test", fetch });
    const sim = await rpc.simulate("AAAA");
    expect(sim).toMatchObject({ ok: false, failedInstruction: 4, unitsConsumed: 1234, logs: ["a"] });
    expect((sent as { params: unknown[] }).params[1]).toMatchObject({ sigVerify: false, replaceRecentBlockhash: true, encoding: "base64" });
  });

  it("throws RPC errors and only asks Helius for priority fees", async () => {
    let calls = 0;
    const fetch: FetchLike = async () => {
      calls++;
      return jsonResponse({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "bad" } });
    };
    await expect(createSolanaRpc({ url: "https://x.test", fetch }).getLatestBlockhash()).rejects.toThrow(/bad/);
    await expect(createSolanaRpc({ url: "https://x.test", fetch }).getPriorityFeeEstimate([LIVE_TRADER])).resolves.toBeUndefined();
    expect(calls).toBe(1);
    const helius = createSolanaRpc({ url: "https://mainnet.helius-rpc.com/?api-key=k", fetch: async () => jsonResponse({ result: { priorityFeeEstimate: 1500.5 } }) });
    await expect(helius.getPriorityFeeEstimate([LIVE_TRADER])).resolves.toBe(1500.5);
  });

  it("decodes lookup-table accounts and redacts API keys", () => {
    const data = new Uint8Array(56 + 64);
    data[56] = 1;
    data[88] = 2;
    expect(decodeLookupTableAddresses(data)).toHaveLength(2);
    expect(() => decodeLookupTableAddresses(new Uint8Array(57))).toThrow();
    expect(redactRpcUrl("https://mainnet.helius-rpc.com/?api-key=secret")).not.toContain("secret");
  });
});

describe("readTxConfig", () => {
  it("defaults: path A, public RPC, no builder → clear error when building", () => {
    const c = readTxConfig({});
    expect(c).toMatchObject({ openPath: "A", rpcUrl: PUBLIC_MAINNET_RPC, rpcSource: "public", computeUnitLimit: 350_000, fallbackCuPriceMicroLamports: 50_000n });
    expect(() => requireBuilderAuthority(c)).toThrow(TxConfigError);
  });

  it("RPC precedence SOLANA_RPC_URL > HELIUS > ORBITFLARE, and validation", () => {
    expect(readTxConfig({ HELIUS_RPC_URL: "https://h", ORBITFLARE_RPC_URL: "https://o" }).rpcSource).toBe("helius");
    expect(readTxConfig({ ORBITFLARE_RPC_URL: "https://o" }).rpcSource).toBe("orbitflare");
    expect(readTxConfig({ SOLANA_RPC_URL: "https://s", HELIUS_RPC_URL: "https://h" }).rpcUrl).toBe("https://s");
    expect(readTxConfig({ BEFORE_OPEN_PATH: "c" }).openPath).toBe("C");
    expect(() => readTxConfig({ BEFORE_OPEN_PATH: "D" })).toThrow(/A, B or C/);
    expect(() => readTxConfig({ FLIGHT_BUILDER_AUTHORITY: "not-a-key" })).toThrow(/public key/);
    expect(() => readTxConfig({ BEFORE_CU_LIMIT: "10" })).toThrow(TxConfigError);
    expect(readTxConfig({ BEFORE_CU_PRICE_MICROLAMPORTS: "999999999" }).fallbackCuPriceMicroLamports).toBe(2_000_000n);
  });
});
