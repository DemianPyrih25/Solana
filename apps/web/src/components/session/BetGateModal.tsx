"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { AttestChallengeResponse } from "@/lib/api-types";
import { toFlowError } from "@/lib/bet-flow/errors";
import { attestationNeeded, signAttestation, type FlowDeps } from "@/lib/bet-flow/flow";
import { DEMO_START_BALANCE } from "@/lib/demo/model";
import { useGeo } from "@/lib/geo/GeoProvider";
import { REAL_BETS, REAL_BETS_SOON } from "@/lib/session/real-bets";
import { useGateControl, useSession, type GatePurpose, type GateResult } from "@/lib/session/SessionProvider";
import { walletApi } from "@/lib/wallet/api";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { WalletRows } from "../onboarding/start/WalletRows";
import { ArrowLeft, Close, Info, Wallet } from "../ui/icons";
import { Nums } from "../ui/Nums";
import { Spinner } from "../wallet/wallet-icons";

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const PHOENIX_TERMS = "https://www.phoenix.trade/terms-of-service";

/**
 * Mounted once (AppProviders). Shows <BetGateModal> whenever the session asks for it
 * (useBetAction on "Bet" without a session, or session.connectWallet()).
 */
export function BetGateHost() {
  const { gate, finish } = useGateControl();
  if (!gate) return null;
  return <BetGateModal key={gate.id} purpose={gate.purpose} onDone={finish} />;
}

type Step = "choose" | "wallet" | "attest" | "soon";

/**
 * The gate (user fix #2): opened when "Bet" is pressed without a session, or by "Connect wallet".
 *
 *  - Connect wallet (real bet): the 18+ / allowed-region box must be ticked → wallet list (the same
 *    rows as /start) → the one-time eligibility signature (GET /api/attest → signMessage → POST;
 *    skipped when this wallet already signed this version). Restricted regions (geo) can't take
 *    this path: the card says why and offers the demo.
 *  - Try demo: no wallet, no money; $100 demo balance on live prices.
 *
 * Real bets off (NEXT_PUBLIC_REAL_BETS unset, the default until after the hackathon; user fix #10):
 * "Connect wallet" connects nothing. It shows "Real bets go live after the hackathon. Try the demo
 * meanwhile." with "Try demo", which starts demo mode and (opened by "Bet") continues that bet in the
 * demo. The header's "Connect wallet" opens straight on that message. No eligibility box (nothing to
 * agree to yet), no wallet prompt; the real path below is untouched and returns with the flag.
 */
