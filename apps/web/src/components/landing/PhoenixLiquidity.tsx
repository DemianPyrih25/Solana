"use client";

import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, price, usd } from "@/lib/format";
import type { Levels } from "@/lib/levels";
import { Grain } from "../ui/Grain";
import { RevealSection, Rv } from "./motion";
import { SectionHeader, Soft } from "./SectionHeader";

const FACTS = [
  ["01", "A real order book", "Each bet is built as a real order on Phoenix’s SOL, ETH or BTC perp market, filled against live bids and asks. Real bets are off for now; the demo uses the same live prices."],
  ["02", "Loss capped at your stake", "Each bet is its own isolated position. Its margin is your stake, so $10 in means at most $10 lost."],
  ["03", "Settled by the mark price", "Target and floor are checked against Phoenix’s mark price. Whichever is touched first closes the bet."],
] as const;

/**
 * 01 Home — Phoenix Liquidity (AWBuo / dark o0qvwz): canvas, hairline below. Header, the 1328 ×
 * 420 order-book depth field with live labels (mark, the $10 bet's notional and both exits), and
 * three facts between hairlines.
 */
export function PhoenixLiquidity({ sol, levels, quote }: { sol: MarketSummary | undefined; levels: Levels | undefined; quote: Quote | undefined }) {
  const mark = sol?.mark;
  return (
    <RevealSection aria-labelledby="liquidity-title" className="border-b border-line">
      <div className="page flex flex-col gap-12 py-[72px] md:gap-14 md:py-[128px]">
        <SectionHeader
          id="liquidity-title"
          eyebrow="Under the hood"
          title={
            <>
              <span className="block">Built on Phoenix</span>
              <Soft>liquidity.</Soft>
            </>
          }
          intro="Before asks the question. Phoenix, Solana’s on-chain order book, supplies the market behind every answer."
        />

        <Rv i={3}>
          <Grain fill="home.depthVisual" className="h-[300px] w-full rounded-[10px] outline outline-1 -outline-offset-1 outline-line md:h-[420px]">
            <span className="absolute left-7 top-[26px] font-mono text-[12px] leading-[15px] text-up-text">Bids</span>
            <span className="absolute right-7 top-[26px] font-mono text-[12px] leading-[15px] text-down-text">Asks</span>
            <span className="absolute left-1/2 top-[26px] ml-[22px] hidden font-mono text-[12px] leading-[15px] text-ink sm:block">
              Mark {mark ? price(mark, sol?.tick) : "—"}
            </span>
            <span className="absolute left-7 right-7 top-14 flex items-center justify-between gap-4">
              <span className="inline-flex h-9 min-w-0 items-center gap-3.5 rounded-[18px] border border-line bg-card px-3.5 text-[12px] leading-[15px]">
                <span className="shrink-0 font-mono text-ink">Your $10 bet</span>
                <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-line" />
                <span className="num truncate text-ink-2">
                  isolated long
                  {quote ? ` · ${usd(quote.outcomes.notional)} notional` : (
                    <span aria-hidden="true" className="ml-1 inline-block h-2.5 w-[104px] animate-pulse rounded-full bg-ink-a1 align-middle" />
                  )}
                  {levels ? ` · TP ${level(levels.upper)} · SL ${level(levels.lower)}` : ""}
                </span>
              </span>
              <span className="hidden shrink-0 font-mono text-[12px] leading-[15px] text-ink-2 lg:block">SOL-PERP · Phoenix</span>
            </span>
          </Grain>
        </Rv>

        <div className="grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-0">
          {FACTS.map(([n, title, body], i) => (
            <Rv
              key={n}
              i={4 + i}
              className={`flex flex-col gap-3 py-1 ${i === 0 ? "md:pr-8" : i === 2 ? "md:border-l md:border-line md:pl-8" : "md:border-l md:border-line md:px-8"}`}
            >
              <span className="text-[12px] leading-[15px] text-ink-3">{n}</span>
              <h3 className="font-serif text-[26px] leading-[30px] text-ink">{title}</h3>
              <p className="text-[15px] leading-[23px] text-ink-2">{body}</p>
            </Rv>
          ))}
        </div>
      </div>
    </RevealSection>
  );
}
