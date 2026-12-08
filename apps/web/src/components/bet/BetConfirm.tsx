"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { QuoteResponse } from "@/lib/api-types";
import { adaptQuote } from "@/lib/api/adapt";
import type { Quote } from "@/lib/api/types";
import type { FlowState, RequotePrevious } from "@/lib/bet-flow/controller";
import { isDemoBuilt, type BetFlowDriver } from "@/lib/demo/flow";
import { useSession } from "@/lib/session/SessionProvider";
import { REAL_BETS } from "@/lib/session/real-bets";
import { useRealBetsExist } from "@/lib/hooks/use-real-bets-exist";
import type { FlowError } from "@/lib/bet-flow/errors";
import type { BuiltBet } from "@/lib/bet-flow/flow";
import { level, pct, pctSigned, price, shortAddress, usd } from "@/lib/format";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { chance as chanceOf, type Direction, type Levels } from "@/lib/levels";
import { sendEvent } from "@/lib/support";
import { SupportLink } from "../support/SupportLink";
import { Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { RangeTrack } from "../ui/BetCard";
import { WhyChanceButton } from "../ui/WhyChanceButton";
import { WhyChanceTrigger } from "../why/WhyChanceTrigger";
import { Check, ChevronDown, Close, Sun } from "../ui/icons";
import { ExternalArrow, Lock, RingSpinner, ShieldCheck } from "./icons";
import { networkFeeText, TYPICAL_TX_FEE_SOL } from "./network-fee";

type Phase = "build" | "approve" | "confirm";

export interface BetConfirmProps {
  readonly controller: BetFlowDriver;
  readonly state: FlowState;
  readonly symbol: string;
  readonly mark: number;
  readonly tick: number;
  readonly levels: Levels;
  readonly direction: Direction;
  readonly stake: number;
  /** The ticket's live quote, used until the transaction is built. */
  readonly quote: Quote | undefined;
  readonly walletName: string;
  readonly walletAddress: string | null;
  /** Opens the "Why X%?" explainer (M5 "Confirm Why Button"); without it the sheet mounts its own. */
  readonly onWhy?: () => void;
  /** SOL in USD, to show the network fee in dollars ("≈ $0.002"); the SOL amount otherwise. */
  readonly solUsd?: number | undefined;
}

/** What the confirm sheet shows: the built transaction once there is one, the ticket's quote before. */
interface Shown {
  readonly symbol: string;
  readonly direction: Direction;
  readonly target: number;
  readonly stop: number;
  readonly chance: number;
  readonly stake: number;
  readonly back: number;
  readonly backWrong: number;
  readonly quote: Quote | undefined;
  readonly server: QuoteResponse | null;
  readonly built: BuiltBet | null;
  /** Demo mode: same review, simulated signature, nothing on-chain (no programs, network or deposit lines). */
  readonly demo: boolean;
}

function builtOf(state: FlowState): BuiltBet | null {
  switch (state.step) {
    case "review":
    case "signing":
    case "sending":
    case "checking_bet":
    case "success":
    case "unknown":
      return state.built;
    case "error":
      return state.built;
    default:
      return null;
  }
}

function phaseOf(state: FlowState): Phase {
  switch (state.step) {
    case "review":
    case "signing":
      return "approve";
    case "sending":
    case "checking_bet":
    case "success":
    case "unknown":
      return "confirm";
    case "error":
      return state.built ? "approve" : "build";
    default:
      return "build";
  }
}

/**
 * 06 "Confirm & Sign" (desktop modal, FotPn) and M5 "Confirm sheet" (phone, M12RPs) for the real bet
 * flow: eligibility → one-time setup → build → review → one signature → confirm. Shows the bet,
 * the Phoenix order behind it, the three steps with the current one live, the programs the
 * transaction touches (checked against the allow-list before the wallet is asked) and both outcomes.
 */
export function BetConfirm(props: BetConfirmProps) {
  const { controller, state } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const desktop = useMediaQuery("(min-width: 768px)", true);
  const open = state.step !== "idle" && state.step !== "success";
  const locked = state.step === "signing" || state.step === "sending";

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const built = builtOf(state);
  const sessionDemo = useSession().kind === "demo";
  const demo = sessionDemo || isDemoBuilt(built);
  const shown = useMemo<Shown>(() => {
    if (built) {
      const d = built.build.describe;
      return {
        symbol: d.symbol,
        direction: d.direction === "up_first" ? "up" : "down",
        target: d.target,
        stop: d.stop,
        chance: d.chance,
        stake: d.stakeUsd,
        back: d.getBackIfTarget,
        backWrong: d.getBackIfStop,
        quote: adaptQuote(built.build.quote),
        server: built.build.quote,
        built,
        demo,
      };
    }
    const req = state.step === "requote" ? adaptQuote(state.quote) : props.quote;
    const dir = props.direction;
    const target = dir === "up" ? props.levels.upper : props.levels.lower;
    const stop = dir === "up" ? props.levels.lower : props.levels.upper;
    return {
      symbol: props.symbol,
      direction: dir,
      target,
      stop,
      chance: req?.chance ?? Number.NaN,
      stake: props.stake,
      back: req?.outcomes.getBackIfTarget ?? Number.NaN,
      backWrong: req?.outcomes.getBackIfStop ?? Number.NaN,
      quote: req,
      server: state.step === "requote" ? state.quote : null,
      built: null,
      demo,
    };
  }, [built, state, props.quote, props.direction, props.levels, props.symbol, props.stake, demo]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={
        desktop
          ? "mx-auto mb-auto mt-8 max-h-[calc(100dvh-40px)] w-[480px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[18px] border-0 bg-card outline-none p-0 text-ink shadow-modal backdrop:bg-[#16161566]"
          : "mb-0 mt-auto max-h-[calc(100dvh-48px)] w-full max-w-none overflow-hidden rounded-t-[26px] border-0 bg-card outline-none p-0 text-ink shadow-sheet backdrop:bg-[#15151494]"
      }
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) controller.close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !locked) controller.close();
      }}
    >
      {open ? desktop ? <DesktopModal {...props} shown={shown} titleId={titleId} locked={locked} /> : <PhoneSheet {...props} shown={shown} titleId={titleId} locked={locked} /> : null}
    </dialog>
  );
}

