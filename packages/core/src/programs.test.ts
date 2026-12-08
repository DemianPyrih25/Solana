import { describe, expect, it } from "vitest";
import { ALLOWED_PROGRAMS, base64ToBytes, bytesToBase58, checkTransactionPrograms, programIdsOfWireTransaction, TransactionParseError } from "./programs";

const SYSTEM = "11111111111111111111111111111111";

/** Minimal wire tx: 1 zero signature, header, keys, blockhash, one ix per program index. */
function wireTx(keys: Uint8Array[], programIndexes: number[], version: 0 | "legacy" = 0): Uint8Array {
  const bytes: number[] = [1, ...new Array<number>(64).fill(0)];
  if (version === 0) bytes.push(0x80);
  bytes.push(1, 0, 1, keys.length);
  for (const k of keys) bytes.push(...k);
  bytes.push(...new Array<number>(32).fill(7));
  bytes.push(programIndexes.length);
  for (const p of programIndexes) bytes.push(p, 1, 0, 2, 9, 9);
  if (version === 0) bytes.push(0); // no lookup tables
  return Uint8Array.from(bytes);
}

const key = (fill: number) => new Uint8Array(32).fill(fill);
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function toB64(b: Uint8Array): string {
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    const chars = [18, 12, 6, 0].map((s) => B64[(n >> s) & 63]);
    out += chars.slice(0, Math.min(4, b.length - i + 1)).join("");
  }
  return out.padEnd(Math.ceil(out.length / 4) * 4, "=");
}

describe("program allow-list (PLAN §7.8)", () => {
  it("lists exactly the eight PLAN programs", () => {
    expect(Object.values(ALLOWED_PROGRAMS).sort()).toEqual(
      ["AssociatedToken", "ComputeBudget", "Ember", "Flight", "Memo", "Phoenix", "System", "Token"].sort(),
    );
  });

  it("base58 and base64 helpers match known vectors", () => {
    expect(bytesToBase58(new TextEncoder().encode("Hello World"))).toBe("JxF12TrwUP45BMd");
    expect(bytesToBase58(Uint8Array.from([0, 0, 1]))).toBe("112");
    expect(bytesToBase58(key(0))).toBe(SYSTEM);
    expect(Array.from(base64ToBytes("AQID/w=="))).toEqual([1, 2, 3, 255]);
    expect(() => base64ToBytes("a b")).toThrow(TransactionParseError);
  });

  it.each([0, "legacy"] as const)("reads program ids from a %s transaction", (version) => {
    const tx = wireTx([key(5), key(0), key(9)], [1, 2, 1], version);
    expect(programIdsOfWireTransaction(tx)).toEqual([SYSTEM, bytesToBase58(key(9))]);
    expect(programIdsOfWireTransaction(toB64(tx))).toEqual([SYSTEM, bytesToBase58(key(9))]);
  });

  it("refuses unknown programs and accepts allowed ones", () => {
    expect(checkTransactionPrograms(wireTx([key(5), key(0)], [1]))).toMatchObject({ ok: true, unknown: [] });
    const bad = checkTransactionPrograms(wireTx([key(5), key(0), key(9)], [1, 2]));
    expect(bad.ok).toBe(false);
    expect(bad.unknown).toEqual([bytesToBase58(key(9))]);
  });

  it("throws on truncated, out-of-range or unsupported transactions (caller must not sign)", () => {
    const tx = wireTx([key(5), key(0)], [1]);
    expect(() => programIdsOfWireTransaction(tx.subarray(0, tx.length - 10))).toThrow(TransactionParseError);
    expect(() => programIdsOfWireTransaction(wireTx([key(5)], [3]))).toThrow(/static account key/);
    const v1 = wireTx([key(5), key(0)], [1]);
    v1[65] = 0x81;
    expect(() => programIdsOfWireTransaction(v1)).toThrow(/version 1/);
  });
});
