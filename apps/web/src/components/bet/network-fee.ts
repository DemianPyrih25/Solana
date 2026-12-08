/**
 * A typical Before transaction fee before the transaction is built: one signature (5,000 lamports)
 * plus the server's default priority fee (50,000 micro-lamports per CU x the 350k CU default limit),
 * the same formula as src/server/chain/prepare.ts. The built transaction's own fee replaces it.
 */
export const TYPICAL_TX_FEE_SOL = (5_000 + (50_000 * 350_000) / 1e6) / 1e9;

/** "$0.002" when the SOL price is known (the mockup's format), else the SOL amount ("SOL" never wraps alone). */
export function networkFeeText(sol: number, solUsd: number | undefined): string {
  if (solUsd && solUsd > 0) {
    const v = sol * solUsd;
    if (v === 0) return "$0";
    if (v < 0.0001) return "$0.0001";
    return `$${v.toLocaleString("en-US", { maximumSignificantDigits: 1 })}`;
  }
  if (sol === 0) return "0 SOL";
  if (sol < 0.0001) return `${sol.toLocaleString("en-US", { maximumSignificantDigits: 2 })} SOL`;
  return `${sol.toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL`;
}
