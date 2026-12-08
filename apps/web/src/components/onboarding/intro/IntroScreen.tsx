"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Quote } from "@/lib/api/types";
import { useQuote } from "@/lib/hooks/use-quote";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { useSession } from "@/lib/session/SessionProvider";
import { ConnectButton } from "../../chrome/ConnectButton";
import { Logo } from "../../ui/Logo";
import {
  EXAMPLE_STAKE,
  findReplay,
  quoteStatusOf,
  useQuickRetry,
  roundLevel,
  useLiveMarket,
  type Replay,
} from "../data";
import { BackCircle, KeyHint, StepDots, WalletChip } from "../parts";
import s from "../onboarding.module.css";
import { QuestionCard, SettledCard, StakeCard } from "./cards";
import { PriceDecidesPanel, StakePanel, TwoPricesPanel } from "./panels";

const STEPS = [
  { name: "Two prices", title: ["Two prices.", "One question."] },
  { name: "Price decides", title: ["The price decides.", "No timer."] },
  { name: "Your stake", title: ["You can only lose", "your stake."] },
] as const;

/**
 * Quote for a replayed bet's distances, applied to today's mark ("$10 at today's quote"). The
 * levels are rounded like the replay's own, so they (and the quote request) only move when the mark
 * crosses a rounding step, not on every tick.
 */
function useReplayQuote(replay: Replay | null, mark: number | undefined) {
  const upper = replay && mark ? roundLevel(mark * (1 + replay.up)) : null;
  const lower = replay && mark ? roundLevel(mark * (1 - replay.down)) : null;
  const req = useMemo(
    () =>
      upper !== null && lower !== null && upper > lower
        ? {
            symbol: "SOL",
            direction: "up" as const,
            upper,
            lower,
            stake: EXAMPLE_STAKE,
          }
        : null,
    [upper, lower],
  );
  const q = useQuote(req);
  useQuickRetry(q);
  // A settled example is a fixed result: keep the first quote for the whole page view, instead of
  // letting the 5 s poll tick the "+$14.10" of a bet that has already settled. Every request here is
  // the same replayed distances at today's mark, so a quote that arrives just after the mark crossed a
  // rounding step (its levels one step off the current request) is still the right one to keep —
  // requiring an exact match left the amounts as bare skeletons whenever the levels flipped.
  // Frozen per replay (a different replayed bet is a different example); a quote counts for the request
  // when its levels are within ~one rounding step ($1 on SOL) of it.
  const replayKey = replay ? `${replay.up}/${replay.down}` : null;
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, b * 0.015);
  const [frozen, setFrozen] = useState<{ key: string; data: Quote } | null>(null);
  if (replayKey && req && q.data && frozen?.key !== replayKey && near(q.data.upper, req.upper) && near(q.data.lower, req.lower))
    setFrozen({ key: replayKey, data: q.data });
  const data = frozen && frozen.key === replayKey ? frozen.data : undefined;
  return {
    data,
    // Never "ok" without data: a stale response for other levels must not hide the loading / retry text.
    status: data ? ("ok" as const) : quoteStatusOf({ data: undefined, error: q.error, loading: q.loading }, req !== null),
  };
}

/**
 * /intro (design.pen 02a RczGA, 02b DfHC4, 02c sMwSH; dark Y79mCk, U9I17b, OjYM0): three steps,
 * a 790 px figure panel on the left (live SOL chart over the field / two-tides grain) and the
 * story on the right. ← / → move between steps, Esc skips to sign-up. Below lg the panel sits
 * under the top bar and the story follows.
 */
