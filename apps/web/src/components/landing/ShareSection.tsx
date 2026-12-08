"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { MarketSummary, Quote } from "@/lib/api/types";
import { level, pct, price } from "@/lib/format";
import { chance as geoChance, type Levels } from "@/lib/levels";
import { outcomeCopy, outcomeLine } from "@/lib/outcomes";
import { Art } from "../ui/Art";
import { Logo } from "../ui/Logo";
import { FeedDot, type Feed } from "./feed";
import { LinkIcon, MousePointerClick, Share2 } from "./icons";
import { RevealSection, Rv } from "./motion";
import { SectionHeader, Soft } from "./SectionHeader";

/**
 * 01 Home — Share Any Bet (fVC2p / dark igDvV): paper band. The 820 × 500 share card (OG art,
 * logo, live chip, glass plate with the question and live stats) beside three numbered steps.
 */
export function ShareSection({
  sol,
  levels,
  quote,
  other,
  feed = "live",
}: {
  sol: MarketSummary | undefined;
  levels: Levels | undefined;
  quote: Quote | undefined;
  other: Quote | undefined;
  feed?: Feed;
}) {
  const mark = sol?.mark;
  const U = levels ? level(levels.upper) : "—";
  const L = levels ? level(levels.lower) : "—";
  const href = levels ? `/m/SOL?u=${levels.upper}&l=${levels.lower}&s=10` : "/m/SOL";
  // Chances at the live mark shown on the card (engine formula), like every other figure on the page.
  const up = mark && levels ? geoChance(mark, levels, "up") : (quote?.chance ?? Number.NaN);
  const down = mark && levels ? geoChance(mark, levels, "down") : (other?.chance ?? Number.NaN);
  const c = quote ? outcomeCopy(10, quote.outcomes) : null;
  const stats: [string, string, string, string | null][] = [
    ["Chance", quote && Number.isFinite(up) ? pct(up) : "—", "text-up", null],
    ["Stake", "$10", "text-ink", null],
    ["If right", c ? c.right : "—", "text-up", c ? `get back ${c.backRight}` : null],
    ["If wrong", c ? c.wrong : "—", "text-down", c ? `get back ${c.backWrong}` : null],
  ];

  return (
    <RevealSection id="share" aria-labelledby="share-title" className="band-paper scroll-mt-16">
      <div className="page flex flex-col gap-12 py-[72px] md:gap-14 md:py-[128px]">
        <SectionHeader
          id="share-title"
          mono
          eyebrow="Share any bet"
          title={
            <>
              <span className="block">Every call is a link</span>
              <Soft>anyone can take.</Soft>
            </>
          }
          intro="Share any bet as a link. It opens with the live chance, and anyone can take the same bet — or the other side — in one signature."
        />

        <div className="flex flex-col gap-12 lg:flex-row lg:items-center lg:gap-14">
          <Rv
            i={3}
            className="relative flex min-h-[440px] w-full flex-col justify-between gap-8 overflow-hidden rounded-[18px] border border-line-2 p-6 shadow-share md:h-[500px] md:p-9 lg:w-[820px] lg:shrink-0"
          >
            <Art name="share" className="absolute inset-0 size-full" />
            <div className="relative flex items-center justify-between gap-3">
              <Logo href={null} />
              <span className="num inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-glass px-3 py-1.5 text-[12px] leading-[15px] text-ink-2">
                <FeedDot feed={feed} />
                {mark ? `SOL ${price(mark, sol?.tick)}` : "SOL"}
                <span className="max-sm:hidden">
                  {" "}
                  · {mark ? (feed === "stale" ? "last price" : "live price") : feed === "offline" ? "retrying" : "connecting"}
                </span>
              </span>
            </div>
            <div className="relative flex flex-col gap-[22px] rounded-[14px] border border-line bg-glass px-6 py-6 backdrop-blur-[8px] md:px-[30px] md:py-7">
              <p className="flex flex-wrap items-end gap-x-3.5 font-serif text-[40px] leading-[44px] tracking-[-0.03em] text-ink sm:text-[56px] sm:leading-[60px] md:text-[72px] md:leading-[72px]">
                <span>{levels ? U : "Target"}</span>
                <span className="before-word">before</span>
                <span>{levels ? L : "floor"}?</span>
              </p>
              <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-9">
                  {stats.map(([k, v, tone, sub]) => (
                    <div key={k} className="flex flex-col gap-1.5">
                      <dt className="text-[12px] font-medium leading-[15px] text-ink-2">{k}</dt>
                      <dd className={`num text-[22px] leading-[27px] ${tone}`}>{v}</dd>
                      {sub ? <dd className="num -mt-1 text-[12px] leading-[15px] text-ink-3">{sub}</dd> : null}
                    </div>
                  ))}
                </dl>
                <Link href={href} className="btn btn-primary shrink-0 self-start sm:self-auto">
                  Take this bet
                </Link>
              </div>
            </div>
          </Rv>

          <ol className="flex min-w-0 flex-1 flex-col">
            <ShareStep i={0} icon={<Share2 size={16} />} n="01 / 03" title="Tap Share on any bet">
              We render this card from your two prices and the live Phoenix mark — no screenshots, numbers always current.
            </ShareStep>
            <ShareStep i={1} icon={<LinkIcon size={16} />} n="02 / 03" title="Post the link">
              Paste it on X, Telegram or anywhere else. It previews with the live question and opens the bet page with live numbers.
            </ShareStep>
            <ShareStep i={2} icon={<MousePointerClick size={16} />} n="03 / 03" title="Friends bet from the link" last>
              One signature takes the same call — or the other side
              {levels && other ? (
                <>
                  : {L} before {U} at {pct(Number.isFinite(down) ? down : other.chance)}, $10: {outcomeLine(10, other.outcomes)}.
                </>
              ) : (
                ", at its own live chance."
              )}
            </ShareStep>
          </ol>
        </div>
      </div>
    </RevealSection>
  );
}

function ShareStep({
  i,
  icon,
  n,
  title,
  children,
  last = false,
}: {
  i: number;
  icon: ReactNode;
  n: string;
  title: string;
  children: ReactNode;
  last?: boolean;
}) {
  return (
    <Rv as="li" i={4 + i} className={`flex gap-5 py-[26px] ${last ? "" : "border-b border-line"}`}>
      <span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line-2 text-ink">
        {icon}
      </span>
      <span className="flex flex-col gap-1.5">
        <span className="text-[12px] leading-[15px] text-ink-3">{n}</span>
        <span className="font-serif text-[24px] leading-[30px] tracking-[-0.4px] text-ink">{title}</span>
        <span className="text-[14px] leading-[22px] text-ink-2">{children}</span>
      </span>
    </Rv>
  );
}
