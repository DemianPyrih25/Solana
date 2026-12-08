"use client";

import Link from "next/link";
import type { MarketSummary } from "@/lib/api/types";
import { level, pct, price } from "@/lib/format";
import { chance, type Levels } from "@/lib/levels";
import { outcomeCopy, outcomeLine } from "@/lib/outcomes";
import { Art } from "../ui/Art";
import { Grain } from "../ui/Grain";
import { TextArrow } from "../ui/icons";
import { betHref } from "./FeaturedMarket";
import { Pending } from "./charts";
import { rungLevels } from "./market-utils";
import s from "./markets.module.css";
import { useQuestionLevels } from "./use-anchors";
import { useTenDollarQuote } from "./use-shared-quote";

/** Dark twin of the ladder slot (inyRX): a level field with its line, not the light picture. */
const LADDER_DARK = {
  u_light: "#1F1F1D",
  u_shade: "#141413",
  u_ink: "#EDECE8",
  u_up: "#8DB89A",
  u_down: "#E0937A",
  u_target: 0.72,
  u_floor: 0.3,
  u_start: 0,
  u_now: 0.72,
  u_grain: 0.05,
  u_speed: 0.8,
  u_showLine: 1,
} as const;

/**
 * Odds Aside (b7pxB4), 320 wide, gap 16: the How Odds Work card (176 px art, then padding
 * 20/22/22/22, gap 14: label, Newsreader 23 title, 13 px text, the mono formula block, three
 * "Try other levels" rows with what $10 gets back if right, the guide link) and the fees note.
 */
export function OddsAside({ market }: { market: MarketSummary }) {
  const { anchorOf, headlineOf } = useQuestionLevels();
  const h = headlineOf(market);
  const t = market.tick;
  const a = h.upper - market.mark;
  const b = market.mark - h.lower;
  const num = (v: number) => price(v, t);
  return (
    <aside aria-labelledby="odds-title" className="grid w-full items-start gap-4 md:grid-cols-2 xl:flex xl:w-[320px] xl:shrink-0 xl:flex-col">
      <div className="overflow-hidden rounded-card border border-line bg-card">
        <div className="relative h-[176px] w-full overflow-hidden">
          <Art name="ladder" small className={`${s.artLight} h-full w-full object-cover`} />
          <div className={`${s.artDark} absolute inset-0`}>
            <Grain shader="field" light={LADDER_DARK} dark={LADDER_DARK} className="h-full w-full" />
          </div>
        </div>
        <div className="flex flex-col gap-3.5 px-[22px] pb-[22px] pt-5">
          <p className="t-label">How odds work</p>
          <h2 id="odds-title" className="font-display text-[23px] leading-[1.12] tracking-[-0.5px] text-ink">
            Move a level, and the odds move with it.
          </h2>
          <p className="text-[13px] leading-[1.5] text-ink-2">
            Chance is the distance to your floor, divided by the distance between both levels. No order book of bettors — Phoenix&rsquo;s mark price settles it.
          </p>
          <dl className="flex flex-col gap-2.5 rounded-[10px] bg-ink-a1 px-3.5 py-3 font-mono text-[12px] leading-4">
            <div className="flex flex-col gap-0.5">
              <dt className="whitespace-pre text-ink-3">a  target − price</dt>
              <dd className="text-up-text">
                {level(h.upper)} − {num(market.mark)} = {num(a)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="whitespace-pre text-ink-3">b  price − floor</dt>
              <dd className="text-down-text">
                {num(market.mark)} − {level(h.lower)} = {num(b)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="whitespace-pre text-ink-3">chance  b ÷ (a+b)</dt>
              <dd className="text-ink">{pct(b / (a + b))}</dd>
            </div>
          </dl>
          <div>
            {/* Columns line up with the rungs below: levels · chance · If right · If wrong. */}
            <p className="t-label flex items-end gap-2.5 pb-1.5">
              <span className="min-w-0 flex-1">
                Other levels · <span className="num">$10</span>
              </span>
              <span className="w-14 shrink-0 whitespace-nowrap text-right">If right</span>
              <span className="w-14 shrink-0 whitespace-nowrap text-right">If wrong</span>
            </p>
            <ul>
              {rungLevels(market.mark, anchorOf(market)).map((l) => (
                <Rung key={`${l.upper}/${l.lower}`} market={market} levels={l} active={l.upper === h.upper && l.lower === h.lower} />
              ))}
            </ul>
          </div>
          <Link href="/intro" className="inline-flex items-center gap-1.5 self-start text-[13px] font-medium leading-4 text-ink hover:underline">
            How it works <TextArrow />
          </Link>
        </div>
      </div>
      <div className="flex flex-col gap-1.5 px-1" id="fees">
        <p className="t-label">Fees, separately</p>
        {/* The mockup's point (fees never touch the chance), worded for live engine payouts, which
            already take off Phoenix's fees: the amounts are net, the chance is not. */}
        <p className="text-[13px] leading-[1.5] text-ink-3">
          Fees never change the chance. The <span className="num">$10</span> amounts above already take off Phoenix trading fees and estimated funding; the Solana network fee is shown on the ticket.
        </p>
      </div>
    </aside>
  );
}

function Rung({ market, levels, active }: { market: MarketSummary; levels: Levels; active: boolean }) {
  const o = useTenDollarQuote(market.symbol, levels)?.outcomes;
  const c = o ? outcomeCopy(10, o) : null;
  return (
    <li className="border-t border-line">
      <Link
        href={betHref(market.symbol, levels)}
        className="num group flex items-center gap-2.5 py-[9px] text-[12px] leading-[15px]"
        aria-label={`${level(levels.upper)} before ${level(levels.lower)}: ${pct(chance(market.mark, levels, "up"))} chance${o ? `. $10: ${outcomeLine(10, o)}, ${outcomeCopy(10, o).back}` : ""}`}
      >
        <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${active ? "bg-ink" : "bg-line-2"}`} />
        <span className={`min-w-0 flex-1 group-hover:text-ink ${active ? "text-ink" : "text-ink-2"}`}>
          {level(levels.upper)} / {level(levels.lower)}
        </span>
        <span className="text-ink-3">{pct(chance(market.mark, levels, "up"))}</span>
        <span className={`w-14 shrink-0 text-right ${active ? "text-up-text" : "text-ink-2"}`} title={c ? c.back : undefined}>
          {c ? c.right : <Pending width={40} />}
        </span>
        <span className={`w-14 shrink-0 text-right ${active ? "text-down-text" : "text-ink-3"}`} title={c ? c.back : undefined}>
          {c ? c.wrong : <Pending width={36} />}
        </span>
      </Link>
    </li>
  );
}
