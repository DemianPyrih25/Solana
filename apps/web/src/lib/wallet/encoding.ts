/**
 * Byte encodings at the wallet boundary. Transactions travel as base64 wire bytes (built by our
 * server); wallet-standard methods take and return Uint8Array; signatures are shown as base58.
 * The decoders are the ones in @before/core (single source of truth, PLAN §7.8 allow-list code).
 */
import { base64ToBytes, bytesToBase58 } from "@before/core";

export { base64ToBytes, bytesToBase58 };

/** Standard base64 with padding (what our API and Solana RPC expect). */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}
