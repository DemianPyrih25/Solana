"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { BetDescribe, MyBetView, QuoteResponse } from "@/lib/api-types";
import type { BetFlowController, FlowState } from "@/lib/bet-flow/controller";
import type { BuiltBet } from "@/lib/bet-flow/flow";
import { BetConfirm } from "@/components/bet/BetConfirm";
import { BetPlaced, type PlacedBet } from "@/components/bet/BetPlaced";
import { BetWon } from "@/components/bet/BetWon";

/** Fixture numbers from design.pen (SOL $61.83, $70 before $58, $10). Development only. */
const NOW = Date.parse("2026-12-06T17:02:00Z");

const quote: QuoteResponse = {
  quoteId: "q_dev",
  expiresAt: new Date(NOW + 15_000).toISOString(),
  ttlMs: 15_000,
  bettable: true,
  canary: false,
  symbol: "SOL",
  direction: "up_first",
  mark: 61.83,
  markSlot: 1,
  computedAt: new Date(NOW - 1_400).toISOString(),
  levels: {
    upper: { price: 70, ticks: 7000, distance: 0.1321, role: "target" },
    lower: { price: 58, ticks: 5800, distance: 0.0619, role: "stop" },
  },
  stake: { usd: 10, native: "10000000" },
  chance: 0.319,
  timing: { meanDays: 3.8, meanIfUpDays: 4.9, meanIfDownDays: 3.3, medianDays: 2.8, p90Days: 8.3, within1Day: 0.15, over7Days: 0.15 },
  outcomes: { getBackIfTarget: 31.33, getBackIfTargetAtLeast: 31.1, getBackIfStop: 0.42, worstCase: 0, feesAndFunding: 0.32 },
  guards: { status: "ok", issues: [] },
  costs: { firstBetSetupSol: null, setupRefundable: null, withdrawFeeUsd: 0.5 },
  underTheHood: {
    side: "long",
    lots: 2611,
    size: 2.611,
    notional: 161.43,
    leverage: 16.1,
    worstEntry: 62.14,
    liquidationAtWorstFill: 58.4,
    liquidationAfterStress: 58.6,
    liquidationBound: 57.9,
    bankruptcy: 57.5,
    stopExecutionPrice: 57.97,
    targetExecutionPrice: 70,
    atRisk: 9.58,
    toWin: 21.33,
    centsPerDollar: 2.1,
    overheadPts: 0.4,
    fees: { open: 0.11, closeAtTarget: 0.12, closeAtStop: 0.1 },
    estFunding: { ifTarget: 0.05, ifStop: 0.02 },
  } as QuoteResponse["underTheHood"],
};

const describe: BetDescribe = {
  question: "Will SOL hit $70 before $58?",
  symbol: "SOL",
  direction: "up_first",
  target: 70,
  stop: 58,
  chance: 0.319,
  chanceLabel: "31.9% chance (from price distance)",
  stakeUsd: 10,
  getBackIfTarget: 31.33,
  getBackIfTargetAtLeast: 31.1,
  getBackIfStop: 0.42,
  worstCase: 0,
  feesAndFunding: 0.32,
  medianDays: 2.8,
  summary: "If $70 first: get back $31.33 · If $58 first: get back $0.42",
  lines: [],
  network: { feeLamports: 10_000, feeSol: 0.00001, priorityMicroLamportsPerCu: 10, computeUnitLimit: 350_000, firstBetSetupSol: null, setupRefundable: null },
  deposit: { needed: false, usd: 0 },
  withdrawFeeUsd: 0.5,
  tx: { bytes: 900, programs: ["ComputeBudget", "Phoenix", "Memo"], memo: "before:v1:dev", lastValidBlockHeight: 1_000, simulatedUnits: 200_000 },
  canary: false,
};

const built: BuiltBet = {
  build: { betId: "bet_dev", code: "sol-70-58-8fK2", tx: "", txBase64: "", submit: { path: "/api/bets/bet_dev/submit", modes: ["signature"] }, describe, quote } as unknown as BuiltBet["build"],
  inspection: { bytes: 900, feePayer: "7xKp3fA9", signers: ["7xKp3fA9"], programs: [], programLabels: ["Phoenix", "Compute Budget", "Memo"], memos: ["before:v1:dev"] },
  builtAt: NOW,
} as BuiltBet;

