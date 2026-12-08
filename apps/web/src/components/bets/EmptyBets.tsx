"use client";

import Link from "next/link";
import { useState } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, price, usd } from "@/lib/format";
import { useMarkets } from "@/lib/hooks/use-markets";
import { useQuote } from "@/lib/hooks/use-quote";
import { useResolvedTheme } from "@/lib/hooks/use-theme";
import { chance, headlineLevels } from "@/lib/levels";
import { outcomeCopy } from "@/lib/outcomes";
import { ConnectButton } from "../chrome/ConnectButton";
import { History } from "../ui/icons";
import { AmountsLoading, BetQuestionText } from "./bits";
import { Nums } from "../ui/Nums";
import { EmptyArt } from "./EmptyArt";
import { CheckCheck, Coins, MoveVertical, Percent } from "./icons";
import { SuggestionCards, suggestHref } from "./SuggestionCards";
import { WhyChanceTrigger } from "../why/WhyChanceTrigger";

/**
 * 14 App — Empty My Bets (yhjCG / dark jTUMI) and M10 Empty (xzpTQ): the sphere-on-a-line artwork,
 * "No calls yet. Make one before the move.", live suggestions and the four-step strip.
 */
export function EmptyBets({ connected, balance, demo = false }: { connected: boolean; balance: number | null; demo?: boolean }) {
  // Loaded once; retried every 5 s while Phoenix refuses (rate limits), so the suggestions never stay skeletons.
  const [retry, setRetry] = useState(false);
  const markets = useMarkets(retry ? 5_000 : 0);
  const failed = markets.error !== undefined && !markets.data;
  if (failed !== retry) setRetry(failed);
  const list = markets.data?.markets ?? [];
  const sol = list.find((m) => m.symbol === "SOL") ?? list[0] ?? null;
  const picks = ["SOL", "BTC", "ETH"].map((s) => list.find((m) => m.symbol === s)).filter((m): m is MarketSummary => m !== undefined);
  const q = useQuote(sol ? { symbol: sol.symbol, direction: "up", ...headlineLevels(sol.mark), stake: 10 } : null);
  const dark = useResolvedTheme() === "dark";

  return (
    <div className="page flex flex-col gap-[22px] pb-6 pt-[max(24px,env(safe-area-inset-top))] md:gap-12 md:pb-20 md:pt-12">
      {/* M10 (phones) */}
      <header className="flex items-end justify-between md:hidden">
        <div className="flex flex-col gap-1">
          <p className="text-[14px] leading-[17px] text-ink-3">0 open · 0 settled</p>
          <h1 className="font-display text-[36px] leading-[1.05] tracking-[-1.1px] text-ink">My bets</h1>
        </div>
        <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)]">
          <History size={18} />
        </span>
      </header>
      <div className="h-[200px] overflow-hidden rounded-[16px] border border-line md:hidden">
        <EmptyArt variant="small" className="size-full" />
      </div>
      <div className="flex flex-col gap-2 md:hidden">
        <h2 className="font-display text-[32px] leading-[1.2] tracking-[-0.4px] text-ink">No open bets</h2>
        <p className="text-[15px] leading-[1.5] text-ink-2">
          {connected
            ? "Pick a target and a floor. If the price hits your target first, you win."
            : "Connect a wallet to see your bets here. You can price any bet without one."}
        </p>
      </div>
      {sol ? <TryThisOne market={sol} quote={q.data} /> : <div className="h-[177px] animate-pulse rounded-[14px] bg-ink-a1 md:hidden" />}
      {/* Secondary: "Bet $10" in the card above stays the one primary action (M10). */}
      {!connected ? <ConnectButton className="md:hidden" look="paper" label="Connect wallet" /> : null}

      {/* 14 (desktop) */}
      <section aria-labelledby="empty-title" className="hidden items-center gap-14 md:flex">
        <div className="relative aspect-[700/470] w-[52.7%] shrink-0 overflow-hidden rounded-[14px] border border-line">
          <EmptyArt variant="hero" className="absolute inset-0 size-full" priority />
          <span className="absolute left-[79.7%] top-[10.9%] text-[12px] leading-[15px] text-up-text">target · above</span>
          {/* Dark art draws today's line at 49.4 %: the label sits just above it instead of being struck through. */}
          <span className="absolute left-[56.9%] text-[12px] leading-[15px] text-ink-2" style={{ top: dark ? "calc(49.4% - 21px)" : "47.2%" }}>
            today&apos;s price
          </span>
          <span className="absolute left-[79.7%] top-[86%] text-[12px] leading-[15px] text-down-text">floor · below</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-[18px]">
          <p className="t-label">My bets · Nothing open</p>
          <h1 id="empty-title" className="font-display text-[44px] leading-[1.05] tracking-[-0.9px] text-ink">
            No open bets
          </h1>
          <p className="max-w-[520px] text-[16px] leading-[1.55] text-ink-2">
            {connected
              ? "Pick a target and a floor. If the price hits your target first, you win."
              : "Connect a wallet to see your bets here. You can already price any bet without one."}
          </p>
          <dl className="flex flex-wrap gap-x-7 gap-y-3 border-y border-line py-3.5">
            <Ready label={demo ? "Demo balance" : "Balance"} value={balance != null ? `${usd(balance)} ready` : connected ? "—" : "not connected"} />
            <Ready label="Open bets" value="none yet" />
            <Ready label="Most you can lose" value="your stake" />
          </dl>
          <div className="flex flex-wrap items-center gap-[18px] pt-1.5">
            <Link href="/markets" className="btn btn-primary px-[26px] py-[14px] text-[15px] leading-[18px]">
              Browse markets
            </Link>
            {connected ? (
              <span className="text-[14px] leading-[17px] text-ink-3">or start with a suggestion below</span>
            ) : (
              <ConnectButton look="link" label="Connect wallet" />
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="suggest-title" className="hidden flex-col gap-4 md:flex">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="suggest-title" className="font-display text-[24px] leading-[24px] tracking-[-0.5px] text-ink">
            Start with one of these
          </h2>
          <p className="text-[12px] leading-[15px] text-ink-3">
            <Nums>Live price · last 48h · $10 stake shown</Nums>
          </p>
        </div>
        {picks.length ? (
          <SuggestionCards markets={picks} shared={sol && q.data ? { [sol.symbol]: q.data } : sol ? { [sol.symbol]: undefined } : {}} />
        ) : (
          <div className="grid grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[231px] animate-pulse rounded-[12px] bg-ink-a1" />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="how-title" className="hidden flex-col gap-3.5 md:flex">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="how-title" className="font-display text-[22px] leading-[22px] tracking-[-0.3px] text-ink">
            How it works
          </h2>
          {sol ? (
            <p className="text-[12px] leading-[15px] text-ink-3">
              <Nums>
                example: {sol.symbol} {level(q.data?.upper ?? headlineLevels(sol.mark).upper)} before {level(q.data?.lower ?? headlineLevels(sol.mark).lower)}, $10 stake
              </Nums>
            </p>
          ) : null}
        </div>
        <ol className="grid grid-cols-2 overflow-hidden rounded-[12px] border border-line bg-card lg:grid-cols-4">
          {steps(sol, q.data ?? null).map((s, i) => (
            <li key={s.title} className={`flex items-center gap-3.5 px-[22px] py-[18px] ${i % 2 ? "border-l border-line" : ""} ${i === 2 ? "border-t border-line lg:border-l lg:border-t-0" : ""} ${i === 3 ? "border-t lg:border-t-0" : ""}`}>
              <span aria-hidden="true" className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-canvas text-ink-2">
                {s.icon}
              </span>
              <span className="flex min-w-0 flex-col gap-[3px]">
                <span className="whitespace-pre text-[14px] font-medium leading-[17px] text-ink">
                  {i + 1}
                  {"  "}
                  {s.title}
                </span>
                <span className={`truncate text-[12px] leading-[15px] text-ink-3 ${i === 1 ? "font-mono" : ""}`}>{i === 1 ? s.detail : <Nums>{s.detail}</Nums>}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/**
 * The four steps, worked on the same live SOL quote the first suggestion card shows (its mark, levels
 * and chance), so "3.83 ÷ 12.00 = 31.9%" always matches the card's "31.9% chance".
 */
function steps(m: MarketSummary | null, q: Quote | null) {
  const num = (x: number) => x.toFixed(2);
  if (!m || !q) {
    return [
      { icon: <MoveVertical size={15} />, title: "Two prices", detail: "one above today's price, one below" },
      { icon: <Percent size={15} />, title: "One chance", detail: "from the distance to each price" },
      { icon: <Coins size={15} />, title: "Stake", detail: "$10 in · most you can lose" },
      { icon: <CheckCheck size={15} />, title: "First touch settles", detail: "paid automatically, nothing to claim" },
    ];
  }
  return [
    { icon: <MoveVertical size={15} />, title: "Two prices", detail: `${level(q.upper)} above, ${level(q.lower)} below today's ${price(q.mark, m.tick)}` },
    { icon: <Percent size={15} />, title: "One chance", detail: `${num(q.mark - q.lower)} ÷ ${num(q.upper - q.lower)} = ${pct(q.chance)}` },
    {
      icon: <Coins size={15} />,
      title: "Stake",
      detail: `If right ${outcomeCopy(10, q.outcomes).right} · If wrong ${outcomeCopy(10, q.outcomes).wrong}`,
    },
    { icon: <CheckCheck size={15} />, title: "First touch settles", detail: "paid automatically, nothing to claim" },
  ];
}

function Ready({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[12px] leading-[15px] text-ink-3">{label}</dt>
      <dd className="text-[13px] leading-4 text-ink">
        <Nums>{value}</Nums>
      </dd>
    </div>
  );
}

/** M10 "Try this one" suggested bet card (O3ddvv). */
function TryThisOne({ market, quote }: { market: MarketSummary; quote: Quote | undefined }) {
  const l = headlineLevels(market.mark);
  const p = chance(market.mark, l, "up");
  const out = quote?.outcomes;
  return (
    <article className="flex flex-col gap-3.5 rounded-[14px] border border-line bg-card p-[18px] md:hidden">
      <div className="flex items-center justify-between">
        <span className="text-[12px] leading-[15px] text-ink-3">Try this one</span>
        <span className="text-[12px] leading-[15px] text-up-text">
          {market.symbol} <span className="num">{price(quote?.mark ?? market.mark, market.tick)}</span> · live
        </span>
      </div>
      <BetQuestionText bet={{ direction: "up", upper: l.upper, lower: l.lower }} size={30} tracking={-0.4} gap={8} lineHeight={1} tinted />
      <p className="flex flex-wrap items-center gap-x-2 text-[13px] leading-4">
        <WhyChanceTrigger symbol={market.symbol} direction="up" upper={l.upper} lower={l.lower} stake={10} chance={p} quote={quote} ctaHref={suggestHref(market)} ctaLabel="Bet $10">
          {(open) => (
            <button type="button" aria-haspopup="dialog" onClick={open} className="num text-ink underline decoration-ink-3 decoration-dotted underline-offset-[3px]">
              {pct(quote?.chance ?? p)}
              <span className="sr-only">. Why?</span>
            </button>
          )}
        </WhyChanceTrigger>
        <span className="text-ink-3">·</span>
        {out ? (
          <>
            <span className="text-up-text">
              If right <span className="num">{outcomeCopy(10, out).right}</span>
            </span>
            <span className="text-[12px] text-down-text">
              · If wrong <span className="num">{outcomeCopy(10, out).wrong}</span>
            </span>
          </>
        ) : (
          <AmountsLoading />
        )}
      </p>
      <Link href={suggestHref(market)} className="btn btn-primary w-full">
        <span>
          Bet <span className="num">$10</span>
        </span>
      </Link>
    </article>
  );
}

