/**
 * The Phase 0 test plan (PLAN §8.1) as data: what each test does, how to run it with spike-bet.ts,
 * and what to write into the findings table in tools/README.md.
 */

export type TestId = "T1" | "T2" | "T3" | "T4" | "T5" | "T6" | "T7" | "T8" | "T9";

export interface SpikeTest {
  readonly id: TestId;
  readonly title: string;
  readonly what: string;
  /** spike-bet.ts invocation(s), without the `pnpm --filter @before/tools tool src/spike-bet.ts` prefix. */
  readonly commands: readonly string[];
  /** Findings to record (README findings table). */
  readonly record: readonly string[];
  /** Does a live run sign and send a transaction? */
  readonly sends: boolean;
}

export const SPIKE_TESTS: readonly SpikeTest[] = [
  {
    id: "T9",
    title: "Runtime",
    what: "Rise imports in Node; /v1/candles params; CORS headers on REST (browser WS check is manual).",
    commands: ["t9 --live"],
    record: ["Rise import in Node (version)", "candles params that work", "Access-Control-Allow-Origin on REST", "WS from a browser: works?"],
    sends: false,
  },
  {
    id: "T1",
    title: "One signature from zero",
    what: "Fresh onboarded wallet, Phoenix balance 0, wallet USDC only: deposit + isolated open + bracket + Memo in ONE 1-signer tx via REST (path A).",
    commands: ["t1 --live", "t1 --live --path b   (only if A is refused)", "t1 --live --path c   (only if B fails too)"],
    record: ["REST builder accepts zero-balance build? (error text if not)", "tx bytes (≤ 1,100 budget?)", "CU consumed", "path chosen: A / B / C", "Explorer link"],
    sends: true,
  },
  {
    id: "T2",
    title: "Bracket",
    what: 'greaterTrigger/lessTrigger with orderKind "ioc", $5, ±0.6%.',
    commands: ["t2 --live   (opens with bracket, then prints trader state)", "status --symbol SOL"],
    record: ['"ioc" accepted?', "trigger rows in trader state (indices, prices, sides)", "side spelling accepted (buy/sell or bid/ask)"],
    sends: true,
  },
  {
    id: "T3",
    title: "Costs",
    what: "Rent for cross account, isolated child, conditional-orders account, ATA; who paid; refundable?; priority fee.",
    commands: ["t3 --live --sig <T1 signature>", "t3 --live --sig <onboarding signature>"],
    record: ["lamports per created account and payer", "tx fee + priority fee", "closable/refundable (ask Phoenix Q5 if unclear)"],
    sends: false,
  },
  {
    id: "T4",
    title: "No-fill",
    what: "Open whose IOC cannot fill (maxPriceInTicks 1% on the wrong side of mark).",
    commands: ["t4 --live   (simulates first; send only to see the on-chain failure)"],
    record: ["whole tx reverts incl. the collateral transfer?", "error / log line", "fee paid for the failed tx"],
    sends: true,
  },
  {
    id: "T5",
    title: "Settle",
    what: "Let the T2 bet settle by itself; watch until the position is gone.",
    commands: ["t5 --live --symbol SOL   (polls every 15 s)"],
    record: ["closeReason", "other leg cancelled (one-cancels-other)?", "collateral swept to parent and how fast", "builder fee direct or pending", "Explorer link (auto-settled)"],
    sends: false,
  },
  {
    id: "T6",
    title: "Cash out",
    what: "Open a second bet, then cancel its triggers + reduce-only close in one tx.",
    commands: ["t2 --live   (second bet)", "t6 --live --symbol SOL"],
    record: ["correct isolated subaccount hit?", "sweep to parent happened?", "Explorer link (cashed out)"],
    sends: true,
  },
  {
    id: "T7",
    title: "Margin",
    what: "After the fill: isolated collateral = transferAmount − open fee (no targetLeverage sweep); compare estimatedLiquidationPriceUsd with §4.4 at the actual fill.",
    commands: ["t7 --live --symbol SOL   (uses the last run record)"],
    record: ["isolated collateral vs transferAmount − fee", "Phoenix liq estimate vs ours at actual fill", "difference in $ and %"],
    sends: false,
  },
  {
    id: "T8",
    title: "Concurrency",
    what: "Second concurrent SOL bet via REST (expect merge) and via Rise flow with an explicit subaccountIndex.",
    commands: ["t8 --live --via rest", "t8 --live --via rise --subaccount 2", "status --symbol SOL"],
    record: ["REST: merged into the same isolated subaccount or separate?", "Rise with subaccountIndex: separate position?"],
    sends: true,
  },
];

export function findTest(id: string): SpikeTest | undefined {
  const key = id.toUpperCase();
  return SPIKE_TESTS.find((t) => t.id === key);
}
