"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { MyBetView, QuoteResponse } from "@/lib/api-types";
import { bothOutcomes, shareText, txSteps } from "@/lib/bet-flow/copy";
import { PROGRESS, type FlowState, type RequotePrevious } from "@/lib/bet-flow/controller";
import type { FlowError } from "@/lib/bet-flow/errors";
import type { BuiltBet } from "@/lib/bet-flow/flow";
import { isDemoBuilt, type BetFlowDriver } from "@/lib/demo/flow";
import { isDemoSignature } from "@/lib/demo/model";
import { duration, level, pct, usd } from "@/lib/format";
import { sendEvent } from "@/lib/support";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { SupportLink } from "../support/SupportLink";
import { Check, Close } from "../ui/icons";
import { Nums } from "../ui/Nums";
import { ExternalLink, Share, Shield, Spinner } from "../wallet/wallet-icons";

/**
 * The "Place bet" sheet (PLAN §5.2 F1, F2, F6): eligibility → one-time setup → review → sign →
 * sending → live. The review shows what the transaction does in plain words, the stake, BOTH
 * get-back amounts, the worst case, fees and network costs as separate lines, and the programs the
 * transaction calls (checked against the §7.8 allow-list before the wallet is asked).
 */
export function BetFlowSheet({ controller, state, question }: { controller: BetFlowDriver; state: FlowState; question: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const open = state.step !== "idle";

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Signing / sending can't be dismissed: the wallet popup or the network owns that moment.
  const locked = state.step === "signing" || state.step === "sending";

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="m-auto max-h-[min(92dvh,760px)] w-[min(94vw,480px)] overflow-hidden rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-[#16161566] backdrop:backdrop-blur-sm"
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) controller.close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !locked) controller.close();
      }}
    >
      {open ? (
        <div className="flex max-h-[min(92dvh,760px)] flex-col">
          <header className="border-b border-line px-6 pb-4 pt-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="label-mono">{state.step === "success" ? "Bet placed" : "Place bet"}</p>
                <h2 id={titleId} className="mt-1 font-display text-[22px] leading-[1.15] tracking-[-0.02em]">
                  {question}
                </h2>
              </div>
              <button
                type="button"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-ink-a1 disabled:opacity-40"
                onClick={() => controller.close()}
                disabled={locked}
                aria-label="Close"
              >
                <Close size={16} />
              </button>
            </div>
            <Progress state={state} />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 [scrollbar-width:thin]">
            <Body controller={controller} state={state} />
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function Progress({ state }: { state: FlowState }) {
  const failed = state.step === "error";
  const current = PROGRESS.findIndex((p) => p.step.includes(state.step));
  return (
    <ol className="mt-4 grid grid-cols-5 gap-1.5" aria-label="Progress">
      {PROGRESS.map((p, i) => {
        const done = current > i;
        const here = current === i;
        return (
          <li key={p.label} aria-current={here ? "step" : undefined} className="flex flex-col gap-1.5">
            <span className={`h-[3px] rounded-full transition-colors duration-300 ${done || (here && state.step === "success") ? "bg-up" : here ? "bg-ink" : failed ? "bg-ink-a2" : "bg-ink-a1"}`} />
            <span className={`text-[10.5px] ${here ? "text-ink" : "text-ink-3"}`}>{p.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Body({ controller, state }: { controller: BetFlowDriver; state: FlowState }) {
  const wallet = useWallet();
  const walletName = wallet.connector?.name ?? "your wallet";
  switch (state.step) {
    case "idle":
      return null;
    case "checking":
    case "building":
      return <Waiting title={state.note} />;
    case "attest":
      return <Attest controller={controller} statements={state.challenge.statements} busy={state.busy} walletName={walletName} />;
    case "onboard":
      return <Onboard controller={controller} message={state.message} busy={state.busy} walletName={walletName} />;
    case "requote":
      return <Requote controller={controller} quote={state.quote} message={state.message} previous={state.previous} />;
    case "review":
      return <Review controller={controller} built={state.built} walletName={walletName} />;
    case "signing":
      return isDemoBuilt(state.built) ? (
        <Waiting title="Simulating your signature…" sub="Demo: no wallet popup, nothing is signed." />
      ) : (
        <Waiting title={`Waiting for your signature in ${walletName}…`} sub="Approve the transaction in your wallet. Nothing happens until you do." />
      );
    case "sending":
      return isDemoBuilt(state.built) ? (
        <Waiting title="Placing your demo bet…" sub="Saved on this device. Nothing is sent on-chain." />
      ) : (
        <Waiting title="Sending your bet to Solana…" sub="This usually takes a few seconds." />
      );
    case "checking_bet":
      return <Waiting title="Checking your bet…" sub="The network hasn't answered yet. We're looking for your transaction; this can take up to a minute." />;
    case "success":
      return <Success controller={controller} built={state.built} bet={state.bet} solscanUrl={state.result.solscanUrl} message={state.result.message} />;
    case "unknown":
      return <Unknown controller={controller} solscanUrl={state.solscanUrl} />;
    case "error":
      return <ErrorCard controller={controller} error={state.error} />;
  }
}

// ------------------------------------------------------------------ steps

function Waiting({ title, sub }: { title: string; sub?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 py-8 text-center">
      <Spinner size={22} className="text-ink-2" />
      <p className="text-[15px]">{title}</p>
      {sub ? <p className="max-w-[34ch] text-[13px] leading-normal text-ink-2">{sub}</p> : null}
    </div>
  );
}

function Attest({ controller, statements, busy, walletName }: { controller: BetFlowDriver; statements: readonly string[]; busy: boolean; walletName: string }) {
  const [agreed, setAgreed] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-[15px] font-medium">Confirm you can use Before</h3>
        <p className="mt-1 text-[13px] leading-normal text-ink-2">Once per wallet. You sign a message with {walletName}: it&apos;s free and moves no funds.</p>
      </div>
      <ul className="flex flex-col gap-2 rounded-xl bg-canvas p-4 text-[13px] leading-normal">
        {statements.map((s) => (
          <li key={s} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-[7px] size-1 shrink-0 rounded-full bg-ink-3" />
            <span>
              {s.includes("https://www.phoenix.trade/terms-of-service") ? (
                <>
                  {s.split("(https://www.phoenix.trade/terms-of-service)")[0]}
                  <a href="https://www.phoenix.trade/terms-of-service" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    (read Phoenix Terms)
                  </a>
                  {s.split("(https://www.phoenix.trade/terms-of-service)")[1]}
                </>
              ) : (
                s
              )}
            </span>
          </li>
        ))}
      </ul>
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-[13.5px]">
        <input id={id} type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--c-ink)]" />
        <span>All of the above is true for me.</span>
      </label>
      <button type="button" className="btn btn-primary h-12 w-full text-[15px]" disabled={!agreed || busy} onClick={() => void controller.confirmAttestation()}>
        {busy ? (
          <>
            <Spinner size={15} /> Waiting for {walletName}…
          </>
        ) : (
          "Sign to confirm"
        )}
      </button>
    </div>
  );
}

function Onboard({ controller, message, busy, walletName }: { controller: BetFlowDriver; message: string; busy: "idle" | "signing" | "waiting"; walletName: string }) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-[15px] font-medium">Set up your Before balance (one time)</h3>
        <p className="mt-1 text-[13px] leading-normal text-ink-2">
          {message} This creates your Phoenix account, where your bets settle. Your wallet pays a small network fee in SOL; it doesn&apos;t touch your stake.
        </p>
      </div>
      <button type="button" className="btn btn-primary h-12 w-full text-[15px]" disabled={busy !== "idle"} onClick={() => void controller.confirmOnboarding()}>
        {busy === "signing" ? (
          <>
            <Spinner size={15} /> Waiting for {walletName}…
          </>
        ) : busy === "waiting" ? (
          <>
            <Spinner size={15} /> Setting up…
          </>
        ) : (
          "Sign to set up"
        )}
      </button>
    </div>
  );
}

function Requote({ controller, quote, message, previous }: { controller: BetFlowDriver; quote: QuoteResponse; message: string; previous: RequotePrevious | null }) {
  const target = quote.direction === "up_first" ? quote.levels.upper.price : quote.levels.lower.price;
  const stop = quote.direction === "up_first" ? quote.levels.lower.price : quote.levels.upper.price;
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="text-[15px]">
        {message}
      </p>
      <dl className="divider-y rounded-xl border border-line px-4 text-[13px]">
        <Compare k="Chance" before={previous ? pct(previous.chance) : null} now={pct(quote.chance)} />
        <Compare k={`If ${level(target)} first: get back`} before={previous ? `~${usd(previous.getBackIfTarget)}` : null} now={`~${usd(quote.outcomes.getBackIfTarget)}`} />
        <Compare k={`If ${level(stop)} first: get back`} before={previous ? usd(previous.getBackIfStop) : null} now={usd(quote.outcomes.getBackIfStop)} />
      </dl>
      <p className="text-[12px] text-ink-3">
        The price moved while you were deciding. Stake stays <span className="num">{usd(quote.stake.usd)}</span>.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn btn-secondary h-12 text-[15px]" onClick={() => controller.close()}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary h-12 text-[15px]" onClick={() => void controller.acceptRequote()}>
          Use new numbers
        </button>
      </div>
    </div>
  );
}

function Compare({ k, before, now }: { k: string; before: string | null; now: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-ink-2">
        <Nums>{k}</Nums>
      </dt>
      <dd className="font-mono">
        {before && before !== now ? <span className="mr-2 text-ink-3 line-through">{before}</span> : null}
        {now}
      </dd>
    </div>
  );
}

function Review({ controller, built, walletName }: { controller: BetFlowDriver; built: BuiltBet; walletName: string }) {
  const d = built.build.describe;
  const [showTx, setShowTx] = useState(false);
  const demo = isDemoBuilt(built);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-3 rounded-xl bg-canvas p-4">
        <div>
          <p className="text-[12px] text-ink-2">
            Chance <span className="num">{level(d.target)}</span> comes first
          </p>
          <p className="num mt-1 text-[36px] leading-none tracking-[-0.03em]">{pct(d.chance)}</p>
        </div>
        <p className="pb-0.5 text-right font-mono text-[11px] leading-[1.5] text-ink-3">
          from price distance
          <br />
          half settle within {duration(d.medianDays)}
        </p>
      </div>

      <p className="sr-only">{bothOutcomes(d)}</p>
      <dl className="divider-y text-[13.5px]">
        <Row k="Stake (the most you can lose)" v={usd(d.stakeUsd)} strong />
        <Row k={`If ${level(d.target)} first: get back`} v={`~${usd(d.getBackIfTarget)}`} sub={`at least ${usd(d.getBackIfTargetAtLeast)}`} tone="up" strong />
        <Row k={`If ${level(d.stop)} first: get back`} v={usd(d.getBackIfStop)} tone="down" strong />
        <Row k={`Worst case (price gaps past ${level(d.stop)})`} v={`−${usd(d.stakeUsd - d.worstCase)}`} />
        <Row k="Fees + est. funding (already in the amounts above)" v={`≈ ${usd(d.feesAndFunding)}`} />
        {demo ? null : <Row k="Network fee (SOL, outside your stake)" v={`≈ ${solText(d.network.feeSol)}`} />}
        {!demo && d.network.firstBetSetupSol != null ? (
          <Row
            k={`First ${d.symbol} bet: one-time setup${d.network.setupRefundable === true ? " (refundable)" : d.network.setupRefundable === false ? " (not refundable)" : ""}`}
            v={`≈ ${solText(d.network.firstBetSetupSol)}`}
          />
        ) : null}
        {!demo && d.deposit.needed ? <Row k="Moved from your wallet into your Before balance" v={`${usd(d.deposit.usd)} USDC`} /> : null}
        {demo ? null : <Row k="Withdrawing winnings to your wallet later" v={usd(d.withdrawFeeUsd)} />}
      </dl>

      {demo ? (
        <p className="rounded-xl bg-ink-a1 px-4 py-3 text-[13px] leading-normal text-ink-2">
          <strong className="font-medium text-ink">Demo · simulated signature.</strong> Live Phoenix prices and the engine&apos;s real numbers; no wallet, no real money, nothing sent on-chain.
        </p>
      ) : (
      <div className="rounded-xl border border-line">
        <button type="button" className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-[13px]" aria-expanded={showTx} onClick={() => setShowTx((s) => !s)}>
          <span className="flex items-center gap-2 font-medium">
            <Shield size={15} className="text-up" /> What this transaction does
          </span>
          <span className="text-[12px] text-ink-3">{showTx ? "hide" : `${built.inspection.programLabels.length} programs, checked`}</span>
        </button>
        {showTx ? (
          <div className="border-t border-line px-4 py-3 text-[12.5px] leading-normal text-ink-2">
            <ol className="list-decimal space-y-1.5 pl-4">
              {txSteps(d).map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="mt-3 label-mono">Programs it calls (all on Before&apos;s allow-list)</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {built.inspection.programLabels.map((p) => (
                <li key={p} className="rounded-full border border-line px-2 py-0.5 font-mono text-[11px]">
                  {p}
                </li>
              ))}
            </ul>
            <p className="mt-3 font-mono text-[11px] text-ink-3">
              {built.inspection.bytes} bytes · you are the only signer and fee payer
              {d.tx.simulatedUnits ? ` · simulated OK (${d.tx.simulatedUnits.toLocaleString("en-US")} CU)` : " · simulated OK"}
            </p>
          </div>
        ) : null}
      </div>
      )}

      {d.canary ? <p className="rounded-lg bg-ink-a1 px-3 py-2 text-[12px] text-ink-2">Canary bet (operator wallet): labelled on /proof.</p> : null}

      <div className="flex flex-col gap-2">
        <button type="button" className="btn btn-primary h-12 w-full text-[15px]" onClick={() => void controller.confirm()}>
          {demo ? "Place demo bet" : "Sign and place bet"}
        </button>
        <p className="text-center text-[12px] text-ink-3">{demo ? "Simulated signature · no wallet popup." : `${walletName} will ask you to approve. One signature.`}</p>
      </div>
    </div>
  );
}

function solText(sol: number): string {
  if (sol === 0) return "0 SOL";
  if (sol < 0.0001) return `${sol.toFixed(6)} SOL`;
  return `${sol.toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL`;
}

function Row({ k, v, sub, tone, strong = false }: { k: string; v: string; sub?: string; tone?: "up" | "down"; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-ink-2">
        <Nums>{k}</Nums>
      </dt>
      <dd className="text-right">
        <span className={`font-mono tabular-nums ${strong ? "text-[15px] text-ink" : "text-ink"} ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""}`}>{v}</span>
        {sub ? (
          <span className="block text-[11px] text-ink-3">
            <Nums>{sub}</Nums>
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function shareUrl(code: string): string {
  return `${window.location.origin}/b/${encodeURIComponent(code)}`;
}

function Success({
  controller,
  built,
  bet,
  solscanUrl,
  message,
}: {
  controller: BetFlowDriver;
  built: BuiltBet;
  bet: MyBetView | null;
  solscanUrl: string | null;
  message: string;
}) {
  const d = built.build.describe;
  const demo = isDemoBuilt(built);
  const [shared, setShared] = useState<string | null>(null);
  const target = bet?.target ?? d.target;
  const stop = bet?.stop ?? d.stop;
  const getBackTarget = bet?.getBackIfTarget ?? d.getBackIfTarget;
  const getBackStop = bet?.getBackIfStop ?? d.getBackIfStop;
  const share = async () => {
    const url = shareUrl(built.build.code);
    const text = shareText({ symbol: d.symbol, target, stop, chance: d.chance });
    sendEvent("share_created", { where: "bet_success", symbol: d.symbol });
    try {
      if (navigator.share) {
        await navigator.share({ title: d.question, text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      setShared("Link copied");
    } catch {
      /* the share sheet was dismissed */
    }
  };
  return (
    <div className="flex flex-col gap-5">
      <div role="status" className="flex items-start gap-3 rounded-xl bg-up-soft p-4">
        <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-up text-white">
          <Check size={14} />
        </span>
        <div>
          <p className="text-[15px] font-medium">
            Your {demo ? "demo " : ""}bet is live: {d.symbol} {level(target)} before {level(stop)}
          </p>
          <p className="mt-0.5 text-[12.5px] text-ink-2">{message}</p>
        </div>
      </div>
      <dl className="divider-y text-[13.5px]">
        {bet?.entryPrice != null ? <Row k="Filled at" v={level(bet.entryPrice)} /> : null}
        <Row k="Stake" v={usd(bet?.stake ?? d.stakeUsd)} />
        <Row k={`If ${level(target)} first: get back`} v={`~${usd(getBackTarget)}`} tone="up" strong />
        <Row k={`If ${level(stop)} first: get back`} v={usd(getBackStop)} tone="down" strong />
      </dl>
      <p className="text-[12px] leading-normal text-ink-3">
        {demo
          ? "Demo bet: it settles on live Phoenix prices the moment either level is touched, and the result goes to your demo balance. Cash out any time from My bets."
          : "Phoenix settles it automatically when the price touches either level. Your money comes back to your Before balance; you can cash out any time from My bets."}
      </p>
      <div className={`grid gap-2 ${demo ? "hidden" : "grid-cols-2"}`}>
        <button type="button" className="btn btn-secondary h-11 text-[14px]" onClick={() => void share()}>
          <Share size={15} /> {shared ?? "Share"}
        </button>
        {solscanUrl && !isDemoSignature(bet?.openSig ?? null) ? (
          <a href={solscanUrl} target="_blank" rel="noreferrer" className="btn btn-secondary h-11 text-[14px]">
            Solscan <ExternalLink size={14} />
          </a>
        ) : (
          <span />
        )}
      </div>
      <Link href="/bets" onClick={() => controller.close()} className="btn btn-primary h-12 w-full text-[15px]">
        Track it in My bets
      </Link>
    </div>
  );
}

function Unknown({ controller, solscanUrl }: { controller: BetFlowDriver; solscanUrl: string | null }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[15px]">Still checking your bet</p>
      <p className="text-[13px] leading-normal text-ink-2">
        The network is slow to answer. If the transaction landed, your bet appears in My bets within a minute or two; if it didn&apos;t, nothing was charged. There&apos;s nothing more to sign.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {solscanUrl ? (
          <a href={solscanUrl} target="_blank" rel="noreferrer" className="btn btn-secondary h-11 text-[14px]">
            Solscan <ExternalLink size={14} />
          </a>
        ) : (
          <span />
        )}
        <Link href="/bets" onClick={() => controller.close()} className="btn btn-primary h-11 text-[14px]">
          My bets
        </Link>
      </div>
    </div>
  );
}

const RECOVERY_LABEL: Record<FlowError["recovery"], string> = {
  requote: "Get a fresh quote",
  retry: "Try again",
  attest: "Confirm eligibility",
  onboard: "Set up balance",
  close: "Close",
};

function ErrorCard({ controller, error }: { controller: BetFlowDriver; error: FlowError }) {
  useEffect(() => {
    if (error.kind === "needs_funding") sendEvent("funding_needed", { where: "bet_flow" });
  }, [error.kind]);
  return (
    <div className="flex flex-col gap-4">
      <div role="alert" className="rounded-xl bg-down-soft p-4">
        <p className="text-[15px] font-medium">{error.title}</p>
        <p className="mt-1 text-[13px] leading-normal text-ink">{error.message}</p>
      </div>
      {error.nothingCharged && !/charged/i.test(error.message) && error.kind !== "needs_funding" ? <p className="text-[12px] text-ink-3">Nothing was charged.</p> : null}
      {error.links.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {error.links.map((l) => (
            <li key={l.href}>
              {l.href.startsWith("/") ? (
                <Link href={l.href} onClick={() => controller.close()} className="chip">
                  {l.label}
                </Link>
              ) : (
                <a
                  href={l.href}
                  target="_blank"
                  rel="noreferrer"
                  className="chip inline-flex items-center gap-1"
                  onClick={() => {
                    if (/swap/i.test(l.label)) sendEvent("swap_link_clicked", { where: "bet_flow" });
                  }}
                >
                  {l.label} <ExternalLink size={12} />
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-[12px] text-ink-3">
        Stuck? <SupportLink where={`bet_flow:${error.kind}`} className="text-ink-2 underline" />
      </p>
      <div className={`grid gap-2 ${error.recovery === "close" ? "grid-cols-1" : "grid-cols-2"}`}>
        {error.recovery !== "close" ? (
          <button type="button" className="btn btn-secondary h-12 text-[15px]" onClick={() => controller.close()}>
            Close
          </button>
        ) : null}
        <button type="button" className="btn btn-primary h-12 text-[15px]" onClick={() => void controller.retry()}>
          {error.kind === "needs_funding" && error.recovery !== "close" ? "I've added USDC, try again" : RECOVERY_LABEL[error.recovery]}
        </button>
      </div>
    </div>
  );
}
