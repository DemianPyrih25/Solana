/**
 * @before/tools: operator scripts run with tsx (PLAN §7.2 calls this folder `scripts/`;
 * the root `scripts/` folder holds pen.dev design scripts, so ours live in `tools/`).
 *
 *   src/spike-bet.ts   Phase 0 mainnet spike, T1–T9 (PLAN §8.1). Dry run by default.
 *   src/create-alt.ts  Our address lookup table (PLAN §7.3). Dry run by default.
 *
 * Hard rule: nothing here signs or sends without --live, an operator keypair file, an interactive
 * terminal and a typed YES per transaction. Signing happens only in src/lib/live.ts
 * (bet, cash-out, ALT txs) and src/spike/onboard.ts (partial signature for Phoenix onboarding).
 * Runbook: tools/README.md.
 */
export const TOOLS_PACKAGE = "@before/tools" as const;
