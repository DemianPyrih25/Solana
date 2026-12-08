/** Console formatting shared by spike commands. */
import { toJson } from "../lib/json";
import { findTest, SPIKE_TESTS, type TestId } from "./plan";

export const SPIKE_CMD = "pnpm --filter @before/tools spike";

export function heading(text: string): void {
  console.log(`\n=== ${text} ===`);
}

export function dryRunBanner(): void {
  console.log("DRY RUN: nothing is signed or sent, and no /v1/ix/* builder route is called.");
  console.log("Re-run with --live (and the env from tools/README.md) to execute.\n");
}

export function printRequest(method: "GET" | "POST", path: string, body?: unknown): void {
  console.log(`→ ${method} https://perp-api.phoenix.trade${path}`);
  if (body !== undefined) console.log(toJson(body));
}

export function printRecord(id: TestId): void {
  const test = findTest(id);
  if (test === undefined) return;
  console.log(`\nRecord for ${test.id} (${test.title}) in the tools/README.md findings table:`);
  for (const item of test.record) console.log(`  [ ] ${item}`);
}

export function printChecklist(): void {
  heading("Phase 0 checklist (PLAN §8.1) — details in tools/README.md");
  const steps = [
    "Fresh builder wallet (cold). If Flight requires a Phoenix trader account: spike onboard --live with it first.",
    "Register at https://flight.phoenix.trade with fee 5 bps; set the onboarding key; WRITE DOWN the remaining onboarding allowance.",
    "Claim Helius Developer + OrbitFlare; put HELIUS_RPC_URL / ORBITFLARE_RPC_URL / FLIGHT_BUILDER_AUTHORITY in .env.local.",
    "Post the PLAN §11.4 questions in Phoenix Discord.",
    "Fund 2–3 FRESH test wallets (PLAN §8.5: $60 USDC + 0.5 SOL total); point BEFORE_SPIKE_KEYPAIR at one of them.",
    "Optional: create our ALT (create-alt.ts --live) and set BEFORE_ALT_ADDRESS.",
    "Run T9, then onboard → T1 → T2 → T3 → T4 → T6 → T7 → T8, and T5 whenever the T2 bet settles.",
  ];
  steps.forEach((s, i) => console.log(`${i + 1}. ${s}`));
  heading("Tests");
  for (const t of SPIKE_TESTS) {
    console.log(`\n${t.id} ${t.title}${t.sends ? "  [signs + sends with --live]" : "  [read-only]"}`);
    console.log(`   ${t.what}`);
    for (const c of t.commands) console.log(`   $ ${SPIKE_CMD} ${c}`);
  }
  console.log("\nAcceptance: 2 Explorer links (auto-settled, cashed out), findings table resolves T1–T9, path A/B/C chosen.");
}
