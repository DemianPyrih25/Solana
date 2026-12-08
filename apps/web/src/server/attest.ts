/**
 * Signed attestation (PLAN §5.2 F1, D12): 18+, not in a restricted region, no VPN, accepts Before
 * Terms + risk summary + Privacy and links Phoenix Terms. The user signs a SIWS-style message with
 * the wallet (ed25519); we verify it and store {wallet, msg, sig, ip_country, attest_version, at}.
 */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { base58ToBytes, verifyEd25519 } from "./chain/tx";
import type { ServerDeps } from "./deps";
import { ApiError } from "./http";

export const BASE58_PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const walletSchema = z.string().trim().regex(BASE58_PUBKEY, "wallet must be a base58 public key");

/** Statements, in order. Changing any of them requires a new ATTEST_VERSION. */
export const ATTEST_STATEMENTS = [
  "I am 18 or older.",
  "I am not a resident of, or located in, the United States, Canada, the United Kingdom or a sanctioned region.",
  "I am not using a VPN, proxy or Tor to hide my location.",
  "I accept the Before Terms, the risk summary and the Privacy notice, and Phoenix's Terms of Service (https://www.phoenix.trade/terms-of-service).",
  "I understand my stake is the most I can lose on a bet, and that network costs and the withdrawal fee are separate.",
] as const;

const HEADER = "Before wants you to confirm, by signing with your Solana account:";
/** A signed message is accepted for this long after its Issued At (clock skew allowed both ways). */
export const ATTEST_MAX_AGE_MS = 15 * 60_000;

export function attestationMessage(i: { wallet: string; version: string; issuedAt: string; nonce: string }): string {
  return [HEADER, i.wallet, "", ...ATTEST_STATEMENTS, "", `Version: ${i.version}`, `Issued At: ${i.issuedAt}`, `Nonce: ${i.nonce}`].join("\n");
}

export function newAttestationMessage(wallet: string, version: string, now: number) {
  const issuedAt = new Date(now).toISOString();
  const nonce = randomBytes(8).toString("hex");
  return { message: attestationMessage({ wallet, version, issuedAt, nonce }), issuedAt, nonce, version };
}

export interface ParsedAttestation {
  wallet: string;
  version: string;
  issuedAt: string;
  nonce: string;
}

/** Parses and re-renders the message; returns null unless it is exactly our template. */
export function parseAttestationMessage(message: string): ParsedAttestation | null {
  const lines = message.replace(/\r\n/g, "\n").split("\n");
  const n = ATTEST_STATEMENTS.length;
  if (lines.length !== n + 7 || lines[0] !== HEADER) return null;
  const wallet = lines[1] ?? "";
  const tail = lines.slice(n + 4);
  const m = (prefix: string, line: string | undefined) => (line?.startsWith(prefix) ? line.slice(prefix.length) : null);
  const version = m("Version: ", tail[0]);
  const issuedAt = m("Issued At: ", tail[1]);
  const nonce = m("Nonce: ", tail[2]);
  if (!version || !issuedAt || !nonce || !BASE58_PUBKEY.test(wallet)) return null;
  const parsed = { wallet, version, issuedAt, nonce };
  return attestationMessage(parsed) === lines.join("\n") ? parsed : null;
}

/** Signature as base58 (wallet-standard signMessage output, encoded) or base64. */
export function decodeSignature(sig: string): Uint8Array | null {
  const s = sig.trim();
  try {
    if (/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(s)) {
      const b = base58ToBytes(s);
      if (b.length === 64) return b;
    }
  } catch {
    /* fall through */
  }
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(s)) {
    const b = Uint8Array.from(Buffer.from(s, "base64"));
    if (b.length === 64) return b;
  }
  return null;
}

export const attestRequestSchema = z
  .object({
    wallet: walletSchema,
    message: z.string().min(50).max(4000),
    signature: z.string().min(40).max(200),
  })
  .strict();

export function verifyAttestation(
  input: z.infer<typeof attestRequestSchema>,
  expectedVersion: string,
  now: number,
): ParsedAttestation {
  const parsed = parseAttestationMessage(input.message);
  if (!parsed) throw new ApiError(400, "INVALID_INPUT", "The attestation message does not match the current text. Ask for a fresh one.");
  if (parsed.wallet !== input.wallet) throw new ApiError(400, "INVALID_INPUT", "The attestation was written for another wallet.");
  if (parsed.version !== expectedVersion) throw new ApiError(409, "CONFLICT", "The attestation text changed. Ask for a fresh one.", { version: expectedVersion });
  const t = Date.parse(parsed.issuedAt);
  if (!Number.isFinite(t) || Math.abs(now - t) > ATTEST_MAX_AGE_MS) {
    throw new ApiError(400, "INVALID_INPUT", "The attestation message expired. Ask for a fresh one.");
  }
  const sig = decodeSignature(input.signature);
  if (!sig) throw new ApiError(400, "BAD_SIGNATURE", "The signature is not a 64-byte ed25519 signature (base58 or base64).");
  if (!verifyEd25519(input.wallet, new TextEncoder().encode(input.message), sig)) {
    throw new ApiError(401, "BAD_SIGNATURE", "The signature does not match this wallet.");
  }
  return parsed;
}

/** Build/submit gate (PLAN §7.4 rule): the wallet must hold a current attestation. */
export async function requireAttested(d: Pick<ServerDeps, "store" | "env">, wallet: string): Promise<void> {
  const a = await d.store.getAttestation(wallet);
  if (!a || a.attestVersion !== d.env.attestVersion) {
    throw new ApiError(403, "ATTESTATION_REQUIRED", "Confirm the attestation (18+, eligible region, terms) before betting.", {
      version: d.env.attestVersion,
    });
  }
}