export function BetGateModal({ purpose, onDone }: { purpose: GatePurpose; onDone: (r: GateResult) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const checkId = useId();
  const session = useSession();
  const wallet = useWallet();
  const geo = useGeo();
  const realBlocked = geo.simulation;
  // Real bets off: a plain "Connect wallet" press goes straight to the message (a restricted region keeps its own note).
  const [step, setStep] = useState<Step>(!REAL_BETS && purpose === "connect" && !realBlocked ? "soon" : "choose");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<AttestChallengeResponse | null>(null);
  const [busy, setBusy] = useState<null | "check" | "sign" | "demo">(null);
  const done = useRef(false);

  const account = wallet.status === "connected" ? wallet.account : null;
  const connector = wallet.status === "connected" ? wallet.connector : null;

  const finish = (r: GateResult) => {
    if (done.current) return;
    done.current = true;
    ref.current?.close();
    onDone(r);
  };

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  // Wallet connected on the wallet step → the eligibility check (once per wallet + version).
  useEffect(() => {
    if (step !== "wallet" || !account || !connector) return;
    let off = false;
    const deps: FlowDeps = { api: walletApi, connector, wallet: account.address, now: Date.now, sleep };
    const id = window.setTimeout(() => {
      setBusy("check");
      setError(null);
      attestationNeeded(deps).then(
        (c) => {
          if (off) return;
          setBusy(null);
          if (!c) finish("wallet");
          else {
            setChallenge(c);
            setStep("attest");
          }
        },
        (err: unknown) => {
          if (off) return;
          setBusy(null);
          setError(toFlowError(err, "attest").message);
        },
      );
    }, 0);
    return () => {
      off = true;
      window.clearTimeout(id);
    };
    // finish is stable for this modal instance (guarded by `done`).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, account, connector]);

  function chooseWallet() {
    setError(null);
    if (realBlocked) return;
    if (!REAL_BETS) {
      setStep("soon");
      return;
    }
    if (!agreed) {
      setError("Tick the box to confirm you’re 18 or older and not in a restricted region.");
      return;
    }
    setStep("wallet");
  }

  async function chooseDemo() {
    setBusy("demo");
    await session.startDemo();
    setBusy(null);
    finish("demo");
  }

  async function sign() {
    if (!account || !connector || !challenge) return;
    setError(null);
    setBusy("sign");
    try {
      await signAttestation({ api: walletApi, connector, wallet: account.address, now: Date.now, sleep }, challenge);
      setBusy(null);
      finish("wallet");
    } catch (err) {
      setBusy(null);
      setError(toFlowError(err, "attest").message);
    }
  }

  const title =
    step === "choose"
      ? purpose === "bet"
        ? "How do you want to bet?"
        : "Connect a wallet"
      : step === "wallet"
        ? "Connect a Solana wallet"
        : step === "soon"
          ? "Real bets are coming"
          : "Confirm you can use Before";
  // The message the header's "Connect wallet" opens on has nothing to go back to.
  const canGoBack = step !== "choose" && !(step === "soon" && purpose === "connect");

  // Pinned near the top (not centred): when the "Tick the box" error appears or clears the dialog
  // only grows or shrinks at the bottom, so the checkbox and Connect button never jump under the
  // cursor. Dark scrim in both themes (ink turns light in dark mode).
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="mx-auto mb-auto mt-[max(16px,min(8dvh,80px))] max-h-[min(calc(100dvh-104px),760px)] w-[min(94vw,480px)] overflow-hidden rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-[#16161566] backdrop:backdrop-blur-sm"
      onCancel={(e) => {
        e.preventDefault();
        if (busy !== "sign") finish(null);
      }}
      onClick={(e) => {
        if (e.target === ref.current && busy !== "sign") finish(null);
      }}
    >
      <div className="flex max-h-[min(calc(100dvh-104px),760px)] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 pb-4 pt-5">
          <div className="min-w-0">
            {canGoBack ? (
              <button
                type="button"
                className="mb-1 inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink disabled:opacity-50"
                onClick={() => {
                  setError(null);
                  setStep("choose");
                }}
                disabled={busy === "sign"}
              >
                <ArrowLeft size={14} /> Back
              </button>
            ) : (
              <p className="t-label">{purpose === "bet" ? "Before you bet" : "Real bets"}</p>
            )}
            <h2 id={titleId} className="mt-1 font-display text-[24px] leading-[1.15] tracking-[-0.02em]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-ink-a1 disabled:opacity-40"
            onClick={() => finish(null)}
            disabled={busy === "sign"}
            aria-label="Close"
          >
            <Close size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 [scrollbar-width:thin]">
          {step === "choose" ? (
            <div className="flex flex-col gap-3">
              {/* Real bet */}
              <section className="flex flex-col gap-3.5 rounded-card border border-line p-4" aria-labelledby={`${titleId}-real`}>
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-ink text-on-ink">
                    <Wallet size={16} />
                  </span>
                  <div className="min-w-0">
                    <h3 id={`${titleId}-real`} className="t-ui text-ink">
                      {REAL_BETS ? "Connect wallet" : "Real bets"}
                    </h3>
                    <p className="mt-1 t-small text-ink-2">Real bet in USDC on Phoenix. Your wallet signs every bet; you see every amount first.</p>
                  </div>
                </div>
                {realBlocked ? (
                  <p className="flex items-start gap-2 rounded-field bg-down-soft px-3 py-2.5 t-small text-ink">
                    <Info size={14} className="mt-[3px] shrink-0 text-down" />
                    <span>
                      Real bets aren&apos;t available {geo.country ? `in your region (${geo.country})` : "in your region"}. You can still try the demo.
                    </span>
                  </p>
                ) : !REAL_BETS ? (
                  <button type="button" className="btn btn-primary btn-lg w-full" onClick={chooseWallet} disabled={geo.loading}>
                    Real bets coming soon
                  </button>
                ) : (
                  <>
                    <label htmlFor={checkId} className="flex cursor-pointer items-start gap-3 t-small text-ink">
                      <input
                        id={checkId}
                        type="checkbox"
                        checked={agreed}
                        onChange={(e) => {
                          setAgreed(e.target.checked);
                          if (e.target.checked) setError(null);
                        }}
                        className="mt-0.5 size-4 shrink-0 accent-[var(--c-ink)]"
                      />
                      <span>
                        I&apos;m 18 or older and not in the US, Canada, the UK or a sanctioned region. I accept the{" "}
                        <Link href="/terms" className="underline underline-offset-2" target="_blank">
                          Terms
                        </Link>{" "}
                        and{" "}
                        <Link href="/risk" className="underline underline-offset-2" target="_blank">
                          risk summary
                        </Link>
                        .
                      </span>
                    </label>
                    <button
                      type="button"
                      className="btn btn-primary btn-lg w-full"
                      onClick={chooseWallet}
                      aria-disabled={!agreed}
                      disabled={geo.loading}
                    >
                      Connect wallet
                    </button>
                  </>
                )}
              </section>

              {/* Demo (not offered when the demo is already on, e.g. the banner's "Connect wallet") */}
              {session.kind === "demo" ? null : (
              <section className="flex flex-col gap-3.5 rounded-card border border-line p-4" aria-labelledby={`${titleId}-demo`}>
                <div className="min-w-0">
                  <h3 id={`${titleId}-demo`} className="t-ui text-ink">
                    Try demo
                  </h3>
                  <p className="mt-1 t-small text-ink-2">
                    <span className="num">${DEMO_START_BALANCE}</span> of demo money on live prices. No wallet, no real money, nothing sent on-chain.
                  </p>
                </div>
                <button type="button" className="btn btn-paper btn-lg w-full" onClick={() => void chooseDemo()} disabled={busy === "demo"}>
                  {busy === "demo" ? <Spinner size={15} /> : null}
                  Try demo
                </button>
              </section>
              )}
            </div>
          ) : step === "soon" ? (
            <div className="flex flex-col gap-4">
              <p className="t-body text-ink">{REAL_BETS_SOON}</p>
              <p className="t-small text-ink-2">
                <Nums>
                  {session.kind === "demo"
                    ? "You're in demo mode: same live prices, demo money, nothing sent on-chain."
                    : purpose === "bet"
                      ? `The demo places this bet with $${DEMO_START_BALANCE} of demo money on live prices. No wallet, no real money, nothing sent on-chain.`
                      : `$${DEMO_START_BALANCE} of demo money on live prices. No wallet, no real money, nothing sent on-chain.`}
                </Nums>
              </p>
              {session.kind === "demo" ? (
                <button type="button" className="btn btn-primary btn-lg w-full" onClick={() => finish(null)}>
                  Back to the demo
                </button>
              ) : (
                <button type="button" className="btn btn-primary btn-lg w-full" onClick={() => void chooseDemo()} disabled={busy === "demo"}>
                  {busy === "demo" ? <Spinner size={15} /> : null}
                  Try demo
                </button>
              )}
            </div>
          ) : step === "wallet" ? (
            <div className="flex flex-col gap-4">
              <p className="t-small text-ink-2">Connecting shares only your public address. Next, one free signature confirms the box you ticked.</p>
              <WalletRows />
              {busy === "check" ? (
                <p role="status" className="flex items-center gap-2 t-small text-ink-2">
                  <Spinner size={14} /> Checking your wallet…
                </p>
              ) : null}
              {wallet.status === "error" && wallet.error && !error ? (
                <p role="alert" className="rounded-field bg-down-soft px-3 py-2.5 t-small text-ink">
                  {wallet.error}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="t-small text-ink-2">Once per wallet. You sign a message with {connector?.name ?? "your wallet"}: it&apos;s free and moves no funds.</p>
              <ul className="flex flex-col gap-2 rounded-card bg-canvas p-4 t-small">
                {(challenge?.statements ?? []).map((s) => (
                  <li key={s} className="flex gap-2.5">
                    <span aria-hidden="true" className="mt-[8px] size-1 shrink-0 rounded-full bg-ink-3" />
                    <span>
                      {s.includes(PHOENIX_TERMS) ? (
                        <>
                          {s.split(`(${PHOENIX_TERMS})`)[0]}
                          <a href={PHOENIX_TERMS} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                            (read Phoenix Terms)
                          </a>
                          {s.split(`(${PHOENIX_TERMS})`)[1]}
                        </>
                      ) : (
                        s
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-primary btn-lg w-full" onClick={() => void sign()} disabled={busy === "sign"}>
                {busy === "sign" ? (
                  <>
                    <Spinner size={15} /> Waiting for {connector?.name ?? "your wallet"}…
                  </>
                ) : (
                  "Sign to confirm"
                )}
              </button>
            </div>
          )}

          {error ? (
            <p role="alert" className="mt-3 rounded-field bg-down-soft px-3 py-2.5 t-small text-ink">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