const SIG = "4dXqVb2r8sJm1nP7k3Lw9Hc5Tg6Yz0Qa2Ue4Rf8Do9Lm2";

const openBet: MyBetView = {
  id: "bet_dev",
  code: "sol-70-58-8fK2",
  symbol: "SOL",
  direction: "up",
  directionCode: "up_first",
  question: "Will SOL hit $70 before $58?",
  upper: 70,
  lower: 58,
  target: 70,
  stop: 58,
  stake: 10,
  entryPrice: 61.83,
  chanceAtEntry: 0.319,
  status: "OPEN",
  statusLine: "Live",
  settled: false,
  openedAt: new Date(NOW).toISOString(),
  createdAt: new Date(NOW).toISOString(),
  settledAt: null,
  getBackIfTarget: 31.33,
  getBackIfTargetAtLeast: 31.1,
  getBackIfStop: 0.42,
  summary: "",
  liveChance: 0.319,
  cashOutValue: 10,
  canCashOut: true,
  canCollect: false,
  openSig: SIG,
  closeSig: null,
  openUrl: `https://solscan.io/tx/${SIG}`,
  closeUrl: null,
  isCanary: false,
} as MyBetView;

const wonBet: MyBetView = {
  ...openBet,
  status: "WON",
  statusLine: "Won",
  settled: true,
  settledAt: "2026-12-06T17:42:08Z",
  returned: 31.33,
  result: 21.33,
  closeSig: "4vJ9ab7Xc2kQ2m",
  closeUrl: "https://solscan.io/tx/4vJ9ab7Xc2kQ2m",
  canCashOut: false,
} as MyBetView;

const placed: PlacedBet = {
  built,
  result: { betId: "bet_dev", kind: "open", status: "OPEN", signature: SIG, outcome: "confirmed", solscanUrl: `https://solscan.io/tx/${SIG}`, message: "", bet: openBet } as PlacedBet["result"],
  bet: openBet,
  confirmedMs: 1_200,
  at: NOW,
};

const noop = () => Promise.resolve();
const controller = { start: noop, confirmAttestation: noop, confirmOnboarding: noop, acceptRequote: noop, confirm: noop, retry: noop, close: () => undefined } as unknown as BetFlowController;

const STATES: Record<string, FlowState> = {
  building: { step: "building", note: "Locking your prices…" },
  review: { step: "review", built },
  signing: { step: "signing", built },
  sending: { step: "sending", built },
  attest: {
    step: "attest",
    busy: false,
    challenge: { statements: ["I am not in the United States or another restricted region.", "I accept the Phoenix Terms (https://www.phoenix.trade/terms-of-service) for trading on Phoenix."] },
  } as unknown as FlowState,
  error: {
    step: "error",
    built: null,
    error: { kind: "needs_funding", title: "Add USDC to bet", message: "Your wallet has $4.20 USDC. This bet needs $10.00.", recovery: "retry", nothingCharged: true, links: [{ label: "Swap SOL to USDC", href: "https://jup.ag" }] },
  } as unknown as FlowState,
};

export function BetPreview() {
  const s = useSearchParams().get("state") ?? "signing";
  const nav = (
    <nav className="flex flex-wrap gap-2 px-8 py-3 font-mono text-[11px] text-ink-3" aria-label="States">
      {[...Object.keys(STATES), "placed", "won"].map((k) => (
        <Link key={k} href={`/dev/bet?state=${k}`} className={k === s ? "text-ink underline" : "hover:text-ink"}>
          {k}
        </Link>
      ))}
    </nav>
  );
  if (s === "placed") return <BetPlaced placed={placed} mark={61.83} tick={0.01} onAnother={() => undefined} />;
  if (s === "won") return <BetWon bet={wonBet} mark={70} tick={0.01} wallet={{ before: 310.49, after: 341.82 }} />;
  const state = STATES[s] ?? STATES.signing!;
  return (
    <>
      {nav}
      <BetConfirm
        controller={controller}
        state={state}
        symbol="SOL"
        mark={61.83}
        tick={0.01}
        levels={{ upper: 70, lower: 58 }}
        direction="up"
        stake={10}
        quote={undefined}
        walletName="Solflare"
        walletAddress="7xKpQ2b9mWv3fA9"
        solUsd={61.83}
      />
    </>
  );
}
