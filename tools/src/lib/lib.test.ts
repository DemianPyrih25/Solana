import { AccountRole, address, createNoopSigner, type Blockhash, type Instruction } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { ALLOWED_PROGRAMS, checkTransactionPrograms } from "@before/core";
import { isYes } from "./confirm";
import { MissingEnvError, readEnv, redactUrl, requireEnv } from "./env";
import { parseKeypairJson } from "./keypair";
import { allowedPrograms, classifyPrograms } from "./rise";
import {
  composeMessage,
  fromApiInstruction,
  inspectMessage,
  MEMO_PROGRAM_ADDRESS,
  nonSignerAccounts,
  TX_SIZE_LIMIT,
} from "./tx";

const PAYER = address("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin");
const OTHER = address("SysvarRent111111111111111111111111111111111");
const PHOENIX = address("EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih");
const lifetime = { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 100n };

function fakeIx(n: number): Instruction {
  return {
    programAddress: PHOENIX,
    accounts: [
      { address: PAYER, role: AccountRole.WRITABLE_SIGNER },
      { address: OTHER, role: AccountRole.READONLY },
    ],
    data: new Uint8Array(n),
  };
}

describe("env", () => {
  it("reads, trims and omits empty values", () => {
    const env = readEnv({ HELIUS_RPC_URL: " https://x/?api-key=k ", FLIGHT_BUILDER_AUTHORITY: "", BEFORE_SPIKE_KEYPAIR: "/k.json" });
    expect(env).toEqual({ rpcUrl: "https://x/?api-key=k", keypairPath: "/k.json" });
  });
  it("redacts api keys in URLs", () => {
    expect(redactUrl("https://mainnet.helius-rpc.com/?api-key=SECRET")).toBe("https://mainnet.helius-rpc.com/?api-key=***");
    expect(redactUrl("https://rpc.example/abc123token")).toBe("https://rpc.example/…");
    expect(redactUrl("not a url")).not.toContain("not a url");
  });
  it("names missing variables", () => {
    expect(() => requireEnv({}, ["keypairPath", "rpcUrl"], "test")).toThrow(MissingEnvError);
    expect(() => requireEnv({}, ["keypairPath", "rpcUrl"], "test")).toThrow(/BEFORE_SPIKE_KEYPAIR, HELIUS_RPC_URL/);
  });
});

describe("confirm", () => {
  it("accepts only an exact YES", () => {
    expect(isYes("YES")).toBe(true);
    expect(isYes("  YES\n")).toBe(true);
    for (const a of ["yes", "Y", "y", "YES!", "", "NO"]) expect(isYes(a)).toBe(false);
  });
});

describe("keypair file parsing (no key generation)", () => {
  it("accepts the solana-cli format", () => {
    const bytes = parseKeypairJson(JSON.stringify(Array.from({ length: 64 }, (_, i) => i)));
    expect(bytes.length).toBe(64);
    expect(bytes[63]).toBe(63);
  });
  it("rejects anything else", () => {
    expect(() => parseKeypairJson("nope")).toThrow(/not JSON/);
    expect(() => parseKeypairJson("[1,2,3]")).toThrow(/64/);
    expect(() => parseKeypairJson(JSON.stringify(Array(64).fill(256)))).toThrow(/0\.\.255/);
  });
});

