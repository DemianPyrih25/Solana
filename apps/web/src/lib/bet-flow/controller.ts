/**
 * The bet flow state machine behind the "Place bet" sheet (PLAN §5.2 F1 → F2 → F6). Framework-free
 * (the React hook subscribes with useSyncExternalStore), so tests drive it end to end with a mock
 * wallet and a mock API.
 *
 *   start → checking → [attest] → [onboard] → building → review → signing → sending
 *         → success | checking_bet → success | unknown
 *   any step → error (human-readable, with a recovery action) · QUOTE_CHANGED → requote
 */
import type { AttestChallengeResponse, BetSubmitResponse, MyBetView, QuoteRequestBody, QuoteResponse } from "../api-types";
import { ApiClientError } from "../api/client";
import { errorDetails } from "../wallet/api";
import { submitOutcomeError, toFlowError, type FlowError } from "./errors";
import {
  attestationNeeded,
  buildBet,
  freshQuote,
  isPlaced,
  isRegistered,
  isStale,
  signAndSubmit,
  signAttestation,
  signOnboarding,
  startOnboarding,
  waitForBet,
  waitRegistered,
  type BuiltBet,
  type FlowDeps,
} from "./flow";

export type FlowState =
  | { readonly step: "idle" }
  | { readonly step: "checking"; readonly note: string }
  | { readonly step: "attest"; readonly challenge: AttestChallengeResponse; readonly busy: boolean }
  | { readonly step: "onboard"; readonly tx: string; readonly message: string; readonly busy: "idle" | "signing" | "waiting" }
  | { readonly step: "building"; readonly note: string }
  | { readonly step: "requote"; readonly quote: QuoteResponse; readonly message: string; readonly previous: RequotePrevious | null }
  | { readonly step: "review"; readonly built: BuiltBet }
  | { readonly step: "signing"; readonly built: BuiltBet }
  | { readonly step: "sending"; readonly built: BuiltBet }
  | { readonly step: "checking_bet"; readonly built: BuiltBet; readonly signature: string | null }
  | { readonly step: "success"; readonly built: BuiltBet; readonly result: BetSubmitResponse; readonly bet: MyBetView | null }
  | { readonly step: "unknown"; readonly built: BuiltBet; readonly signature: string | null; readonly solscanUrl: string | null }
  | { readonly step: "error"; readonly error: FlowError; readonly built: BuiltBet | null };

export type FlowStep = FlowState["step"];

export interface RequotePrevious {
  readonly chance: number;
  readonly getBackIfTarget: number;
  readonly getBackIfStop: number;
}

/** Progress shown in the sheet header (F6: building → waiting for signature → sending → confirmed). */
export const PROGRESS: readonly { step: FlowStep[]; label: string }[] = [
  { step: ["checking", "attest", "onboard", "building", "requote"], label: "Preparing" },
  { step: ["review"], label: "Review" },
  { step: ["signing"], label: "Sign" },
  { step: ["sending", "checking_bet"], label: "Sending" },
  { step: ["success", "unknown"], label: "Live" },
];

const BET_EXISTS_RETRY = { tries: 6, waitMs: 5_000 } as const;

export class BetFlowController {
  private state: FlowState = { step: "idle" };
  private listeners = new Set<() => void>();
  /** Bumped on every start/close: late async results from an older run are dropped. */
  private run = 0;
  private request: Omit<QuoteRequestBody, "wallet"> | null = null;
  /** Last build this session that was never signed (blocks a rebuild until it expires server-side). */
  private abandoned: BuiltBet | null = null;
  private onboardTried = false;

  constructor(private readonly deps: FlowDeps) {}

  getState = (): FlowState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(next: FlowState) {
    this.state = next;
    for (const l of this.listeners) l();
  }

  private guard(run: number): boolean {
    return run === this.run;
  }

  private fail(run: number, err: unknown, stage: Parameters<typeof toFlowError>[1], built: BuiltBet | null = null) {
    if (!this.guard(run)) return;
    let error = toFlowError(err, stage);
    if (error.kind === "bet_exists" && this.abandoned && this.request?.symbol === this.abandoned.build.describe.symbol) {
      error = {
        ...error,
        title: "Your last bet is still expiring",
        message: "The unsigned bet from a moment ago is still valid on the network. It expires within about a minute; try again then. Nothing was charged.",
        recovery: "requote",
        links: [],
      };
    }
    this.set({ step: "error", error, built });
  }