type Inner = BetConfirmProps & {
  shown: Shown;
  titleId: string;
  locked: boolean;
};

// ------------------------------------------------------------------------------- desktop (06)

function DesktopModal({ controller, state, shown, titleId, locked, mark, tick, walletName, walletAddress, onWhy, solUsd, levels, stake }: Inner) {
  const phase = phaseOf(state);
  return (
    <div className="flex max-h-[calc(100dvh-40px)] flex-col">
      <header className="flex h-[70px] shrink-0 items-center justify-between gap-3 border-b border-line px-6">
        <h2 id={titleId} className="shrink-0 whitespace-nowrap font-display text-[22px] leading-[22px] tracking-[-0.5px] text-ink">
          {shown.demo ? "Confirm demo bet" : "Confirm your bet"}
        </h2>
        <HeadProgress phase={phase} />
        <button
          type="button"
          aria-label="Close"
          disabled={locked}
          onClick={() => controller.close()}
          className="flex size-[30px] shrink-0 items-center justify-center rounded-full border border-line bg-card text-ink hover:bg-ink-a1 disabled:cursor-not-allowed disabled:hover:bg-card"
        >
          <Close size={14} />
        </button>
      </header>

      <div tabIndex={-1} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-6 pb-5 pt-6 outline-none [scrollbar-width:thin] [&>*]:shrink-0">
        <Summary shown={shown} mark={mark} tick={tick} why={<WhyEntry shown={shown} mark={mark} levels={levels} stake={stake} onWhy={onWhy} compact />} />
        <Legs shown={shown} tick={tick} />
        <Body controller={controller} state={state} shown={shown} walletName={walletName} walletAddress={walletAddress} solUsd={solUsd} />
      </div>

      <footer className="flex gap-2.5 px-6 pb-6 pt-4">
        <button
          type="button"
          disabled={locked}
          onClick={() => controller.close()}
          className="flex h-[46px] min-w-0 flex-1 basis-0 items-center justify-center rounded-full border px-4 border-line-2 bg-card text-[15px] font-medium leading-[18px] text-ink transition-colors hover:bg-ink-a1 disabled:cursor-not-allowed disabled:hover:bg-card"
        >
          Cancel
        </button>
        <Primary controller={controller} state={state} walletName={walletName} demo={shown.demo} className="h-[46px] min-w-0 flex-1 basis-0 gap-[9px] px-4 py-0 text-[15px]" />
      </footer>
    </div>
  );
}

