/**
 * Test doubles for the wallet + bet flow: a mock wallet connector backed by a throwaway in-memory
 * keypair (generated per test, never stored), real unsigned transactions composed with the server's
 * composer, and a scriptable mock of our API. No network, no real signing of anything on chain.
 * Imported by *.test.ts only.
 */
import type { KeyPairSigner } from "@solana/kit";
import { signBytes } from "@solana/kit";
import type {
  AttestChallengeResponse,
  BalanceResponse,
  BetBuildResponse,
  BetDescribe,
  BetSubmitResponse,
  MyBetView,
  OnboardResponse,
  QuoteResponse,
} from "../api-types";
import { BLOCKHASH, FLIGHT, fakeIx, newWallet, sigOf, signWireTx } from "../../server/__fixtures__/chain";
import { composeTransaction, fromApiInstruction, type ApiInstruction } from "../../server/chain/tx";
import { ApiClientError } from "../api/client";
import type { WalletApi } from "../wallet/api";
import type { WalletConnector } from "../wallet/types";
import type { FlowDeps } from "./flow";

export { newWallet };

export interface UnsignedOpts {
  readonly memo?: string;
  readonly program?: string;
  readonly extraSigner?: string;
  readonly extraSigners?: readonly string[];
  readonly feePayer?: string;
}

export function unsignedTx(wallet: string, o: UnsignedOpts = {}): string {
  const ixs: ApiInstruction[] = [fakeIx(wallet, o.program ?? FLIGHT)];
  for (const signer of [...(o.extraSigner ? [o.extraSigner] : []), ...(o.extraSigners ?? [])]) {
    ixs.push({ programId: FLIGHT, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: [9] });
  }
  return composeTransaction({
    feePayer: o.feePayer ?? wallet,
    blockhash: BLOCKHASH,
    lastValidBlockHeight: 1_000,
    instructions: ixs.map(fromApiInstruction),
    ...(o.memo !== undefined ? { memo: o.memo } : {}),
  }).base64;
}

export interface MockWallet extends WalletConnector {
  readonly calls: { signMessage: number; signTransaction: number; signAndSend: number };
  /** Next signing request is declined like a wallet would (code 4001). */
  rejectNext(times?: number): void;
}

export function mockWallet(kp: KeyPairSigner, o: { id?: string; name?: string; signAndSend?: boolean; canSignMessage?: boolean } = {}): MockWallet {
  let rejects = 0;
  const calls = { signMessage: 0, signTransaction: 0, signAndSend: 0 };
  const maybeReject = () => {
    if (rejects > 0) {
      rejects--;
      throw Object.assign(new Error("User rejected the request."), { code: 4001 });
    }
  };
  const w: MockWallet = {
    id: o.id ?? "solflare",
    name: o.name ?? "Solflare",
    installed: true,
    canSignMessage: o.canSignMessage ?? true,
    calls,
    rejectNext(times = 1) {
      rejects = times;
    },
    async connect() {
      return { address: kp.address, label: "test" };
    },
    async disconnect() {},
    async signMessage(message) {
      calls.signMessage++;
      maybeReject();
      return new Uint8Array(await signBytes(kp.keyPair.privateKey, message));
    },
    async signTransaction(txBase64) {
      calls.signTransaction++;
      maybeReject();
      return signWireTx(kp, txBase64);
    },
  };
  if (o.signAndSend) {
    w.signAndSendTransaction = async (txBase64) => {
      calls.signAndSend++;
      maybeReject();
      return sigOf(await signWireTx(kp, txBase64));
    };
  }
  return w;
}

export const apiError = (status: number, code: string, message: string, details?: unknown) =>
  Object.assign(new ApiClientError(status, code, message), details === undefined ? {} : { details });

let n = 0;

