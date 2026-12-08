/**
 * The demo bet flow: the same states and methods as the real {@link BetFlowController}, so the
 * existing "Place bet" sheet, the review card and the "Bet placed" screen render demo bets
 * unchanged (pass it wherever a {@link BetFlowDriver} is accepted).
 *
 *   start → building ("Getting a fresh quote…", the REAL POST /api/quote, no wallet)
 *         → review (the engine's numbers) → signing (simulated, no wallet popup) → sending
 *         → success (bet stored locally with a "demo-…" signature)
 *   A quote older than its TTL is refreshed on confirm; changed numbers show "requote" first.
 *
 * Never calls /api/bets, /api/attest, /api/onboard or a wallet. Framework-free and unit-tested.
 */
import type { BetBuildResponse, BetDescribe, BetSubmitResponse, QuoteRequestBody, QuoteResponse } from "../api-types";
import type { BetFlowController, FlowState, RequotePrevious } from "../bet-flow/controller";
import { toFlowError, type FlowError } from "../bet-flow/errors";
import type { BuiltBet } from "../bet-flow/flow";
import { DEMO_PREFIX, DemoError, demoBetView, placeDemoBet, priceText, type DemoBet } from "./model";
import type { DemoStore } from "./store";

/**
 * What the bet sheet needs from a flow: the real {@link BetFlowController} and the demo one both
 * satisfy it. Wiring: type `BetFlowSheet`'s `controller` prop as this.
 */
export type BetFlowDriver = Pick<
  BetFlowController,
  "getState" | "subscribe" | "start" | "confirm" | "close" | "retry" | "acceptRequote" | "confirmAttestation" | "confirmOnboarding"
>;

export interface DemoFlowDeps {
  /** POST /api/quote (walletApi.quote). Called WITHOUT a wallet. */
  readonly quote: (body: QuoteRequestBody) => Promise<QuoteResponse>;
  readonly store: DemoStore;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly random?: () => number;
}

/** Simulated wallet moments, so the screens read like the real flow without pretending to be slow. */
export const DEMO_TIMING = { signMs: 650, sendMs: 450, quoteTtlMs: 15_000 } as const;

/** Builds the sheet's "built bet" from a real quote: no transaction, no programs, no network costs. */
export function demoBuilt(q: QuoteResponse, betId: string, code: string, builtAt: number): BuiltBet {
  const up = q.direction === "up_first";
  const U = q.levels.upper.price;
  const L = q.levels.lower.price;
  const target = up ? U : L;
  const stop = up ? L : U;
  const money = (x: number) => `$${x.toFixed(2)}`;
  const describe: BetDescribe = {
    question: `Will ${q.symbol} hit ${priceText(target)} before ${priceText(stop)}?`,
    symbol: q.symbol,
    direction: q.direction,
    target,
    stop,
    chance: q.chance,
    chanceLabel: `${(q.chance * 100).toFixed(1)}% chance (from price distance)`,
    stakeUsd: q.stake.usd,
    getBackIfTarget: q.outcomes.getBackIfTarget,
    getBackIfTargetAtLeast: q.outcomes.getBackIfTargetAtLeast,
    getBackIfStop: q.outcomes.getBackIfStop,
    worstCase: 0,
    feesAndFunding: q.outcomes.feesAndFunding,
    medianDays: q.timing.medianDays,
    summary: `If ${priceText(target)} first: get back ${money(q.outcomes.getBackIfTarget)} · If ${priceText(stop)} first: get back ${money(q.outcomes.getBackIfStop)}`,
    lines: ["Demo bet: no real money, nothing is sent on-chain."],
    network: { feeLamports: 0, feeSol: 0, priorityMicroLamportsPerCu: 0, computeUnitLimit: 0, firstBetSetupSol: null, setupRefundable: null },
    deposit: { needed: false, usd: 0 },
    withdrawFeeUsd: 0,
    tx: { bytes: 0, programs: [], memo: "demo", lastValidBlockHeight: 0, simulatedUnits: null },
    canary: false,
  };
  const build: BetBuildResponse = {
    betId,
    code,
    tx: "",
    txBase64: "",
    submit: { path: "", modes: [] },
    describe,
    quote: q,
  };
  return { build, inspection: { bytes: 0, feePayer: "", signers: [], programs: [], programLabels: [], memos: [] }, builtAt };
}

