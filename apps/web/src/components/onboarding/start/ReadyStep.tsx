"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  level,
  pct,
  pctSigned,
  price as fmtPrice,
  shortAddress,
  usd,
  usdShort,
} from "@/lib/format";
import { useBalance } from "@/lib/wallet/use-balance";
import { useWallet } from "@/lib/wallet/WalletProvider";
import {
  BetCard,
  BetCardBody,
  BetCardHead,
  BetQuestion,
  RangeTrack,
  Stat,
  StatRow,
} from "../../ui/BetCard";
import { buttonClass } from "../../ui/Button";
import type { Levels } from "@/lib/levels";
import { WhyChanceTrigger } from "../../why";
import { Grain } from "../../ui/Grain";
import { Nums } from "../../ui/Nums";
import { LiveChip } from "../../ui/Chips";
import { ArrowRight, ArrowUpRight, Check } from "../../ui/icons";
import { Logo } from "../../ui/Logo";
import { ConnectButton } from "../../chrome/ConnectButton";
import { ONBOARDING_STEPS } from "../../ui/Stepper";
import {
  EXAMPLE_STAKE,
  useLiveMarket,
  utcDay,
  utcTime,
} from "../data";
import { GripHorizontal } from "../icons";
import { DASH, Keycap, PendingValue, QuoteNotice } from "../parts";
import { PriceLine, priceRange, useBox } from "../PriceLine";
import { useProfile } from "../profile-store";
import { MobileStepper } from "./StartShell";
import s from "../onboarding.module.css";

/**
 * 03d stepper (design.pen fDT9H override: all done, "Ready" in sage). Driven by real state, so it
 * never claims a step that was skipped: a skipped step keeps its number in a quiet ring.
 */