  /** "Place bet": eligibility → account → fresh quote → build → review. */
  start(request: Omit<QuoteRequestBody, "wallet">): Promise<void> {
    const run = ++this.run;
    this.request = request;
    this.onboardTried = false;
    return this.begin(run);
  }

  private async begin(run: number): Promise<void> {
    this.set({ step: "checking", note: "Checking your wallet…" });
    let challenge: AttestChallengeResponse | null;
    try {
      challenge = await attestationNeeded(this.deps);
    } catch (err) {
      return this.fail(run, err, "attest");
    }
    if (!this.guard(run)) return;
    if (challenge) return this.set({ step: "attest", challenge, busy: false });
    return this.account(run);
  }

  /** The attestation sheet's "Sign to confirm" (the checkbox is ticked in the UI). */
  async confirmAttestation(): Promise<void> {
    const s = this.state;
    if (s.step !== "attest" || s.busy) return;
    const run = this.run;
    this.set({ ...s, busy: true });
    try {
      await signAttestation(this.deps, s.challenge);
    } catch (err) {
      return this.fail(run, err, "attest");
    }
    if (!this.guard(run)) return;
    return this.account(run);
  }

  private async account(run: number): Promise<void> {
    this.set({ step: "checking", note: "Checking your Before balance…" });
    const registered = await isRegistered(this.deps);
    if (!this.guard(run)) return;
    if (registered === false) return this.onboard(run);
    return this.build(run);
  }

  private async onboard(run: number): Promise<void> {
    this.onboardTried = true;
    this.set({ step: "checking", note: "Setting up your Before balance (one time)…" });
    try {
      const res = await startOnboarding(this.deps);
      if (!this.guard(run)) return;
      if (res.status === "needs_signature" && res.tx) return this.set({ step: "onboard", tx: res.tx, message: res.message, busy: "idle" });
      if (res.status === "submitted" && !(await waitRegistered(this.deps))) {
        if (!this.guard(run)) return;
        throw new ApiClientError(0, "ONBOARD_PENDING", "Your Before balance is still being set up. Try again in a moment.");
      }
    } catch (err) {
      return this.fail(run, err, "onboard");
    }
    if (!this.guard(run)) return;
    return this.build(run);
  }

  /** API onboarding: "Sign to set up" (one extra signature, once; Phoenix co-signs and sends). */
  async confirmOnboarding(): Promise<void> {
    const s = this.state;
    if (s.step !== "onboard" || s.busy !== "idle") return;
    const run = this.run;
    this.set({ ...s, busy: "signing" });
    try {
      const res = await signOnboarding(this.deps, s.tx, () => {
        if (this.guard(run)) this.set({ ...s, busy: "waiting" });
      });
      if (!this.guard(run)) return;
      if (!res.registered) throw new ApiClientError(0, "ONBOARD_PENDING", "Your Before balance is still being set up. Try again in a moment.");
    } catch (err) {
      return this.fail(run, err, "onboard");
    }
    return this.build(run);
  }

  private async build(run: number, quoteId?: string, attempt = 0): Promise<void> {
    const req = this.request;
    if (!req) return;
    this.set({ step: "building", note: attempt > 0 ? "Refreshing your bet…" : quoteId ? "Building your transaction…" : "Getting a fresh quote…" });
    try {
      const id = quoteId ?? (await freshQuote(this.deps, req)).quoteId;
      if (!this.guard(run)) return;
      if (!quoteId) this.set({ step: "building", note: "Building your transaction…" });
      const built = await buildBet(this.deps, id);
      if (!this.guard(run)) return;
      this.abandoned = null;
      return this.set({ step: "review", built });
    } catch (err) {
      if (!this.guard(run)) return;
      if (err instanceof ApiClientError) {
        if (err.code === "QUOTE_CHANGED") {
          const fresh = errorDetails(err)?.["quote"] as QuoteResponse | undefined;
          const prev = errorDetails(err)?.["previous"] as RequotePrevious | undefined;
          if (fresh?.quoteId) return this.set({ step: "requote", quote: fresh, message: err.message, previous: prev ?? null });
        }
        // One silent re-quote when the quote expired between "Place bet" and the build.
        if (err.code === "QUOTE_EXPIRED" && attempt === 0) return this.build(run, undefined, 1);
        if (err.code === "NEEDS_ONBOARDING" && !this.onboardTried) return this.onboard(run);
        if (err.code === "ATTESTATION_REQUIRED" && attempt === 0) return this.begin(run);
        // Our own unsigned bet from a moment ago is still pending server-side: wait it out quietly.
        if (err.code === "BET_EXISTS" && this.abandoned && attempt < BET_EXISTS_RETRY.tries) {
          await this.deps.sleep(BET_EXISTS_RETRY.waitMs);
          if (!this.guard(run)) return;
          return this.build(run, undefined, attempt + 1);
        }
      }
      return this.fail(run, err, "build");
    }
  }

