import { describe as suite, expect, it } from "vitest";
import { base58ToBytes, decodeWireTransaction, verifyEd25519 } from "../../server/chain/tx";
import { BetFlowController, type FlowState } from "./controller";
import { apiError, deps, MockApi, mockWallet, newWallet, quoteResponse, testClock, unsignedTx } from "./test-helpers";

const REQ = { symbol: "SOL", direction: "up_first" as const, upper: 70, lower: 58, stake: 10 };

async function setup(o: { signAndSend?: boolean; id?: string; name?: string } = {}) {
  const kp = await newWallet();
  const api = new MockApi();
  const wallet = mockWallet(kp, o);
  const clock = testClock();
  const c = new BetFlowController(deps(api, wallet, kp.address, clock));
  const steps: FlowState["step"][] = [];
  c.subscribe(() => {
    const s = c.getState().step;
    if (steps.at(-1) !== s) steps.push(s);
  });
  return { kp, api, wallet, clock, c, steps };
}

function expectStep<S extends FlowState["step"]>(c: BetFlowController, step: S): Extract<FlowState, { step: S }> {
  const s = c.getState();
  expect(s.step).toBe(step);
  return s as Extract<FlowState, { step: S }>;
}

suite("bet flow: happy paths (mock wallet, no network)", () => {
  it("Solflare: quote → build → review → signTransaction → POST {signedTx} → live", async () => {
    const { kp, api, wallet, c, steps } = await setup();
    await c.start(REQ);
    const review = expectStep(c, "review");
    // The quote was fetched fresh for this wallet (canary mode, D13) before building.
    expect(api.calls.slice(0, 3)).toEqual(["attestChallenge", "balance", `quote:${kp.address}`]);
    expect(api.calls[3]).toMatch(/^build:q_\d+$/);
    expect(review.built.inspection.programLabels).toEqual(["ComputeBudget", "Flight", "Memo"]);
    expect(wallet.calls.signTransaction).toBe(0); // nothing signed before the user confirms

    await c.confirm();
    const done = expectStep(c, "success");
    expect(wallet.calls.signTransaction).toBe(1);
    expect(api.submitted).toHaveLength(1);
    const body = api.submitted[0]!.body;
    expect(body.signature).toBeUndefined();
    // The server receives a tx signed by the wallet over exactly the bytes we reviewed.
    const decoded = decodeWireTransaction(body.signedTx!);
    expect(decoded.feePayer).toBe(kp.address);
    expect(verifyEd25519(kp.address, decoded.messageBytes, decoded.signatures[0]!.signature!)).toBe(true);
    expect(done.result.solscanUrl).toMatch(/^https:\/\/solscan\.io\/tx\//);
    expect(done.bet?.entryPrice).toBe(62.05);
    expect(steps).toEqual(["checking", "building", "review", "signing", "sending", "success"]);
  });

  it("Phantom: signAndSendTransaction → POST {signature} (D10)", async () => {
    const { api, wallet, c } = await setup({ id: "phantom", name: "Phantom", signAndSend: true });
    await c.start(REQ);
    await c.confirm();
    expectStep(c, "success");
    expect(wallet.calls.signAndSend).toBe(1);
    expect(wallet.calls.signTransaction).toBe(0);
    expect(api.submitted[0]!.body.signature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/);
    expect(api.submitted[0]!.body.signedTx).toBeUndefined();
  });

  it("other wallets with signAndSend still sign only; the server sends", async () => {
    const { api, wallet, c } = await setup({ id: "backpack", name: "Backpack", signAndSend: true });
    await c.start(REQ);
    await c.confirm();
    expect(wallet.calls.signAndSend).toBe(0);
    expect(api.submitted[0]!.body.signedTx).toBeTruthy();
  });
});

suite("bet flow: attestation and onboarding", () => {
  it("asks for the attestation first, signs the exact message, then continues", async () => {
    const { kp, api, wallet, c } = await setup();
    api.attested = false;
    await c.start(REQ);
    const a = expectStep(c, "attest");
    expect(a.challenge.statements.length).toBeGreaterThan(0);
    expect(wallet.calls.signMessage).toBe(0);
    await c.confirmAttestation();
    expect(wallet.calls.signMessage).toBe(1);
    const stored = api.attestations[0]!;
    expect(stored.wallet).toBe(kp.address);
    expect(verifyEd25519(kp.address, new TextEncoder().encode(stored.message), base58ToBytes(stored.signature))).toBe(true);
    expectStep(c, "review");
  });

  it("a declined attestation is human-readable and retryable", async () => {
    const { api, wallet, c } = await setup();
    api.attested = false;
    await c.start(REQ);
    wallet.rejectNext();
    await c.confirmAttestation();
    const e = expectStep(c, "error");
    expect(e.error.kind).toBe("rejected");
    expect(e.error.message).toBe("Nothing was signed.");
    await c.retry();
    expectStep(c, "attest");
  });

  it("wallets without signMessage get a clear message", async () => {
    const kp = await newWallet();
    const api = new MockApi();
    api.attested = false;
    const c = new BetFlowController(deps(api, mockWallet(kp, { canSignMessage: false, name: "OldWallet" }), kp.address));
    await c.start(REQ);
    await c.confirmAttestation();
    const e = expectStep(c, "error");
    expect(e.error.message).toMatch(/OldWallet can't sign messages/);
  });

  it("API onboarding: one extra signature (Phoenix co-signs), then the bet", async () => {
    const { kp, api, wallet, c } = await setup();
    const onboarder = (await newWallet()).address;
    api.registered = false;
    api.onboardTx = unsignedTx(kp.address, { extraSigner: onboarder });
    await c.start(REQ);
    expectStep(c, "onboard");
    await c.confirmOnboarding();
    expect(wallet.calls.signTransaction).toBe(1);
    expect(api.calls).toContain("onboard:signed");
    expectStep(c, "review");
  });

  it("refuses an onboarding tx with two unknown co-signers (never reaches the wallet)", async () => {
    const { kp, api, wallet, c } = await setup();
    api.registered = false;
    api.onboardTx = unsignedTx(kp.address, { extraSigners: [(await newWallet()).address, (await newWallet()).address] });
    await c.start(REQ);
    await c.confirmOnboarding();
    const e = expectStep(c, "error");
    expect(e.error.kind).toBe("unsafe_tx");
    expect(e.error.message).toMatch(/unexpected signer/);
    expect(wallet.calls.signTransaction).toBe(0);
  });

  it("NEEDS_ONBOARDING from the build routes to onboarding once", async () => {
    const { kp, api, c } = await setup();
    api.buildQueue.push(apiError(409, "NEEDS_ONBOARDING", "Set up your Before balance first (one time)."));
    api.registered = true; // balance said registered (e.g. stale), the build disagrees
    api.onboardTx = unsignedTx(kp.address, { extraSigner: (await newWallet()).address });
    await c.start(REQ);
    // onboard() → registered (mock) → build again → review
    expectStep(c, "review");
    expect(api.calls.filter((x) => x.startsWith("build:"))).toHaveLength(2);
  });
});

suite("bet flow: errors are human-readable", () => {
  it("declined signature: 'No bet placed. Nothing was charged.' and retry re-signs the same tx", async () => {
    const { api, wallet, c } = await setup();
    await c.start(REQ);
    wallet.rejectNext();
    await c.confirm();
    const e = expectStep(c, "error");
    expect(e.error.kind).toBe("rejected");
    expect(e.error.message).toBe("No bet placed. Nothing was charged.");
    expect(api.submitted).toHaveLength(0);
    const builds = api.calls.filter((x) => x.startsWith("build:")).length;
    await c.retry();
    expectStep(c, "success");
    expect(api.calls.filter((x) => x.startsWith("build:")).length).toBe(builds); // same bytes, no rebuild
    expect(wallet.calls.signTransaction).toBe(2);
  });

  it("expired quote: one silent re-quote", async () => {
    const { api, c } = await setup();
    api.buildQueue.push(apiError(410, "QUOTE_EXPIRED", "This quote expired. Get a fresh one."));
    await c.start(REQ);
    expectStep(c, "review");
    expect(api.calls.filter((x) => x.startsWith("quote:"))).toHaveLength(2);
  });

  it("price moved (QUOTE_CHANGED): shows old vs new numbers; confirming builds from the fresh quote", async () => {
    const { api, c } = await setup();
    const fresh = quoteResponse({ quoteId: "q_fresh", chance: 0.31 });
    api.buildQueue.push(apiError(409, "QUOTE_CHANGED", "Chance changed to 31.0%. Confirm the new numbers.", { quote: fresh, previous: { chance: 0.336, getBackIfTarget: 21.79, getBackIfStop: 3.58 } }));
    await c.start(REQ);
    const r = expectStep(c, "requote");
    expect(r.message).toBe("Chance changed to 31.0%. Confirm the new numbers.");
    expect(r.previous?.chance).toBe(0.336);
    await c.acceptRequote();
    expectStep(c, "review");
    expect(api.calls.at(-1)).toBe("build:q_fresh");
  });

  it("insufficient USDC: funding message with a Swap SOL → USDC link", async () => {
    const { api, c } = await setup();
    api.buildQueue.push(apiError(422, "NEEDS_FUNDING", "Not enough USDC for this stake."));
    await c.start(REQ);
    const e = expectStep(c, "error");
    expect(e.error.kind).toBe("needs_funding");
    expect(e.error.links.map((l) => l.label)).toContain("Swap SOL → USDC");
    expect(e.error.links[0]!.href).toMatch(/^https:\/\/jup\.ag\/swap/);
  });

  it("geo blocked: explains simulation mode, links /proof", async () => {
    const { api, c } = await setup();
    api.buildQueue.push(apiError(403, "FORBIDDEN_REGION", "Real bets are not available in your region."));
    await c.start(REQ);
    const e = expectStep(c, "error");
    expect(e.error.kind).toBe("geo_blocked");
    expect(e.error.message).toMatch(/simulated/);
    expect(e.error.recovery).toBe("close");
  });

  it("refuses a tx calling a program outside the allow-list; the wallet is never asked", async () => {
    const { api, wallet, c } = await setup();
    api.txFor = (w, memo) => unsignedTx(w, { memo, program: "Stake11111111111111111111111111111111111111" });
    await c.start(REQ);
    const e = expectStep(c, "error");
    expect(e.error.kind).toBe("unsafe_tx");
    expect(e.error.message).toMatch(/allow-list/);
    expect(wallet.calls.signTransaction).toBe(0);
  });

  it("refuses a tx built for another wallet or without our memo", async () => {
    const { api, wallet, c } = await setup();
    const other = (await newWallet()).address;
    api.txFor = (_w, memo) => unsignedTx(other, { memo });
    await c.start(REQ);
    expect(expectStep(c, "error").error.message).toMatch(/another wallet/);
    api.txFor = (w) => unsignedTx(w, { memo: "before:v1:someone-else" });
    await c.start(REQ);
    expect(expectStep(c, "error").error.message).toMatch(/does not belong to this bet/);
    expect(wallet.calls.signTransaction).toBe(0);
  });

  it("blockhash expired after sending: 'Network busy', retry re-quotes", async () => {
    const { api, c } = await setup();
    api.submitOutcome = "expired";
    await c.start(REQ);
    await c.confirm();
    const e = expectStep(c, "error");
    expect(e.error.kind).toBe("network_busy");
    expect(e.error.title).toBe("Network busy");
    api.submitOutcome = "confirmed";
    await c.retry();
    expectStep(c, "review");
  });

  it("not configured (no builder authority yet): says so plainly", async () => {
    const { api, c } = await setup();
    api.buildQueue.push(apiError(503, "NOT_CONFIGURED", "Real bets are not switched on yet: FLIGHT_BUILDER_AUTHORITY is not set (Phase 0 builder registration)."));
    await c.start(REQ);
    const e = expectStep(c, "error");
    expect(e.error.title).toBe("Real bets aren't switched on yet");
  });
});

suite("bet flow: pending, stale builds and closing", () => {
  it("pending submit: polls My Bets until the bet is live", async () => {
    const { api, c, steps } = await setup();
    api.submitOutcome = "pending";
    await c.start(REQ);
    await c.confirm();
    const s = expectStep(c, "success");
    expect(s.bet?.status).toBe("OPEN");
    expect(steps).toContain("checking_bet");
  });

  it("pending that never resolves ends in 'still checking', not an error", async () => {
    const { api, c } = await setup();
    api.submitOutcome = "pending";
    api.myBetsStatus = "PENDING_UNKNOWN";
    await c.start(REQ);
    await c.confirm();
    expectStep(c, "unknown");
  });

  it("pending that resolves to FAILED_OPEN: 'Not placed'", async () => {
    const { api, c } = await setup();
    api.submitOutcome = "pending";
    api.myBetsStatus = "FAILED_OPEN";
    await c.start(REQ);
    await c.confirm();
    expect(expectStep(c, "error").error.title).toBe("Not placed");
  });

  it("a stale review is rebuilt silently before signing (waits out our own unsigned bet)", async () => {
    const { api, wallet, c, clock } = await setup();
    await c.start(REQ);
    clock.advance(80_000);
    api.buildQueue.push(apiError(409, "BET_EXISTS", "You already have a live SOL bet."));
    await c.confirm();
    expectStep(c, "success");
    expect(api.calls.filter((x) => x.startsWith("build:"))).toHaveLength(3);
    expect(wallet.calls.signTransaction).toBe(1);
  });

  it("BET_EXISTS after abandoning our own build explains the wait", async () => {
    const { api, c } = await setup();
    await c.start(REQ);
    c.close();
    for (let i = 0; i < 10; i++) api.buildQueue.push(apiError(409, "BET_EXISTS", "You already have a live SOL bet."));
    await c.start(REQ);
    const e = expectStep(c, "error");
    expect(e.error.title).toBe("Your last bet is still expiring");
  });

  it("closing mid-flow drops late results", async () => {
    const { c } = await setup();
    const p = c.start(REQ);
    c.close();
    await p;
    expectStep(c, "idle");
  });
});