/** 06 "Head Progress": Build ✓ — ● Approve — Confirm. */
function HeadProgress({ phase }: { phase: Phase }) {
  const order: Phase[] = ["build", "approve", "confirm"];
  const at = order.indexOf(phase);
  const label: Record<Phase, string> = {
    build: "Build",
    approve: "Approve",
    confirm: "Confirm",
  };
  return (
    <ol aria-label="Progress" className="hidden items-center gap-2 text-[12px] leading-[15px] sm:flex">
      {order.map((p, i) => (
        <li key={p} className="flex items-center gap-2" aria-current={i === at ? "step" : undefined}>
          {i > 0 ? <span aria-hidden="true" className={`h-px w-3.5 ${i <= at ? "bg-ink-3" : "bg-line-2"}`} /> : null}
          {i < at ? (
            <span className="flex items-center gap-[5px] py-[3px] text-ink-2">
              <Check size={12} className="text-up" />
              {label[p]}
            </span>
          ) : i === at ? (
            <span className="flex items-center gap-[5px] rounded-full bg-ink px-2 py-[3px] text-on-ink">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-on-ink" />
              {label[p]}
            </span>
          ) : (
            <span className="py-[3px] text-ink-3">{label[p]}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** 06 "Bet Summary": asset, question, range track and the four numbers. */
function Summary({ shown, mark, tick, why }: { shown: Shown; mark: number; tick: number; why?: ReactNode }) {
  const floor = Math.min(shown.target, shown.stop);
  const top = Math.max(shown.target, shown.stop);
  const up = shown.direction === "up";
  return (
    <section aria-label="Your bet" className="flex flex-col gap-4 rounded-btn bg-canvas p-[18px]">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2">
          <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-ink font-display text-[11px] leading-none text-on-ink">
            {shown.symbol.charAt(0)}
          </span>
          <span className="text-[13px] font-semibold leading-4 text-ink">{shown.symbol}</span>
          <span className="num text-[12px] leading-[15px] text-ink-2">{price(mark, tick)}</span>
        </p>
        {shown.demo ? (
          <p className="flex items-center gap-1.5 rounded-full bg-ink-a1 px-2 py-[3px] text-[12px] font-medium leading-[15px] text-ink-2">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-down" />
            Demo · simulated signature
          </p>
        ) : (
          <p className="text-[12px] leading-[15px] text-up-text">Target first</p>
        )}
      </div>
      <p className="font-display text-[28px] leading-none tracking-[-0.8px] text-ink">
        Will {shown.symbol} hit <span className="num text-up">{level(shown.target)}</span> <span className="before-word">before</span>{" "}
        <span className="text-down">
          <span className="num">{level(shown.stop)}</span>?
        </span>
      </p>
      {up ? <RangeTrack floor={floor} target={top} now={mark} /> : <RangeTrack floor={top} target={floor} now={mark} />}
      <dl className="grid grid-cols-4 border-t border-line pt-3.5">
        <SumStat k="Chance" v={Number.isFinite(shown.chance) ? pct(shown.chance) : "—"} extra={why} />
        <SumStat k="Stake" v={usd(shown.stake)} />
        <SumStat k="If right" v={Number.isFinite(shown.back) ? `+${usd(Math.max(0, shown.back - shown.stake))}` : "—"} tone="up" />
        <SumStat k="If wrong" v={Number.isFinite(shown.backWrong) ? `−${usd(shown.stake - shown.backWrong)}` : "—"} tone="down" />
      </dl>
    </section>
  );
}

function SumStat({ k, v, tone, extra }: { k: string; v: string; tone?: "up" | "down"; extra?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="flex items-center gap-1.5 text-[12px] leading-[15px] text-ink-3">
        {k}
        {extra}
      </dt>
      <dd className={`num text-[16px] font-semibold leading-4 ${tone === "up" ? "text-up" : tone === "down" ? "text-down-text" : "text-ink"}`}>{v}</dd>
    </div>
  );
}

/**
 * The "Why X%?" entry on the confirm step (M5 "Confirm Why Button"; on 06 a compact "Why?" beside
 * Chance, so the modal keeps the mockup's height). Uses the screen's explainer when given `onWhy`,
 * otherwise mounts its own.
 */
function WhyEntry({ shown, mark, levels, stake, onWhy, compact = false }: { shown: Shown; mark: number; levels: Levels; stake: number; onWhy: (() => void) | undefined; compact?: boolean }) {
  const c = Number.isFinite(shown.chance) ? shown.chance : chanceOf(mark, levels, shown.direction);
  if (!Number.isFinite(c)) return null;
  const small = (open: () => void) => (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`Why ${pct(c)}?`}
      onClick={open}
      className="rounded-xs text-[12px] font-medium leading-[15px] text-ink-2 underline decoration-line-2 underline-offset-2 hover:text-ink hover:decoration-ink"
    >
      Why?
    </button>
  );
  if (onWhy) return compact ? small(onWhy) : <WhyChanceButton chance={c} onClick={onWhy} />;
  return (
    <WhyChanceTrigger symbol={shown.symbol} direction={shown.direction} upper={levels.upper} lower={levels.lower} stake={stake} chance={c} quote={shown.quote}>
      {compact ? (open) => small(() => open()) : undefined}
    </WhyChanceTrigger>
  );
}

/** 06 "Under the Hood Legs": the one Phoenix order, over a faint depth field. */
function Legs({ shown, tick }: { shown: Shown; tick: number }) {
  const q = shown.quote;
  if (!q) return null;
  const o = q.outcomes;
  const worst = shown.server?.underTheHood.worstEntry ?? null;
  const side = shown.direction === "up" ? "long" : "short";
  const rows: [string, string, "up" | "down" | null][] = [
    ["Position", `Isolated ${side} · margin ${usd(shown.stake)}`, null],
    ["Notional", `${usd(o.notional)} · ≈${o.leverage.toFixed(1)}×`, null],
    ["Take-profit", `${price(shown.target, tick)} · +${usd(o.win)}`, "up"],
    ["Stop-loss", `${price(shown.stop, tick)} · −${usd(o.loss)}`, "down"],
  ];
  if (worst !== null) rows.push([`Max slippage · ${pctSigned(Math.abs(worst / q.mark - 1)).replace("+", "")}`, `fills at ${shown.direction === "up" ? "≤" : "≥"} ${price(worst, tick)}`, null]);
  // The stake is the margin: Phoenix takes these fees out of it (the get-back amounts are net), so they are not added on top.
  rows.push(["Fees + funding · Phoenix taker + builder", `${usd(o.cost)} of stake`, null]);
  return (
    <Grain fill="confirm.underTheHoodLegs" className="flex flex-col border border-line px-[18px] pb-0.5 pt-3">
      <div className="flex items-center justify-between pb-2.5">
        <h3 className="text-[13px] font-semibold leading-4 text-ink">Under the hood</h3>
        <p className="text-[12px] leading-[15px] text-ink-2">Phoenix {shown.symbol}-PERP · live book</p>
      </div>
      <dl>
        {rows.map(([k, v, tone]) => (
          <div key={k} className="flex items-center justify-between gap-3 border-t border-line py-[7px]">
            <dt className="text-[13px] leading-4 text-ink-2">
              <Nums>{k}</Nums>
            </dt>
            <dd className={`text-[12px] leading-[15px] ${tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}`}>
              <Nums>{v}</Nums>
            </dd>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 border-t border-line py-[7px]">
          <dt className="text-[13px] font-medium leading-4 text-ink">
            {shown.demo ? "Demo stake" : "Total to sign"} <span className="font-normal text-ink-3">· fees included</span>
          </dt>
          <dd className="num text-[12px] font-medium leading-[15px] text-ink">{usd(shown.stake)}</dd>
        </div>
      </dl>
    </Grain>
  );
}

/** The middle of the sheet: the three steps, or eligibility / setup / re-quote / error. */
function Body({
  controller,
  state,
  shown,
  walletName,
  walletAddress,
  solUsd,
}: {
  controller: BetFlowDriver;
  state: FlowState;
  shown: Shown;
  walletName: string;
  walletAddress: string | null;
  solUsd?: number | undefined;
}) {
  switch (state.step) {
    case "attest":
      return <Attest statements={state.challenge.statements} walletName={walletName} />;
    case "onboard":
      return (
        <Panel title="Set up your Before balance (one time)">
          {state.message} This creates your Phoenix account, where your bets settle. Your wallet pays a small network fee in SOL; it doesn&apos;t touch your stake.
        </Panel>
      );
    case "requote":
      return <Requote message={state.message} previous={state.previous} shown={shown} />;
    case "error":
      return <ErrorPanel controller={controller} error={state.error} />;
    case "unknown":
      return (
        <Panel title="Still checking your bet">
          The network is slow to answer. If the transaction landed, your bet appears in My bets within a minute or two; if it didn&apos;t, nothing was charged. There&apos;s nothing more to sign.
          {state.solscanUrl ? (
            <a href={state.solscanUrl} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-1 text-[13px] font-medium text-ink">
              View on Solscan <ExternalArrow size={13} />
            </a>
          ) : null}
        </Panel>
      );
    default:
      return <Steps state={state} shown={shown} walletName={walletName} walletAddress={walletAddress} solUsd={solUsd} />;
  }
}

function Steps({ state, shown, walletName, walletAddress, solUsd }: { state: FlowState; shown: Shown; walletName: string; walletAddress: string | null; solUsd?: number | undefined }) {
  const phase = phaseOf(state);
  const built = shown.built;
  const d = built?.build.describe;
  const programs = built?.inspection.programLabels ?? [];
  const worst = shown.server?.underTheHood.worstEntry ?? null;
  const buildNote = state.step === "checking" || state.step === "building" ? state.note : "Locking your prices…";
  const signing = state.step === "signing";
  if (shown.demo) return <DemoSteps state={state} shown={shown} />;
  return (
    <>
      <ol aria-label="Steps" className="flex flex-col">
        <Step
          n={1}
          status={phase === "build" ? "current" : "done"}
          title="Build transaction"
          detail={
            built
              ? `Prices locked at ${level(shown.target)} and ${level(shown.stop)} · ${shown.symbol} ${price(built.build.quote.mark, 0.01)} · ${((built.builtAt - Date.parse(built.build.quote.computedAt)) / 1000).toFixed(1)}s`
              : buildNote
          }
        >
          {built && d ? (
            <p className="flex w-fit max-w-full items-center gap-[5px] whitespace-nowrap rounded-full bg-up-soft px-2 py-[5px]">
              <ShieldCheck size={13} className="shrink-0 text-up" />
              <span className="text-[12px] font-medium leading-[15px] text-ink">Simulation passed</span>
              <span className="min-w-0 truncate text-[12px] leading-[15px] text-ink-2">
                <span className="num">−{d.deposit.needed ? d.deposit.usd.toFixed(2) : d.stakeUsd.toFixed(2)}</span> USDC<span className="hidden sm:inline"> · no other balance changes</span>
                <span className="sm:hidden"> only</span>
              </span>
            </p>
          ) : null}
        </Step>
        <Step
          n={2}
          status={phase === "approve" ? "current" : phase === "confirm" ? "done" : "next"}
          title={`Approve in ${walletName}`}
          detail={`${walletAddress ? `Wallet ${shortAddress(walletAddress)} · ` : ""}one transaction · network fee ≈\u00a0${networkFeeText(d ? d.network.feeSol : TYPICAL_TX_FEE_SOL, solUsd)}`}
          strong
        >
          {phase === "approve" ? (
            <div className="flex items-center gap-3.5 rounded-btn border border-line bg-canvas p-2">
              <Grain fill="confirm.pendingMark" className="size-[76px] shrink-0" />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="font-display text-[18px] leading-[18px] text-ink">{signing ? "Waiting for your signature" : "Ready for your signature"}</p>
                <p className="text-[13px] leading-[1.45] text-ink-2">
                  {signing ? `Check ${walletName}. Nothing is sent until you approve.` : `Check the amounts above. Nothing is sent until you approve in ${walletName}.`}
                </p>
                <p className="text-[12px] leading-[15px] text-ink-3">
                  <Nums>
                    signing {usd(shown.stake)} · {level(shown.target)} before {level(shown.stop)}
                  </Nums>
                </p>
              </div>
            </div>
          ) : null}
        </Step>
        <Step
          n={3}
          last
          status={phase === "confirm" ? "current" : "next"}
          title="Confirm on Phoenix"
          detail={
            state.step === "checking_bet"
              ? "The network hasn't answered yet. We're looking for your transaction."
              : phase === "confirm"
                ? "Confirming your bet on Solana…"
                : "Usually confirms in under 2 seconds"
          }
        />
      </ol>

      {built ? (
        <div className="flex flex-col gap-2.5 rounded-btn border border-line px-4 py-3.5">
          <p className="flex gap-2.5 text-[13px] leading-[1.45] text-ink-2">
            <Lock size={15} className="mt-px shrink-0" />
            This transaction only touches {programs.join(", ")} programs. If anything else shows up, Before won&apos;t ask you to sign.
          </p>
          <ul className="flex flex-wrap gap-1.5 pl-[25px]">
            {programs.map((p) => (
              <li key={p} className="flex items-center gap-[5px] rounded-sm bg-canvas px-2 py-[3px] text-[12px] leading-[15px] text-ink">
                <Check size={11} className="text-up" />
                {p}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {d?.canary ? <p className="rounded-md bg-ink-a1 px-3 py-2 text-[12px] text-ink-2">Canary bet (operator wallet): labelled on /proof.</p> : null}
      {worst !== null ? (
        <p className="text-[12px] leading-[1.45] text-ink-3">
          If {shown.symbol} moves past {price(worst, 0.01)} before this lands, nothing is placed and nothing is charged. Your {level(shown.target)} and {level(shown.stop)} stay as set.
        </p>
      ) : null}
    </>
  );
}

/**
 * Demo mode (user fix #5): the same three steps with honest labels. The quote is the engine's real
 * one on the live Phoenix price; the signature is simulated and the bet is stored on this device.
 */
function DemoSteps({ state, shown }: { state: FlowState; shown: Shown }) {
  const realBets = useRealBetsExist();
  const phase = phaseOf(state);
  const built = shown.built;
  const buildNote = state.step === "checking" || state.step === "building" ? state.note : "Getting a live quote…";
  const signing = state.step === "signing";
  return (
    <>
      <ol aria-label="Steps" className="flex flex-col">
        <Step
          n={1}
          status={phase === "build" ? "current" : "done"}
          title="Live quote"
          detail={built ? `Prices locked at ${level(shown.target)} and ${level(shown.stop)} · ${shown.symbol} ${price(built.build.quote.mark, 0.01)} · live Phoenix price` : buildNote}
        >
          {built ? (
            <p className="flex w-fit max-w-full items-center gap-[5px] whitespace-nowrap rounded-full bg-ink-a1 px-2 py-[5px]">
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-down" />
              <span className="text-[12px] font-medium leading-[15px] text-ink">Demo</span>
              <span className="min-w-0 truncate text-[12px] leading-[15px] text-ink-2">
                <span className="num">−{usd(shown.stake)}</span> from your demo balance
              </span>
            </p>
          ) : null}
        </Step>
        <Step
          n={2}
          status={phase === "approve" ? "current" : phase === "confirm" ? "done" : "next"}
          title="Simulated signature"
          detail="Demo · no wallet popup, nothing is signed"
          strong
        >
          {phase === "approve" ? (
            <div className="flex items-center gap-3.5 rounded-btn border border-line bg-canvas p-2">
              <Grain fill="confirm.pendingMark" className="size-[76px] shrink-0" />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="font-display text-[18px] leading-[18px] text-ink">{signing ? "Simulating your signature" : "Ready to place"}</p>
                <p className="text-[13px] leading-[1.45] text-ink-2">Check the amounts above. Demo money only: nothing is sent on-chain.</p>
                <p className="text-[12px] leading-[15px] text-ink-3">
                  <Nums>
                    demo {usd(shown.stake)} · {level(shown.target)} before {level(shown.stop)}
                  </Nums>
                </p>
              </div>
            </div>
          ) : null}
        </Step>
        <Step
          n={3}
          last
          status={phase === "confirm" ? "current" : "next"}
          title="Saved on this device"
          detail={phase === "confirm" ? "Placing your demo bet…" : "Settles on live Phoenix prices, first touch wins"}
        />
      </ol>
      <p className="text-[12px] leading-[1.45] text-ink-3">
        {realBets ? "Demo bets never reach Solana or the proof page, and they are not ranked on the leaderboard." : "Demo bets never reach Solana."}
        {REAL_BETS ? " Connect a wallet for real bets." : " Real bets coming soon."}
      </p>
    </>
  );
}

function Step({
  n,
  status,
  title,
  detail,
  strong = false,
  last = false,
  children,
}: {
  n: number;
  status: "done" | "current" | "next";
  title: string;
  detail: string;
  strong?: boolean;
  last?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="flex gap-3.5" aria-current={status === "current" ? "step" : undefined}>
      <div className="flex w-[26px] shrink-0 flex-col items-center">
        {status === "done" ? (
          <span className="flex size-[26px] items-center justify-center rounded-full bg-up text-on-ink">
            <Check size={14} />
          </span>
        ) : status === "current" ? (
          <span className="flex size-[26px] items-center justify-center rounded-full border border-line-2 bg-raised text-ink">
            <RingSpinner size={18} />
          </span>
        ) : (
          <span className="flex size-[26px] items-center justify-center rounded-full bg-canvas text-[12px] text-ink-3">{n}</span>
        )}
        {!last ? <span className={`w-px flex-1 ${status === "done" ? "bg-up" : "bg-line-2"}`} /> : null}
      </div>
      <div className={`flex min-w-0 flex-1 flex-col pt-[3px] ${strong ? "gap-[3px]" : "gap-1.5"} ${last ? "" : strong ? "pb-3.5" : "pb-4"}`}>
        <div className="flex items-center justify-between gap-3">
          <p className={`text-[14px] leading-[17px] ${status === "next" ? "font-medium text-ink-3" : strong && status === "current" ? "font-semibold text-ink" : "font-medium text-ink"}`}>{title}</p>
          <p className={`text-[12px] leading-[15px] ${status === "done" ? "text-up-text" : status === "current" ? "text-ink" : "text-ink-3"}`}>
            {status === "done" ? "✓ Done" : status === "current" ? "Current" : "Next"}
          </p>
        </div>
        <p className={`text-[13px] leading-4 ${status === "next" ? "text-ink-3" : "text-ink-2"}`}>
          <Nums>{detail}</Nums>
        </p>
        {children}
      </div>
    </li>
  );
}

function Panel({ title, children, tone }: { title: string; children: ReactNode; tone?: "down" }) {
  return (
    <div role={tone === "down" ? "alert" : "status"} className={`flex flex-col gap-1 rounded-btn p-4 ${tone === "down" ? "bg-down-soft" : "border border-line bg-canvas"}`}>
      <p className="text-[15px] font-medium leading-[18px] text-ink">{title}</p>
      <div className="text-[13px] leading-[1.5] text-ink-2">{children}</div>
    </div>
  );
}

/** Eligibility (once per wallet): the statements and one checkbox, then a free message signature. */
function Attest({ statements, walletName }: { statements: readonly string[]; walletName: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-3 rounded-btn border border-line bg-canvas p-4">
      <div>
        <p className="text-[15px] font-medium leading-[18px] text-ink">Confirm you can use Before</p>
        <p className="mt-1 text-[13px] leading-[1.5] text-ink-2">Once per wallet. You sign a message with {walletName}: it&apos;s free and moves no funds.</p>
      </div>
      <ul className="flex flex-col gap-2 text-[13px] leading-[1.5] text-ink">
        {statements.map((s) => (
          <li key={s} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-[8px] size-1 shrink-0 rounded-full bg-ink-3" />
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
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-[1.4] text-ink">
        <input id={id} data-attest-agree type="checkbox" className="mt-0.5 size-4 accent-[var(--c-ink)]" onChange={(e) => e.currentTarget.form?.dispatchEvent(new Event("change"))} />
        <span>All of the above is true for me.</span>
      </label>
    </div>
  );
}

function Requote({ message, previous, shown }: { message: string; previous: RequotePrevious | null; shown: Shown }) {
  const rows: [string, string | null, string][] = [
    ["Chance", previous ? pct(previous.chance) : null, pct(shown.chance)],
    [`If ${level(shown.target)} first: get back`, previous ? usd(previous.getBackIfTarget) : null, usd(shown.back)],
    [`If ${level(shown.stop)} first: get back`, previous ? usd(previous.getBackIfStop) : null, usd(shown.backWrong)],
  ];
  return (
    <div className="flex flex-col gap-3 rounded-btn border border-line bg-canvas p-4">
      <p role="status" className="text-[15px] font-medium leading-[18px] text-ink">
        <Nums>{message}</Nums>
      </p>
      <dl className="flex flex-col">
        {rows.map(([k, before, now]) => (
          <div key={k} className="flex items-center justify-between gap-3 border-t border-line py-2 text-[13px]">
            <dt className="text-ink-2">
              <Nums>{k}</Nums>
            </dt>
            <dd className="num text-[12px] text-ink">
              {before && before !== now ? <span className="mr-2 text-ink-3 line-through">{before}</span> : null}
              {now}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-[12px] text-ink-3">
        The price moved while you were deciding. Stake stays <span className="num">{usd(shown.stake)}</span>.
      </p>
    </div>
  );
}

function ErrorPanel({ controller, error }: { controller: BetFlowDriver; error: FlowError }) {
  useEffect(() => {
    if (error.kind === "needs_funding") sendEvent("funding_needed", { where: "bet_flow" });
  }, [error.kind]);
  return (
    <div className="flex flex-col gap-3">
      <Panel title={error.title} tone="down">
        <span className="text-ink">
          <Nums>{error.message}</Nums>
        </span>
      </Panel>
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
                  className="chip"
                  onClick={() => {
                    if (/swap/i.test(l.label)) sendEvent("swap_link_clicked", { where: "bet_flow" });
                  }}
                >
                  {l.label} <ExternalArrow size={12} />
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-[12px] text-ink-3">
        Stuck? <SupportLink where={`bet_flow:${error.kind}`} className="text-ink-2 underline" />
      </p>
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

/** The footer's main button for every step. */
function Primary({
  controller,
  state,
  walletName,
  className,
  icon = false,
  autoFocus = true,
  demo = false,
}: {
  controller: BetFlowDriver;
  state: FlowState;
  walletName: string;
  className: string;
  demo?: boolean;
  icon?: boolean;
  autoFocus?: boolean;
}) {
  const [agreed, setAgreed] = useState(false);
  // The eligibility checkbox lives in the body; follow it from here.
  useEffect(() => {
    if (state.step !== "attest") return;
    const box = document.querySelector<HTMLInputElement>("[data-attest-agree]");
    if (!box) return;
    const on = () => setAgreed(box.checked);
    on();
    box.addEventListener("change", on);
    return () => box.removeEventListener("change", on);
  }, [state.step]);

  const base = `btn btn-primary ${className}`;
  const wait = (label: string) => (
    <button type="button" disabled className={`${base} disabled:opacity-90`}>
      <RingSpinner size={14} /> {label}
    </button>
  );
  switch (state.step) {
    case "checking":
    case "building":
      return wait("Building…");
    case "attest":
      return state.busy ? (
        wait(`Waiting for ${walletName}…`)
      ) : (
        <button type="button" className={base} disabled={!agreed} onClick={() => void controller.confirmAttestation()}>
          Sign to confirm
        </button>
      );
    case "onboard":
      return state.busy !== "idle" ? (
        wait(state.busy === "signing" ? `Waiting for ${walletName}…` : "Setting up…")
      ) : (
        <button type="button" className={base} onClick={() => void controller.confirmOnboarding()}>
          Sign to set up
        </button>
      );
    case "requote":
      return (
        <button type="button" className={base} onClick={() => void controller.acceptRequote()}>
          Use new numbers
        </button>
      );
    case "review":
      return (
        <button type="button" className={base} onClick={() => void controller.confirm()} autoFocus={autoFocus}>
          {icon ? <Sun size={18} /> : null}
          {demo ? "Place demo bet" : `Approve in ${walletName}`}
        </button>
      );
    case "signing":
      return wait(demo ? "Simulating signature…" : `Waiting for ${walletName}…`);
    case "sending":
    case "checking_bet":
      return wait(demo ? "Placing…" : "Confirming…");
    case "unknown":
      return (
        <Link href="/bets" onClick={() => controller.close()} className={base}>
          My bets
        </Link>
      );
    case "error":
      return (
        <button type="button" className={base} onClick={() => void controller.retry()}>
          {state.error.kind === "needs_funding" && state.error.recovery !== "close" ? "I've added USDC, try again" : RECOVERY_LABEL[state.error.recovery]}
        </button>
      );
    default:
      return null;
  }
}

// ------------------------------------------------------------------------------- phone (M5)

function PhoneSheet({ controller, state, shown, titleId, locked, mark, tick, walletName, walletAddress, onWhy, solUsd, levels, stake }: Inner) {
  const [hood, setHood] = useState(true);
  const q = shown.quote;
  const a = Math.abs(shown.target - mark);
  const b = Math.abs(mark - shown.stop);
  const n2 = (v: number) =>
    v.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const up = shown.direction === "up";
  const floor = Math.min(shown.target, shown.stop);
  const top = Math.max(shown.target, shown.stop);
  const showSteps = !["review", "idle"].includes(state.step);
  return (
    <div className="flex max-h-[calc(100dvh-48px)] flex-col">
      {/* The content scrolls; the primary button stays pinned at the bottom of the sheet (M5), whatever the step. */}
      <div tabIndex={-1} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain outline-none [&>*]:shrink-0 px-5 pb-2 pt-2.5">
        <div className="flex justify-center" aria-hidden="true">
          <span className="h-[5px] w-9 rounded-[3px] bg-line-2" />
        </div>
        <header className="flex items-center justify-between">
          <h2 id={titleId} className="font-display text-[28px] leading-[28px] tracking-[-0.8px] text-ink">
            {shown.demo ? "Confirm demo bet" : "Confirm your bet"}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={locked}
            onClick={() => controller.close()}
            className="flex size-[34px] items-center justify-center rounded-full bg-ink-a2 text-ink disabled:opacity-40"
          >
            <Close size={16} />
          </button>
        </header>
        <div className="flex flex-col gap-3.5">
          <p className="font-display text-[22px] leading-none tracking-[-0.4px] text-ink">
            {shown.symbol} hits <span className="num text-up">{level(shown.target)}</span> <span className="before-word">before</span>{" "}
            <span className="num text-down">{level(shown.stop)}</span>
          </p>
          {up ? (
            <RangeTrack
              floor={floor}
              target={top}
              now={mark}
              floorLabel={`${level(floor)}  ${pctSigned(floor / mark - 1)}`}
              nowLabel={`now ${price(mark, tick)}`}
              targetLabel={`${pctSigned(top / mark - 1)}  ${level(top)}`}
            />
          ) : (
            <RangeTrack
              floor={top}
              target={floor}
              now={mark}
              floorLabel={`${level(top)}  ${pctSigned(top / mark - 1)}`}
              nowLabel={`now ${price(mark, tick)}`}
              targetLabel={`${pctSigned(floor / mark - 1)}  ${level(floor)}`}
            />
          )}
        </div>
        <dl className="flex flex-col">
          <Row k="Stake" v={usd(shown.stake)} />
          <Row k="Chance" mono v={`${n2(b)} ÷ ${n2(a + b)} = ${Number.isFinite(shown.chance) ? pct(shown.chance) : "—"}`} />
          <div className="flex items-center justify-between border-t border-line py-[9.5px]">
            <dt className="text-[15px] leading-[18px] text-ink-2">
              If right
              <Nums>{Number.isFinite(shown.back) ? ` · get back ${usd(shown.back)}` : ""}</Nums>
            </dt>
            <dd className="num text-[16px] font-semibold leading-[19px] text-up">{Number.isFinite(shown.back) ? `+${usd(Math.max(0, shown.back - shown.stake))}` : "—"}</dd>
          </div>
          <Row k={`If wrong · ${level(shown.stop)} first`} v={Number.isFinite(shown.backWrong) ? `−${usd(shown.stake - shown.backWrong)}` : "—"} tone="down" />
        </dl>
        <div className="-mt-2 flex">
          <WhyEntry shown={shown} mark={mark} levels={levels} stake={stake} onWhy={onWhy} />
        </div>

        {q ? (
          <div className="flex flex-col gap-2 rounded-btn bg-canvas px-3.5 py-3">
            <button type="button" aria-expanded={hood} onClick={() => setHood((h) => !h)} className="flex items-center justify-between text-left">
              <span className="text-[13px] font-medium leading-4 text-ink">Under the hood · one Phoenix order</span>
              <ChevronDown size={16} className={`text-ink-2 transition-transform ${hood ? "rotate-180" : ""}`} />
            </button>
            {hood ? (
              <>
                <PhoneLegs shown={shown} tick={tick} />
                <p className="text-[12px] leading-[15px] text-ink-3">Fees and est. funding are already in the amounts above, never folded into the odds.</p>
              </>
            ) : null}
          </div>
        ) : null}

        {showSteps ? <Body controller={controller} state={state} shown={shown} walletName={walletName} walletAddress={walletAddress} solUsd={solUsd} /> : null}
      </div>
      <div className="flex shrink-0 flex-col items-center px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <Primary controller={controller} state={state} walletName={walletName} demo={shown.demo} className="btn-xl h-[58px] w-full gap-2.5 py-0" icon autoFocus={false} />
        {shown.demo ? (
          <p className="flex items-center gap-1.5 pt-2.5 text-[12px] leading-[15px] text-ink-3">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-down" />
            Demo · simulated signature · nothing sent on-chain
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Row({ k, v, tone, mono = false }: { k: string; v: string; tone?: "down"; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line py-[9.5px]">
      <dt className="text-[15px] leading-[18px] text-ink-2">
        <Nums>{k}</Nums>
      </dt>
      <dd className={`text-[14px] leading-[17px] ${mono ? "font-mono" : "num"} ${tone === "down" ? "text-down-text" : "text-ink"}`}>{v}</dd>
    </div>
  );
}

function PhoneLegs({ shown, tick }: { shown: Shown; tick: number }) {
  const q = shown.quote;
  if (!q) return null;
  const o = q.outcomes;
  const rows: [string, string, "up" | "down" | null][] = [
    [`Isolated ${shown.direction === "up" ? "long" : "short"} · ${o.leverage.toFixed(1)}×`, `margin ${usd(shown.stake)}`, null],
    ["Notional", usd(o.notional), null],
    [`Take-profit ${price(shown.target, tick)}`, `+${usd(o.win)}`, "up"],
    [`Stop-loss ${price(shown.stop, tick)}`, `−${usd(o.loss)}`, "down"],
    ["Fees + funding · Phoenix", usd(o.cost), null],
  ];
  return (
    <dl className="flex flex-col">
      {rows.map(([k, v, tone], i) => (
        <div key={k} className={`flex items-center justify-between py-1.5 text-[12px] leading-[15px] ${i ? "border-t border-line" : ""}`}>
          <dt className="text-ink-2">
            <Nums>{k}</Nums>
          </dt>
          <dd className={tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}>
            <Nums>{v}</Nums>
          </dd>
        </div>
      ))}
    </dl>
  );
}
