import type { ProofRow } from "@/lib/api/types";

/** Rows /proof may show (item 7): real mainnet bets with an open signature, never demo or mock rows. */
export function proofRows(rows: readonly ProofRow[]): ProofRow[] {
  return rows.filter((r) => !r.isDemo && typeof r.openSig === "string" && r.openSig.length > 0);
}