describe("tx composition (offline, no signing)", () => {
  const payer = createNoopSigner(PAYER);

  it("orders ComputeBudget first and the Memo last, on the PLAN memo program", () => {
    const msg = composeMessage({ feePayer: payer, lifetime, instructions: [fakeIx(8)], computeUnitPriceMicroLamports: 1000n, memo: "before:v1:test" });
    const programs = msg.instructions.map((ix) => ix.programAddress);
    expect(programs[0]).toBe("ComputeBudget111111111111111111111111111111");
    expect(programs[1]).toBe("ComputeBudget111111111111111111111111111111");
    expect(programs[2]).toBe(PHOENIX);
    expect(programs.at(-1)).toBe("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
    expect(MEMO_PROGRAM_ADDRESS).toBe("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
  });

  it("can skip ComputeBudget (onboarding tx)", () => {
    const msg = composeMessage({ feePayer: payer, lifetime, instructions: [fakeIx(1)], computeBudget: false });
    expect(msg.instructions).toHaveLength(1);
  });

  it("measures the unsigned wire size with one signature slot", () => {
    const report = inspectMessage(composeMessage({ feePayer: payer, lifetime, instructions: [fakeIx(10)] }));
    expect(report.signers).toEqual([PAYER]);
    expect(report.bytes).toBeGreaterThan(64);
    expect(report.withinLimit).toBe(true);
    const big = inspectMessage(composeMessage({ feePayer: payer, lifetime, instructions: [fakeIx(TX_SIZE_LIMIT)] }));
    expect(big.withinLimit).toBe(false);
  });

  it("shrinks messages with an address lookup table", () => {
    const many: Instruction = {
      programAddress: PHOENIX,
      accounts: allowedPrograms().size > 0 ? [...allowedPrograms().keys()].map((a) => ({ address: a, role: AccountRole.READONLY })) : [],
      data: new Uint8Array(4),
    };
    const plain = inspectMessage(composeMessage({ feePayer: payer, lifetime, instructions: [many] }));
    const alt = address("AddressLookupTab1e1111111111111111111111111");
    const lut = { [alt]: [...allowedPrograms().keys()].filter((a) => a !== PHOENIX && !a.startsWith("ComputeBudget")) };
    const compressed = inspectMessage(composeMessage({ feePayer: payer, lifetime, instructions: [many], lookupTables: lut }));
    expect(compressed.bytes).toBeLessThan(plain.bytes);
  });

  it("converts REST instruction DTOs and validates them", () => {
    const ix = fromApiInstruction({
      programId: PHOENIX,
      keys: [
        { pubkey: PAYER, isSigner: true, isWritable: true },
        { pubkey: OTHER, isSigner: false, isWritable: false },
      ],
      data: [1, 2, 255],
    });
    expect(ix.accounts?.map((a) => a.role)).toEqual([AccountRole.WRITABLE_SIGNER, AccountRole.READONLY]);
    expect(Array.from(ix.data ?? [])).toEqual([1, 2, 255]);
    expect(() => fromApiInstruction({ programId: PHOENIX, keys: [], data: [256] })).toThrow(/out of range/);
    expect(() => fromApiInstruction({ programId: "bad", keys: [], data: [] })).toThrow();
  });

  it("lists non-signer accounts (ALT candidates)", () => {
    expect(nonSignerAccounts([fakeIx(1)])).toEqual([PHOENIX, OTHER]);
  });
});

describe("program allow-list (PLAN §7.8)", () => {
  it("takes Phoenix/Flight/Ember from Rise and matches the PLAN ids", () => {
    const labels = new Map([...allowedPrograms()].map(([a, l]) => [l, a]));
    expect(labels.get("Phoenix")).toBe("EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih");
    expect(labels.get("Flight")).toBe("F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W");
    expect(labels.get("Ember")).toBe("EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy");
    expect(allowedPrograms().size).toBe(8);
  });
  it("matches the @before/core list the web client checks before signing", () => {
    expect(new Set(allowedPrograms().keys())).toEqual(new Set(Object.keys(ALLOWED_PROGRAMS)));
  });
  it("@before/core reads the same programs from a kit-compiled v0 transaction", () => {
    const report = inspectMessage(composeMessage({ feePayer: createNoopSigner(PAYER), lifetime, instructions: [fakeIx(4)], memo: "before:v1:x" }));
    const check = checkTransactionPrograms(report.base64);
    expect(check.programs).toEqual([...report.programs]);
    expect(check).toMatchObject({ ok: true, unknown: [] });
    const bad = { ...fakeIx(1), programAddress: OTHER };
    expect(checkTransactionPrograms(inspectMessage(composeMessage({ feePayer: createNoopSigner(PAYER), lifetime, instructions: [bad] })).base64).unknown).toEqual([OTHER]);
  });
  it("flags unknown programs", () => {
    const { unknown, labels } = classifyPrograms([PHOENIX, OTHER]);
    expect(unknown).toEqual([OTHER]);
    expect(labels[0]).toBe("Phoenix");
  });
});