function DoneStepper({ done }: { done: readonly boolean[] }) {
  return (
    <ol
      className="flex w-[540px] items-center gap-[14px]"
      aria-label="Sign-up steps"
    >
      {ONBOARDING_STEPS.map((label, i) => {
        const last = i === ONBOARDING_STEPS.length - 1;
        const ok = done[i] === true;
        return (
          <li
            key={label}
            className={`flex items-center gap-[14px] ${last ? "" : "flex-auto"}`}
          >
            <span className="flex shrink-0 items-center gap-2">
              <span
                className={`inline-flex size-[22px] items-center justify-center rounded-full text-[12px] leading-[15px] tabular-nums ${
                  ok
                    ? `text-on-ink ${last ? "bg-up" : "bg-ink"}`
                    : "border border-line-2 text-ink-3"
                }`}
              >
                {ok ? <Check size={12} strokeWidth={2.25} /> : i + 1}
              </span>
              <span
                className={`text-[13px] font-medium leading-4 ${ok ? (last ? "text-ink" : "text-ink-2") : "text-ink-3"}`}
              >
                {label}
                <span className="sr-only">{ok ? " (done)" : " (not yet)"}</span>
              </span>
            </span>
            {last ? null : (
              <span
                aria-hidden="true"
                className={`h-px min-w-6 flex-1 ${ok ? "bg-ink" : "bg-line-2"}`}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function CheckItem({
  state,
  title,
  desc,
}: {
  /** done = sage check; later = happens with the first bet (dotted ring); todo = empty ring. */
  state: "done" | "later" | "todo";
  title: ReactNode;
  desc: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 border-t border-line py-[11px]">
      <span
        className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full ${
          state === "done"
            ? "bg-up text-on-ink"
            : state === "later"
              ? "border-[1.25px] border-dashed border-ink-3"
              : "border-[1.25px] border-line-2"
        }`}
        aria-label={state === "done" ? "Done" : state === "later" ? "With your first bet" : "Not yet"}
        role="img"
      >
        {state === "done" ? <Check size={11} strokeWidth={2.5} /> : null}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13.5px] font-medium leading-4 text-ink">
          <Nums>{title}</Nums>
        </span>
        <span className="text-[12px] leading-[15px] text-ink-3">
          <Nums>{desc}</Nums>
        </span>
      </span>
    </li>
  );
}

/**
 * 03d Ready (xpzqW / qUsdt): the whole screen is the field grain with the live chart of the
 * suggested market across the lower half (target / floor handles on the left, the live chip under
 * the now dot); "You're ready." + Explore markets on the left, the setup checklist (real state:
 * wallet, profile, Before balance, Phoenix account) and the suggested first bet (live quote) on
 * the right. ↵ opens that bet, S shows another market, / goes to search.
 */
export function ReadyStep({ planned }: { planned: number | null }) {
  const router = useRouter();
  const wallet = useWallet();
  const address = wallet.account?.address ?? null;
  const { profile } = useProfile(address);
  const balance = useBalance(address);
  const [pick, setPick] = useState(0);
  // Only the markets list: no levels, so no second quote poll for the same SOL question.
  const base = useLiveMarket("SOL", null);
  const symbols = useMemo(() => {
    const active = base.markets
      .filter((m) => m.status === "active")
      .map((m) => m.symbol);
    const order = ["SOL", "BTC", "ETH"];
    return [
      ...order.filter((x) => active.includes(x)),
      ...active.filter((x) => !order.includes(x)),
    ];
  }, [base.markets]);
  const symbol = symbols.length
    ? (symbols[pick % symbols.length] ?? "SOL")
    : "SOL";
  // Prices tried in the "Why X%?" explainer and taken back to this card (per market).
  const [tried, setTried] = useState<{ symbol: string; levels: Levels } | null>(
    null,
  );
  const live = useLiveMarket(
    symbol,
    tried && tried.symbol === symbol ? tried.levels : undefined,
  );
  const lv = live.levels;
  const q = live.quote;
  const mark = live.mark;
  const href = lv
    ? `/m/${symbol}?u=${lv.upper}&l=${lv.lower}&s=${EXAMPLE_STAKE}`
    : `/m/${symbol}`;

  // Keyboard: ↵ place, S another, / search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open], [role='dialog']")) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName))
      )
        return;
      if (e.key === "Enter") router.push(href);
      else if (e.key === "s" || e.key === "S") setPick((p) => p + 1);
      else if (e.key === "/") {
        e.preventDefault();
        router.push("/markets");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [href, router]);

  // Chart band geometry → shader level lines across the whole screen.
  const pageRef = useRef<HTMLDivElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const page = useBox(pageRef);
  const band = useBox(bandRef);
  const [bandTop, setBandTop] = useState(0);
  useEffect(() => {
    const p = pageRef.current;
    const b = bandRef.current;
    if (p && b)
      setBandTop(b.getBoundingClientRect().top - p.getBoundingClientRect().top);
  }, [page.w, page.h, band.w, band.h]);
  const r = lv
    ? priceRange(live.closes, [lv.upper, lv.lower], 0.1)
    : { lo: 0, hi: 1 };
  const yOf = (p: number) => ((r.hi - p) / (r.hi - r.lo)) * band.h;
  const ready =
    band.w > 0 &&
    band.h > 0 &&
    lv !== null &&
    mark !== undefined &&
    live.closes.length > 1;
  const yT = lv ? yOf(lv.upper) : 0;
  const yF = lv ? yOf(lv.lower) : 0;
  const yN = mark !== undefined ? yOf(mark) : 0;
  const nowAt = 0.66;
  const uniforms: Record<string, number> =
    ready && page.h > 0
      ? {
          u_target: 1 - (bandTop + yT) / page.h,
          u_floor: 1 - (bandTop + yF) / page.h,
        }
      : { u_target: -1, u_floor: -1 };
  const lastT = live.candles[live.candles.length - 1]?.time;

  const bal = balance.data?.balance;
  const registered = balance.data?.registered;
  const funded = bal !== undefined && bal > 0;
  // Real state. Funding and the Phoenix account happen inside the first bet's signature, so
  // before that they read "with your first bet" (dotted ring), not as failures.
  const items: { state: "done" | "later" | "todo"; title: string; desc: string }[] = [
    {
      state: address ? "done" : "todo",
      title: address ? "Wallet connected" : "Connect a wallet",
      desc: address
        ? `${wallet.connector?.name ?? "Wallet"} · ${shortAddress(address, 4, 4)}`
        : "Needed to place a bet",
    },
    {
      state: profile ? "done" : "todo",
      title: profile ? "Profile created" : "Profile",
      desc: profile
        ? `@${profile.handle} · public feed ${profile.publicFeed ? "on" : "off"}`
        : "Skipped — add one anytime",
    },
    {
      state: funded ? "done" : address ? "later" : "todo",
      title: funded
        ? `${usd(bal ?? 0)} USDC in your balance`
        : planned
          ? `${usdShort(planned)} USDC planned`
          : "USDC",
      desc: funded
        ? "Live from your Phoenix account"
        : "Moves when you sign your first bet",
    },
    {
      state: registered === true ? "done" : address ? "later" : "todo",
      title: registered ? "Phoenix account opened" : "Phoenix account",
      desc: registered
        ? "Your Before balance lives here"
        : "Opens with your first bet (one-time rent)",
    },
  ];
  const doneCount = items.filter((i) => i.state === "done").length;
  // "Ready" means a bet can be placed: a connected wallet is the only hard requirement.
  const canBet = address !== null;
  const stepsDone = [
    canBet,
    profile !== null,
    funded || (canBet && planned !== null),
    canBet,
  ];

  const balanceChip = !address ? (
    <ConnectButton look="paper" label="Connect wallet" connectedAs="none" />
  ) : (
    <span className="inline-flex items-center gap-2.5 rounded-full border border-line bg-glass px-[14px] py-2 backdrop-blur-md">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-up" />
      <span className="font-mono text-[12px] leading-4 text-ink-3">
        {profile
          ? `@${profile.handle}`
          : shortAddress(address, 4, 4)}
      </span>
      {bal !== undefined ? (
        <span className="num text-[14px] font-medium !leading-[17px] text-ink">
          {usd(bal)}
        </span>
      ) : address && !balance.error ? (
        <PendingValue status="loading" width={48} className="text-[14px]" />
      ) : null}
    </span>
  );

  return (
    <div
      ref={pageRef}
      className="relative isolate flex min-h-dvh flex-col lg:min-h-[max(100dvh,820px)]"
    >
      <Grain fill="ready.screen" layer radius={0} uniforms={uniforms} />

      {/* Top bar. */}
      {/* Fixed 34 px row (the wallet chip's height) so the taller Connect button in the not-yet-
          connected state doesn't push the page down. */}
      <header className="flex items-center justify-between gap-4 px-5 pt-5 lg:h-[70px] lg:px-14 lg:pt-9">
        <Logo />
        <div className="hidden xl:block">
          <DoneStepper done={stepsDone} />
        </div>
        {balanceChip}
      </header>
      <div className="px-5 pt-7 lg:hidden">
        <MobileStepper current={canBet ? 4 : 0} />
      </div>

      <main
        id="main"
        className={`relative z-10 flex flex-col gap-10 px-5 pt-10 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-x-10 lg:gap-y-8 lg:px-14 lg:pt-12 xl:flex xl:flex-row xl:gap-10 ${s.stepIn}`}
      >
        <div className="@container flex min-w-0 flex-col gap-8 lg:col-start-1 lg:row-start-1 xl:max-w-[560px] xl:flex-1">
          <div className="flex flex-col gap-[22px]">
            <p className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`inline-flex size-[22px] items-center justify-center rounded-full border-[1.5px] ${canBet ? "border-up text-up" : "border-line-2 text-ink-3"}`}
              >
                {canBet ? <Check size={12} strokeWidth={2.25} /> : null}
              </span>
              <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2">
                <Nums>
                  {canBet ? "Account ready" : "One step left: connect a wallet"}
                  {funded
                    ? ` ·  ${usd(bal ?? 0)} USDC in your balance`
                    : address
                      ? " ·  wallet connected"
                      : ""}
                </Nums>
              </span>
            </p>
            {/* Desktop: 112 px as drawn, scaled to the column (container width) so the word never runs
                under the Setup card on 1280–1366 px laptops (factors sized for the Inter 500 display;
                56 px on phones keeps it one line at 390). */}
            <h1
              className={`font-display text-[56px] leading-[0.95] tracking-[-2.2px] text-ink sm:text-[88px] lg:whitespace-nowrap lg:tracking-[-0.036em] ${canBet ? "lg:text-[min(112px,16.8cqw)]" : "lg:text-[min(112px,16cqw)]"}`}
            >
              {canBet ? <>You&rsquo;re ready.</> : "Almost ready."}
            </h1>
            <p className="t-lead max-w-[470px]">
              Pick a target, pick a floor, and let the price decide.
              {mark !== undefined && lv ? (
                <>
                  {" "}
                  Here&rsquo;s a fair first question: {symbol} is at{" "}
                  <span className="num">{fmtPrice(mark, live.tick)}</span> — will it touch <span className="num">{level(lv.upper)}</span>{" "}
                  before <span className="num">{level(lv.lower)}</span>?
                </>
              ) : (
                " Your first question appears here as soon as live prices load."
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-[22px]">
            <Link
              href="/markets"
              className="btn bg-glass-2 px-6 py-[13px] text-[15px] leading-[18px] text-ink shadow-[inset_0_0_0_1px_var(--c-ink-a2)] backdrop-blur-md hover:bg-glass"
            >
              Explore markets <ArrowRight size={15} />
            </Link>
            <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2">
              {base.markets.length
                ? `${base.markets.filter((m) => m.status === "active").length} Live markets · ${symbols.slice(0, 3).join(", ")}`
                : ""}
            </span>
          </div>
        </div>

        <section
          aria-label="Setup checklist"
          className="order-3 self-stretch rounded-card border border-line bg-glass px-[18px] pb-2.5 pt-4 backdrop-blur-xl lg:order-none lg:col-start-1 lg:row-start-2 lg:max-w-[420px] lg:self-start xl:w-[308px] xl:max-w-none xl:shrink-0"
        >
          <div className="flex items-center justify-between pb-1.5">
            <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2">
              {doneCount === 4
                ? "Setup complete"
                : canBet
                  ? "Ready to bet"
                  : "Setup"}
            </span>
            <span className="text-[12px] leading-[15px] tabular-nums text-ink-3">
              {doneCount} / 4
            </span>
          </div>
          <ul>
            {items.map((it) => (
              <CheckItem
                key={it.title}
                state={it.state}
                title={it.title}
                desc={it.desc}
              />
            ))}
          </ul>
        </section>

        {/* Phones: the suggested bet (the next action) comes before the checklist. */}
        <div className="order-2 flex flex-col lg:order-none lg:col-start-2 lg:row-span-2 lg:row-start-1 xl:w-[380px] xl:shrink-0">
          <div className="flex flex-col gap-[14px]">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2">
                Suggested first bet
              </span>
              <button
                type="button"
                onClick={() => setPick((p) => p + 1)}
                className="rounded-sm text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2 hover:text-ink"
              >
                Show another
              </button>
            </div>
            <BetCard as="section" className="relative z-10">
              <BetCardHead
                symbol={symbol}
                price={mark !== undefined ? fmtPrice(mark, live.tick) : DASH}
              />
              <BetCardBody>
                <BetQuestion
                  eyebrow={`Will ${symbol} hit`}
                  target={lv ? level(lv.upper) : DASH}
                  floor={lv ? level(lv.lower) : DASH}
                />
                {lv && mark !== undefined ? (
                  <RangeTrack
                    floor={lv.lower}
                    target={lv.upper}
                    now={mark}
                    floorLabel={`${level(lv.lower)}  ${pctSigned((lv.lower - mark) / mark)}`}
                    nowLabel={`now ${fmtPrice(mark, live.tick)}`}
                    targetLabel={`${pctSigned((lv.upper - mark) / mark)}  ${level(lv.upper)}`}
                  />
                ) : (
                  <span className="h-9" />
                )}
                <StatRow>
                  <Stat
                    label="Chance"
                    figure="serif"
                    value={
                      q ? pct(q.chance) : <PendingValue status={live.quoteStatus} width={56} />
                    }
                  />
                  <Stat label="Stake" value={usdShort(EXAMPLE_STAKE)} />
                  <Stat
                    label="If right"
                    value={
                      q ? usd(q.outcomes.getBackIfTarget) : <PendingValue status={live.quoteStatus} width={56} />
                    }
                    tone="up"
                  />
                  <Stat
                    label="If wrong"
                    value={
                      q ? (
                        `−${usd(Math.max(0, EXAMPLE_STAKE - q.outcomes.getBackIfStop))}`
                      ) : (
                        <PendingValue status={live.quoteStatus} width={56} />
                      )
                    }
                    tone="down"
                  />
                </StatRow>
                <Link href={href} className={buttonClass({ block: true })}>
                  <span>
                    <Nums>
                      Bet {usdShort(EXAMPLE_STAKE)} on {lv ? level(lv.upper) : DASH} first
                    </Nums>
                  </span>
                </Link>
                <div className="flex items-center justify-between gap-3">
                  {q && lv ? (
                    <WhyChanceTrigger
                      symbol={symbol}
                      direction="up"
                      upper={lv.upper}
                      lower={lv.lower}
                      stake={EXAMPLE_STAKE}
                      chance={q.chance}
                      quote={q}
                      onUsePrices={(levels) => setTried({ symbol, levels })}
                    />
                  ) : live.quoteStatus === "retrying" ? (
                    <QuoteNotice status="retrying" />
                  ) : (
                    <span className="h-11" />
                  )}
                </div>
              </BetCardBody>
            </BetCard>
          </div>
          {/* Attached to the card's foot, as design.pen draws it. */}
          <p className="-mt-3 hidden items-center gap-[14px] rounded-b-field border border-t-0 border-line bg-glass px-3 pb-2 pt-4 text-[13px] leading-4 text-ink-2 backdrop-blur-md lg:flex">
            <span className="flex items-center gap-[7px]">
              <Keycap className="!text-ink">↵</Keycap> Place this bet
            </span>
            <span className="flex items-center gap-[7px]">
              <Keycap className="!text-ink">S</Keycap> Show another
            </span>
            <span className="flex items-center gap-[7px]">
              <Keycap className="!text-ink">/</Keycap> Search
            </span>
          </p>
        </div>
      </main>

      {/* Live chart band: desktop sits behind the right column (440 → 840 of 900), phones in flow. */}
      <div
        ref={bandRef}
        className="relative mx-5 mt-8 h-[260px] lg:mx-14 lg:h-[300px] xl:absolute xl:inset-x-14 xl:bottom-[100px] xl:top-[440px] xl:m-0 xl:h-auto"
        aria-label={`${symbol} price, last 7 days`}
        role="img"
      >
        {ready && lv && mark !== undefined ? (
          <>
            <PriceLine
              className="absolute inset-0"
              values={live.closes}
              lo={r.lo}
              hi={r.hi}
              nowAt={nowAt}
              width={band.w}
              height={band.h}
              lineWidth={1.75}
            />
            <span
              className="level-handle absolute left-0 -translate-y-1/2 !shadow-none"
              data-level="target"
              style={{ top: yT }}
            >
              <GripHorizontal size={14} />
              {`Target  ${fmtPrice(lv.upper, live.tick)}  ${pctSigned((lv.upper - mark) / mark)}`}
            </span>
            <span
              className="level-handle absolute left-0 -translate-y-1/2 !shadow-none"
              data-level="floor"
              style={{ top: yF }}
            >
              <GripHorizontal size={14} />
              {`Floor  ${fmtPrice(lv.lower, live.tick)}  ${pctSigned((lv.lower - mark) / mark)}`}
            </span>
            <span
              className="absolute hidden sm:block"
              style={{ left: Math.max(0, band.w * nowAt - 169), top: yN + 27 }}
            >
              <LiveChip>
                {symbol} {fmtPrice(mark, live.tick)} · live price
              </LiveChip>
            </span>
          </>
        ) : null}
      </div>

      <footer className="relative z-10 mt-auto flex flex-col gap-4 px-5 pb-8 pt-8 lg:flex-row lg:items-center lg:justify-between lg:px-14 lg:pb-[30px]">
        <p className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2">
          Fig. 1 — {symbol}, Phoenix mark price, 1H, last 7 days
          {lastT ? ` · As of ${utcDay(lastT)}, ${utcTime(lastT)}` : ""}
        </p>
        <nav
          aria-label="FAQ"
          className="flex flex-wrap items-center gap-[18px]"
        >
          <span className="text-[12px] leading-[15px] text-ink-2">FAQ</span>
          {[
            ["How is the chance set?", "/faq#chance"],
            ["What if neither level is hit?", "/faq#how-long"],
            ["How do I withdraw?", "/faq#withdraw"],
          ].map(([label, to]) => (
            <Link
              key={to}
              href={to ?? "/faq"}
              className="flex items-center gap-1 text-[13px] leading-4 text-ink-2 hover:text-ink"
            >
              {label} <ArrowUpRight size={12} className="text-ink-3" />
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