export function quoteResponse(over: Partial<QuoteResponse> = {}): QuoteResponse {
  n++;
  return {
    quoteId: `q_${n}`,
    expiresAt: new Date(Date.now() + 15_000).toISOString(),
    ttlMs: 15_000,
    bettable: true,
    canary: false,
    symbol: "SOL",
    direction: "up_first",
    mark: 62.03,
    markSlot: 1,
    computedAt: new Date().toISOString(),
    levels: {
      upper: { price: 70, ticks: 7000, distance: 0.1285, role: "target" },
      lower: { price: 58, ticks: 5800, distance: 0.065, role: "stop" },
    },
    stake: { usd: 10, native: "10000000" },
    chance: 0.336,
    timing: { meanDays: 3.8, meanIfUpDays: 4.9, meanIfDownDays: 3.3, medianDays: 2.8, p90Days: 8.3, within1Day: 0.15, over7Days: 0.15 },
    outcomes: { getBackIfTarget: 21.79, getBackIfTargetAtLeast: 21.27, getBackIfStop: 3.58, worstCase: 0, feesAndFunding: 0.3 },
    guards: { status: "ok", issues: [] },
    costs: { firstBetSetupSol: null, setupRefundable: null, withdrawFeeUsd: 0.5 },
    underTheHood: {} as QuoteResponse["underTheHood"],
    ...over,
  };
}

export function describe(betId: string, over: Partial<BetDescribe> = {}): BetDescribe {
  return {
    question: "Will SOL hit $70 before $58?",
    symbol: "SOL",
    direction: "up_first",
    target: 70,
    stop: 58,
    chance: 0.336,
    chanceLabel: "33.6% chance (from price distance)",
    stakeUsd: 10,
    getBackIfTarget: 21.79,
    getBackIfTargetAtLeast: 21.27,
    getBackIfStop: 3.58,
    worstCase: 0,
    feesAndFunding: 0.3,
    medianDays: 2.8,
    summary: "If $70 first: get back $21.79 · If $58 first: get back $3.58",
    lines: [],
    network: { feeLamports: 10_000, feeSol: 0.00001, priorityMicroLamportsPerCu: 10, computeUnitLimit: 350_000, firstBetSetupSol: null, setupRefundable: null },
    deposit: { needed: false, usd: 0 },
    withdrawFeeUsd: 0.5,
    tx: { bytes: 900, programs: ["ComputeBudget", "Flight", "Memo"], memo: `before:v1:${betId}`, lastValidBlockHeight: 1_000, simulatedUnits: 200_000 },
    canary: false,
    ...over,
  };
}

export function betView(id: string, over: Partial<MyBetView> = {}): MyBetView {
  return {
    id,
    code: "abc12345",
    symbol: "SOL",
    direction: "up",
    directionCode: "up_first",
    question: "Will SOL hit $70 before $58?",
    upper: 70,
    lower: 58,
    target: 70,
    stop: 58,
    stake: 10,
    entryPrice: 62.05,
    chanceAtEntry: 0.336,
    status: "OPEN",
    statusLine: "Live",
    settled: false,
    openedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    settledAt: null,
    getBackIfTarget: 21.78,
    getBackIfTargetAtLeast: 21.26,
    getBackIfStop: 3.57,
    summary: "",
    canCashOut: true,
    canCollect: false,
    openSig: "sig",
    closeSig: null,
    openUrl: "https://solscan.io/tx/sig",
    closeUrl: null,
    isCanary: false,
    ...over,
  };
}

/** Scriptable API: defaults are the happy path for one attested, registered wallet. */
export class MockApi implements WalletApi {
  attested = true;
  registered = true;
  onboardTx: string | null = null;
  calls: string[] = [];
  submitted: { betId: string; body: { signature?: string; signedTx?: string } }[] = [];
  attestations: { wallet: string; message: string; signature: string }[] = [];
  betSeq = 0;
  /** Queue of overrides for the next buildBet calls (an error to throw, or null = default). */
  buildQueue: (Error | null)[] = [];
  quoteQueue: (Error | QuoteResponse | null)[] = [];
  submitOutcome: BetSubmitResponse["outcome"] = "confirmed";
  myBetsStatus: MyBetView["status"] = "OPEN";
  txFor: (wallet: string, memo: string) => string = (wallet, memo) => unsignedTx(wallet, { memo });

