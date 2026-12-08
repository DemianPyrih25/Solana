/**
 * Attestation (PLAN §5.2 F1, D12).
 * GET  /api/attest?wallet=… → the message to sign + whether this wallet already attested.
 * POST /api/attest {wallet, message, signature} → verify the ed25519 signature and store
 * {wallet, msg, sig, ip_country, attest_version, at}.
 */
import type { AttestChallengeResponse, AttestResponse } from "@/lib/api-types";
import { track } from "@/server/analytics";
import { ATTEST_STATEMENTS, attestRequestSchema, newAttestationMessage, verifyAttestation, walletSchema } from "@/server/attest";
import { requireDatabase } from "@/server/db-mode";
import { getDeps } from "@/server/deps";
import { evaluateGeo } from "@/server/geo";
import { requireAllowedRegion, requireRateLimit } from "@/server/guards";
import { handle, json, readJson } from "@/server/http";

export const GET = handle(async (request: Request) => {
  const deps = getDeps();
  requireDatabase(deps);
  requireRateLimit(request, deps.readLimiter, "attest-get");
  const wallet = walletSchema.parse(new URL(request.url).searchParams.get("wallet") ?? "");
  const existing = await deps.store.getAttestation(wallet);
  const m = newAttestationMessage(wallet, deps.env.attestVersion, deps.now());
  const body: AttestChallengeResponse = {
    wallet,
    attested: existing?.attestVersion === deps.env.attestVersion,
    version: deps.env.attestVersion,
    message: m.message,
    statements: ATTEST_STATEMENTS,
    issuedAt: m.issuedAt,
  };
  return json(body, { headers: { "cache-control": "private, no-store" } });
});

export const POST = handle(async (request: Request) => {
  const deps = getDeps();
  requireDatabase(deps);
  requireAllowedRegion(request, deps.env);
  requireRateLimit(request, deps.actionLimiter, "attest");
  const input = attestRequestSchema.parse(await readJson(request));
  verifyAttestation(input, deps.env.attestVersion, deps.now());
  const at = new Date(deps.now());
  await deps.store.upsertAttestation({
    wallet: input.wallet,
    attestedAt: at,
    attestVersion: deps.env.attestVersion,
    attestSig: input.signature.trim(),
    ipCountry: evaluateGeo(request.headers, deps.env).country,
    message: input.message,
  });
  await track(deps, "attest_signed", { wallet: input.wallet, props: { version: deps.env.attestVersion } });
  const body: AttestResponse = { wallet: input.wallet, attested: true, version: deps.env.attestVersion, attestedAt: at.toISOString() };
  return json(body);
});
