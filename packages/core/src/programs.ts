/**
 * Program allow-list for bet transactions (PLAN §7.8): before asking the wallet to sign, the client
 * checks that every invoked program is one of ComputeBudget, Phoenix, Flight, Ember, Token, ATA,
 * System, Memo. Pure and dependency-free so the browser, the server and tools/ share one list.
 *
 * Phoenix, Flight and Ember ids are the PLAN §7.3 values; tools/src/lib/lib.test.ts cross-checks
 * this list against the ids exported by Rise (@ellipsis-labs/rise) and against a @solana/kit
 * compiled transaction, so a drift fails the tests.
 */

export const ALLOWED_PROGRAMS: Readonly<Record<string, string>> = Object.freeze({
  ComputeBudget111111111111111111111111111111: "ComputeBudget",
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: "Memo",
  EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih: "Phoenix",
  F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W: "Flight",
  EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy: "Ember",
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "Token",
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "AssociatedToken",
  "11111111111111111111111111111111": "System",
});

export class TransactionParseError extends Error {
  constructor(message: string) {
    super(`Cannot read transaction: ${message}`);
    this.name = "TransactionParseError";
  }
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Strict standard base64 (padding optional, no whitespace). */
export function base64ToBytes(b64: string): Uint8Array {
  const s = b64.replace(/=+$/, "");
  if (s.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(s)) throw new TransactionParseError("invalid base64");
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let o = 0;
  for (const ch of s) {
    acc = (acc << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  return out;
}

export function bytesToBase58(bytes: Uint8Array): string {
  const digits: number[] = [];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i]! << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let zeros = "";
  for (const byte of bytes) {
    if (byte !== 0) break;
    zeros += "1";
  }
  return zeros + digits.reverse().map((d) => B58[d]).join("");
}

class Reader {
  private i = 0;
  constructor(private readonly b: Uint8Array) {}
  u8(): number {
    if (this.i >= this.b.length) throw new TransactionParseError("truncated");
    return this.b[this.i++]!;
  }
  /** Solana compact-u16 (1–3 bytes, little-endian base-128). */
  shortVec(): number {
    let value = 0;
    for (let shift = 0; shift < 21; shift += 7) {
      const byte = this.u8();
      value |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return value;
    }
    throw new TransactionParseError("bad compact-u16");
  }
  take(n: number): Uint8Array {
    if (this.i + n > this.b.length) throw new TransactionParseError("truncated");
    const out = this.b.subarray(this.i, this.i + n);
    this.i += n;
    return out;
  }
  peek(): number {
    if (this.i >= this.b.length) throw new TransactionParseError("truncated");
    return this.b[this.i]!;
  }
}

/**
 * Program ids invoked by a serialized (wire-format) legacy or v0 transaction, in first-use order.
 * Program ids must be static account keys (the runtime never loads them from lookup tables), so
 * this is exact without fetching any address lookup table.
 */
export function programIdsOfWireTransaction(wire: Uint8Array | string): string[] {
  const r = new Reader(typeof wire === "string" ? base64ToBytes(wire) : wire);
  r.take(r.shortVec() * 64); // signatures
  if (r.peek() & 0x80) {
    const version = r.u8() & 0x7f;
    if (version !== 0) throw new TransactionParseError(`unsupported message version ${version}`);
  }
  r.take(3); // header
  const keys: Uint8Array[] = [];
  for (let n = r.shortVec(); n > 0; n--) keys.push(r.take(32));
  r.take(32); // recent blockhash
  const ids: string[] = [];
  for (let n = r.shortVec(); n > 0; n--) {
    const index = r.u8();
    const key = keys[index];
    if (key === undefined) throw new TransactionParseError("program id is not a static account key");
    const id = bytesToBase58(key);
    if (!ids.includes(id)) ids.push(id);
    r.take(r.shortVec()); // account indexes
    r.take(r.shortVec()); // data
  }
  return ids;
}

export interface ProgramCheck {
  readonly ok: boolean;
  readonly programs: readonly string[];
  /** Programs outside {@link ALLOWED_PROGRAMS}; non-empty means do NOT sign. */
  readonly unknown: readonly string[];
}

/** Classify a wire transaction's programs against the PLAN §7.8 allow-list. Throws if unreadable. */
export function checkTransactionPrograms(wire: Uint8Array | string, allowed: Readonly<Record<string, string>> = ALLOWED_PROGRAMS): ProgramCheck {
  const programs = programIdsOfWireTransaction(wire);
  const unknown = programs.filter((p) => !Object.hasOwn(allowed, p));
  return { ok: unknown.length === 0, programs, unknown };
}