export function IntroScreen({ initialStep = 0 }: { initialStep?: number }) {
  const router = useRouter();
  const wallet = useWallet();
  const session = useSession();
  const [step, setStep] = useState(Math.min(2, Math.max(0, initialStep)));
  const sol = useLiveMarket("SOL");
  const candles = useMemo(() => sol.candles.slice(-168), [sol.candles]);
  const won = useMemo(() => findReplay(candles, "target"), [candles]);
  const lost = useMemo(() => findReplay(candles, "floor"), [candles]);
  const wonQuote = useReplayQuote(won, sol.mark);
  const lostQuote = useReplayQuote(lost, sol.mark);

  const go = useCallback(
    (n: number) => {
      if (n > 2) return router.push("/markets");
      if (n < 0) return;
      setStep(n);
      window.history.replaceState(
        null,
        "",
        n === 0 ? "/intro" : `/intro?step=${n + 1}`,
      );
      window.scrollTo({ top: 0 });
    },
    [router],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) ||
          t.getAttribute("role") === "tab")
      )
        return;
      if (document.querySelector("dialog[open], [role='dialog']")) return;
      if (e.key === "ArrowRight") go(step + 1);
      else if (e.key === "ArrowLeft") go(step - 1);
      else if (e.key === "Escape") router.push("/markets");
    };
    // Capture phase: runs before a dialog's own Esc handler can close (unmount) it, so the
    // "a dialog is open" check above still sees it and Esc only closes the dialog.
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [go, step, router]);

  const meta = STEPS[step] ?? STEPS[0];
  const connected = wallet.status === "connected" && wallet.account;
  const demo = session.kind === "demo";

  const topBar = (
    <div className="flex items-center justify-between gap-4">
      <Logo />
      {connected ? (
        <Link
          href="/markets"
          className="rounded-full"
          aria-label="Signed in: go to markets"
        >
          <WalletChip address={wallet.account.address} />
        </Link>
      ) : demo ? (
        // Demo mode: no "Sign in" prompt; the way back is to the markets the demo runs on.
        <div className="flex items-center gap-1.5 text-[14px] leading-[17px]">
          <span className="hidden text-ink-3 sm:inline">Demo mode ·</span>
          <Link href="/markets" className="font-medium text-ink underline-offset-2 hover:underline">
            Back to markets
          </Link>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 text-[14px] leading-[17px]">
          <span className="hidden text-ink-3 sm:inline">Have an account?</span>
          <ConnectButton
            look="link"
            label="Sign in"
            connectedAs="none"
            className="font-medium"
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="type-landing min-h-dvh bg-canvas lg:flex lg:p-4">
      <div className="px-5 pb-4 pt-5 lg:hidden">{topBar}</div>

      <figure
        aria-label={`Figure ${step + 1} of 3`}
        className="relative isolate mx-4 h-[min(400px,50svh)] overflow-hidden rounded-md lg:sticky lg:top-4 lg:mx-0 lg:h-[calc(100dvh-32px)] lg:min-h-[640px] lg:shrink-0 lg:basis-[clamp(50%,calc(100%-600px),56.1%)]"
      >
        <div key={step} className={`absolute inset-0 ${s.fadeIn}`}>
          {step === 0 ? (
            <TwoPricesPanel
              closes={sol.closes}
              mark={sol.mark}
              levels={sol.levels}
              quote={sol.quote}
              candlesFailed={sol.candlesFailed}
              history={sol.history}
            />
          ) : null}
          {step === 1 ? (
            <PriceDecidesPanel
              candles={candles}
              closes={sol.closes}
              replay={won}
              quote={wonQuote.data}
              status={wonQuote.status}
              candlesFailed={sol.candlesFailed}
            />
          ) : null}
          {step === 2 ? (
            <StakePanel
              mark={sol.mark}
              levels={sol.levels}
              quote={sol.quote}
              status={sol.quoteStatus}
            />
          ) : null}
        </div>
      </figure>

      <div className="flex flex-col px-5 pt-8 lg:min-h-[calc(100dvh-32px)] lg:min-w-0 lg:flex-1 lg:py-[22px] lg:pl-[clamp(48px,calc((100vw-1280px)/4+48px),88px)] lg:pr-12">
        <div className="hidden lg:block">{topBar}</div>
        <main
          id="main"
          className={`flex flex-1 flex-col justify-center gap-10 lg:pb-0 lg:pt-[38px] ${s.introMain}`}
        >
          <div key={step} className={`flex flex-col gap-[22px] ${s.stepIn} ${s.introHead}`}>
            <StepDots step={step} total={3} name={meta.name} />
            <h1 className="t-h1 !leading-none text-ink">
              {meta.title[0]}
              <br />
              {meta.title[1]}
            </h1>
            <p className="t-lead max-w-[440px]">
              {step === 0 ? (
                <>
                  Pick a target above today&rsquo;s price and a floor below it.
                  We show the chance SOL reaches your target first — and exactly
                  what you get back if it does.
                </>
              ) : step === 1 ? (
                <>
                  Your bet settles the instant SOL touches your target or your
                  floor. No bookmaker sets the odds against you: the price
                  decides.
                </>
              ) : (
                <>
                  Your stake is the most you can risk, fixed the moment you bet.
                  No calls for more money, no surprises — and you can cash out
                  early at the live value whenever you like.
                </>
              )}
            </p>
          </div>
          <div key={`c${step}`} className={s.stepInLate}>
            {step === 0 ? (
              <QuestionCard
                mark={sol.mark}
                levels={sol.levels}
                quote={sol.quote}
                status={sol.quoteStatus}
              />
            ) : null}
            {step === 1 ? (
              <SettledCard
                candles={candles}
                won={won}
                lost={lost}
                wonQuote={wonQuote.data}
                lostQuote={lostQuote.data}
                wonStatus={wonQuote.status}
                lostStatus={lostQuote.status}
                candlesFailed={sol.candlesFailed}
              />
            ) : null}
            {step === 2 ? (
              <StakeCard
                levels={sol.levels}
                quote={sol.quote}
                status={sol.quoteStatus}
              />
            ) : null}
          </div>
        </main>
        {/* Phones: a sticky action bar, so Continue is always one tap away. */}
        <nav
          aria-label="Intro steps"
          className="sticky bottom-0 z-20 -mx-5 mt-8 flex items-center justify-between gap-1 border-t border-line bg-glass px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5 backdrop-blur-md lg:static lg:mx-0 lg:mt-0 lg:border-0 lg:bg-transparent lg:px-0 lg:pb-0 lg:pt-6 lg:backdrop-blur-none"
        >
          <div
            className={`flex items-center ${step === 0 ? "gap-6" : "gap-4"}`}
          >
            {step > 0 ? (
              <BackCircle onClick={() => go(step - 1)} label="Previous step" />
            ) : null}
            <button
              type="button"
              onClick={() => go(step + 1)}
              className="btn btn-primary px-7 py-[14px] text-[15px] leading-[18px]"
            >
              {step === 2 ? "Get started" : "Continue"}
            </button>
            {step < 2 ? (
              <Link
                href="/markets"
                className="inline-flex h-11 items-center whitespace-nowrap rounded-full px-3 text-[15px] font-medium leading-[18px] text-ink-2 hover:text-ink"
              >
                Skip intro
              </Link>
            ) : null}
          </div>
          <KeyHint />
        </nav>
      </div>
    </div>
  );
}