  async quote(body: { wallet?: string }) {
    this.calls.push(`quote:${body.wallet ?? ""}`);
    const next = this.quoteQueue.shift();
    if (next instanceof Error) throw next;
    return next ?? quoteResponse();
  }
  async attestChallenge(wallet: string): Promise<AttestChallengeResponse> {
    this.calls.push("attestChallenge");
    return { wallet, attested: this.attested, version: "v1", message: `Before wants you to confirm…\n${wallet}`, statements: ["I am 18 or older."], issuedAt: new Date().toISOString() };
  }
  async attest(body: { wallet: string; message: string; signature: string }) {
    this.calls.push("attest");
    this.attestations.push(body);
    this.attested = true;
    return { wallet: body.wallet, attested: true as const, version: "v1", attestedAt: new Date().toISOString() };
  }
  async onboard(body: { wallet: string; signedTx?: string }): Promise<OnboardResponse> {
    this.calls.push(body.signedTx ? "onboard:signed" : "onboard");
    if (body.signedTx) {
      this.registered = true;
      return { wallet: body.wallet, status: "submitted", via: "api", signature: "onboardSig", message: "Setting up…" };
    }
    if (this.registered) return { wallet: body.wallet, status: "registered", via: "preexisting", message: "ready" };
    return { wallet: body.wallet, status: "needs_signature", via: "api", tx: this.onboardTx ?? "", message: "Sign once to set up your Before balance." };
  }
  async balance(wallet: string): Promise<BalanceResponse> {
    this.calls.push("balance");
    return {
      wallet,
      registered: this.registered,
      balance: 0,
      withdrawable: null,
      idle: [],
      idleTotal: 0,
      withdrawFeeUsd: 0.5,
      whereIsMyMoney: "",
      stale: false,
      updatedAt: new Date().toISOString(),
    };
  }
  async buildBet(body: { quoteId: string; wallet: string }): Promise<BetBuildResponse> {
    this.calls.push(`build:${body.quoteId}`);
    const next = this.buildQueue.shift();
    if (next) throw next;
    const betId = `00000000-0000-4000-8000-${String(++this.betSeq).padStart(12, "0")}`;
    const d = describe(betId);
    const tx = this.txFor(body.wallet, d.tx.memo);
    return { betId, code: "abc12345", tx, txBase64: tx, submit: { path: `/api/bets/${betId}/submit`, modes: ["signature", "signedTx"] }, describe: d, quote: quoteResponse({ quoteId: null }) };
  }
  async submitBet(betId: string, body: { signature?: string; signedTx?: string }): Promise<BetSubmitResponse> {
    this.calls.push(body.signature ? "submit:signature" : "submit:signedTx");
    this.submitted.push({ betId, body });
    const o = this.submitOutcome;
    const status = o === "confirmed" ? "OPEN" : o === "pending" ? "PENDING_UNKNOWN" : "FAILED_OPEN";
    const message = o === "confirmed" ? "Your bet is live." : o === "expired" ? "Network busy: the transaction expired before it landed. Nothing was charged. Try again." : o === "failed" ? "The transaction failed on chain." : "Checking your bet…";
    return { betId, kind: "open", status, signature: "5ig", outcome: o, solscanUrl: "https://solscan.io/tx/5ig", message, bet: o === "confirmed" ? betView(betId) : null };
  }
  async myBets(wallet: string) {
    this.calls.push("myBets");
    const last = this.submitted.at(-1);
    return { wallet, bets: last ? [betView(last.betId, { status: this.myBetsStatus })] : [], stale: false, updatedAt: new Date().toISOString() };
  }
}

/** Deterministic clock + instant sleep that advances it. */
export function testClock(start = 1_700_000_000_000) {
  let t = start;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    advance(ms: number) {
      t += ms;
    },
  };
}

export function deps(api: WalletApi, connector: WalletConnector, wallet: string, clock = testClock()): FlowDeps {
  return { api, connector, wallet, now: clock.now, sleep: clock.sleep };
}