/** True for a built bet / placed bet made by the demo flow (hide tx details, Solscan, network lines). */
export const isDemoBuilt = (b: BuiltBet | null | undefined): boolean => !!b && b.build.betId.startsWith(DEMO_PREFIX);

function demoError(kind: FlowError["kind"], title: string, message: string, recovery: FlowError["recovery"]): FlowError {
  return { kind, title, message, recovery, links: [], nothingCharged: true };
}

export class DemoBetFlowController implements BetFlowDriver {
  private state: FlowState = { step: "idle" };
  private listeners = new Set<() => void>();
  private run = 0;
  private request: Omit<QuoteRequestBody, "wallet"> | null = null;
  private n = 0;

  constructor(private readonly deps: DemoFlowDeps) {}

  getState = (): FlowState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(next: FlowState) {
    this.state = next;
    for (const l of this.listeners) l();
  }

  private ids(): { betId: string; code: string } {
    const r = this.deps.random ?? Math.random;
    const part = () => Math.floor(r() * 36 ** 6).toString(36).padStart(6, "0");
    this.n++;
    return { betId: `${DEMO_PREFIX}${part()}${this.n}`, code: part() };
  }

  /** "Bet": fresh real quote → review. */
  start(request: Omit<QuoteRequestBody, "wallet">): Promise<void> {
    const run = ++this.run;
    this.request = request;
    return this.build(run);
  }

  private async fetchQuote(): Promise<QuoteResponse> {
    const req = this.request;
    if (!req) throw new Error("no request");
    // Never with a wallet: the demo has none, and canary mode must not apply.
    return this.deps.quote({ symbol: req.symbol, direction: req.direction, upper: req.upper, lower: req.lower, stake: req.stake });
  }

  private blocked(q: QuoteResponse): FlowError | null {
    const block = q.guards.issues.find((i) => i.severity === "block" && !i.bypassed);
    if (q.bettable && !block) return null;
    return demoError("not_bettable", "This bet can't be placed", block?.message ?? "This bet can't be placed right now.", "close");
  }

  private balanceError(q: QuoteResponse): FlowError | null {
    const s = this.deps.store.get();
    const balance = s?.balance ?? 0;
    if (q.stake.usd <= balance + 1e-9) return null;
    return demoError(
      "needs_funding",
      "Not enough demo balance",
      `You have $${balance.toFixed(2)} of demo money left. Lower the stake, or reset the demo to start again at $100.`,
      "close",
    );
  }

  private async build(run: number): Promise<void> {
    this.set({ step: "building", note: "Getting a fresh quote…" });
    let q: QuoteResponse;
    try {
      q = await this.fetchQuote();
    } catch (err) {
      if (run !== this.run) return;
      return this.set({ step: "error", error: toFlowError(err, "build"), built: null });
    }
    if (run !== this.run) return;
    const err = this.blocked(q) ?? this.balanceError(q);
    if (err) return this.set({ step: "error", error: err, built: null });
    const { betId, code } = this.ids();
    this.set({ step: "review", built: demoBuilt(q, betId, code, this.deps.now()) });
  }