  /** Requote modal: "Confirm the new numbers". */
  acceptRequote(): Promise<void> {
    const s = this.state;
    if (s.step !== "requote" || !s.quote.quoteId) return Promise.resolve();
    return this.build(this.run, s.quote.quoteId);
  }

  /** Review sheet: "Sign and place bet". A stale build is rebuilt silently first (§5.2 F6). */
  async confirm(): Promise<void> {
    const s = this.state;
    if (s.step !== "review") return;
    const run = this.run;
    if (isStale(s.built, this.deps.now())) {
      this.abandoned = s.built;
      await this.build(run);
      const next = this.state;
      if (next.step !== "review" || !this.guard(run)) return;
      return this.sign(run, next.built);
    }
    return this.sign(run, s.built);
  }

  private async sign(run: number, built: BuiltBet): Promise<void> {
    this.set({ step: "signing", built });
    let result: BetSubmitResponse;
    try {
      result = await signAndSubmit(this.deps, built, (phase) => {
        if (phase === "sending" && this.guard(run)) this.set({ step: "sending", built });
      });
    } catch (err) {
      const signed = this.state.step === "sending";
      if (!signed) this.abandoned = built;
      return this.fail(run, err, signed ? "submit" : "sign", built);
    }
    if (!this.guard(run)) return;
    this.abandoned = null;
    return this.settle(run, built, result);
  }

  private async settle(run: number, built: BuiltBet, result: BetSubmitResponse): Promise<void> {
    if (result.outcome === "confirmed") return this.set({ step: "success", built, result, bet: result.bet });
    if (result.outcome === "failed" || result.outcome === "expired") {
      return this.set({ step: "error", error: submitOutcomeError(result.outcome, result.message), built: null });
    }
    // pending: the chain hasn't answered yet (PENDING_UNKNOWN); reconcile-on-read decides.
    this.set({ step: "checking_bet", built, signature: result.signature });
    const bet = await waitForBet(this.deps, built.build.betId);
    if (!this.guard(run)) return;
    if (bet && isPlaced(bet.status)) {
      return this.set({ step: "success", built, result: { ...result, outcome: "confirmed", status: bet.status, solscanUrl: bet.openUrl ?? result.solscanUrl }, bet });
    }
    if (bet?.status === "FAILED_OPEN") {
      return this.set({ step: "error", error: submitOutcomeError("failed", "Not placed. Nothing was charged."), built: null });
    }
    return this.set({ step: "unknown", built, signature: result.signature, solscanUrl: result.solscanUrl });
  }

  /** The error card's primary button. */
  retry(): Promise<void> {
    const s = this.state;
    if (s.step !== "error") return Promise.resolve();
    const run = this.run;
    switch (s.error.recovery) {
      case "attest":
        return this.begin(run);
      case "onboard":
        this.onboardTried = false;
        return this.onboard(run);
      case "retry":
        // Declined or wallet busy with a still-fresh build: sign the same bytes again.
        if (s.built && !isStale(s.built, this.deps.now()) && (s.error.kind === "rejected" || s.error.kind === "wallet_busy" || s.error.kind === "wallet")) {
          return this.sign(run, s.built);
        }
        return this.begin(run);
      case "requote":
        return this.build(run);
      case "close":
        this.close();
        return Promise.resolve();
    }
  }

  /** Closing the sheet abandons whatever was in flight (an unsigned tx simply expires). */
  close(): void {
    const s = this.state;
    if (s.step === "review" || (s.step === "error" && s.built && s.error.kind !== "failed")) this.abandoned = s.built;
    this.run++;
    this.set({ step: "idle" });
  }
}
