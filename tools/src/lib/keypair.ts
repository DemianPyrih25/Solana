/**
 * Load an EXISTING solana-cli keypair file (JSON array of 64 bytes) for a test wallet.
 * These tools never generate, print or store secret keys; the file stays where the operator put it.
 */
import { readFile } from "node:fs/promises";
import { createKeyPairSignerFromBytes, type KeyPairSigner } from "@solana/kit";

/** Parse the solana-cli keypair format. Throws on anything that is not 64 integers in 0..255. */
export function parseKeypairJson(text: string): Uint8Array {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Keypair file is not JSON (expected the solana-cli format: [n, n, …] with 64 numbers).");
  }
  if (!Array.isArray(parsed) || parsed.length !== 64) {
    throw new Error("Keypair file must be a JSON array of exactly 64 numbers (solana-cli format).");
  }
  const bytes = new Uint8Array(64);
  parsed.forEach((n, i) => {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 255) {
      throw new Error(`Keypair byte ${i} is not an integer in 0..255.`);
    }
    bytes[i] = n;
  });
  return bytes;
}

export async function loadKeypairSigner(path: string): Promise<KeyPairSigner> {
  const bytes = parseKeypairJson(await readFile(path, "utf8"));
  try {
    return await createKeyPairSignerFromBytes(bytes);
  } finally {
    bytes.fill(0);
  }
}