  /** Review → simulated signature → stored locally. A quote past its TTL is refreshed first. */
  async confirm(): Promise<void> {
    const s = this.state;
    if (s.step !== "review") return;
    const run = this.run;
    let built = s.built;
    if (this.deps.now() - built.builtAt > DEMO_TIMING.quoteTtlMs) {
      this.set({ step: "building", note: "Refreshing your bet…" });
      let fresh: QuoteResponse;
      try {
        fresh = await this.fetchQuote();
      } catch (err) {
        if (run !== this.run) return;
        return this.set({ step: "error", error: toFlowError(err, "build"), built: null });
      }
      if (run !== this.run) return;
      const err = this.blocked(fresh) ?? this.balanceError(fresh);
      if (err) return this.set({ step: "error", error: err, built: null });
      const prev = built.build.quote;
      const moved =
        Math.abs(fresh.chance - prev.chance) >= 0.001 ||
        Math.abs(fresh.outcomes.getBackIfTarget - prev.outcomes.getBackIfTarget) >= 0.01 ||
        Math.abs(fresh.outcomes.getBackIfStop - prev.outcomes.getBackIfStop) >= 0.01;
      if (moved) {
        const previous: RequotePrevious = { chance: prev.chance, getBackIfTarget: prev.outcomes.getBackIfTarget, getBackIfStop: prev.outcomes.getBackIfStop };
        return this.set({ step: "requote", quote: fresh, message: "The price moved while you were deciding.", previous });
      }
      built = demoBuilt(fresh, built.build.betId, built.build.code, this.deps.now());
    }
    return this.sign(run, built);
  }

  /** Requote card: "Use new numbers" → review with the fresh quote. */
  acceptRequote(): Promise<void> {
    const s = this.state;
    if (s.step !== "requote") return Promise.resolve();
    const { betId, code } = this.ids();
    this.set({ step: "review", built: demoBuilt(s.quote, betId, code, this.deps.now()) });
    return Promise.resolve();
  }

  private async sign(run: number, built: BuiltBet): Promise<void> {
    this.set({ step: "signing", built });
    await this.deps.sleep(DEMO_TIMING.signMs);
    if (run !== this.run) return;
    this.set({ step: "sending", built });
    await this.deps.sleep(DEMO_TIMING.sendMs);
    if (run !== this.run) return;
    let bet: DemoBet;
    try {
      const now = this.deps.now();
      this.deps.store.ensure(now);
      let placed: DemoBet | null = null;
      this.deps.store.update((st) => {
        const r = placeDemoBet(st, built.build.quote, { now, ...(this.deps.random ? { random: this.deps.random } : {}) });
        placed = r.bet;
        return r.state;
      });
      if (!placed) throw new DemoError("BAD_QUOTE", "The demo couldn't be saved on this device.");
      bet = placed;
    } catch (err) {
      const e =
        err instanceof DemoError
          ? err.code === "INSUFFICIENT_DEMO_BALANCE"
            ? demoError("needs_funding", "Not enough demo balance", err.message, "close")
            : demoError("not_bettable", "This bet can't be placed", err.message, "close")
          : toFlowError(err, "build");
      return this.set({ step: "error", error: e, built: null });
    }
    const view = demoBetView(bet, built.build.quote.mark, this.deps.now());
    // The placed bet keeps its own id/code (the store's), so /bets/{id} finds it.
    const placedBuilt: BuiltBet = { ...built, build: { ...built.build, betId: bet.id, code: bet.code } };
    const result: BetSubmitResponse = {
      betId: bet.id,
      kind: "open",
      status: "OPEN",
      signature: bet.signature,
      outcome: "confirmed",
      solscanUrl: null,
      message: "Demo bet placed. No real money moved and nothing was sent on-chain.",
      bet: view,
    };
    this.set({ step: "success", built: placedBuilt, result, bet: view });
  }

  /** Error card's button: start over with the same request (or close). */
  retry(): Promise<void> {
    const s = this.state;
    if (s.step !== "error") return Promise.resolve();
    if (s.error.recovery === "close" || !this.request) {
      this.close();
      return Promise.resolve();
    }
    return this.build(this.run);
  }

  /** No eligibility check or account setup in the demo. */
  confirmAttestation(): Promise<void> {
    return Promise.resolve();
  }

  confirmOnboarding(): Promise<void> {
    return Promise.resolve();
  }

  close(): void {
    this.run++;
    this.set({ step: "idle" });
  }
}
