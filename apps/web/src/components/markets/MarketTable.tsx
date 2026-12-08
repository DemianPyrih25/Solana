"use client";

import { Shimmer } from "@/components/skeleton/Skeletons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { MarketSummary } from "@/lib/api/types";
import { level, pct, pctSigned, price } from "@/lib/format";
import { chance, type Levels } from "@/lib/levels";
import { ArrowDownUp, Check, ChevronDown, Search } from "../ui/icons";
import { OutcomeLine } from "../ui/Outcome";
import { Pending, RowSpark } from "./charts";
import { betHref } from "./FeaturedMarket";
import { FILTERS, SORTS, changeTone, liveCloses, questionRows, type FilterId, type PairKind, type SortId } from "./market-utils";
import s from "./markets.module.css";
import { useQuestionLevels } from "./use-anchors";
import { useTenDollarQuote } from "./use-shared-quote";

/** Filter Row (fZgE9): segmented tabs · spacer · search (280, ⌘K) · sort dropdown. */
export function FilterRow({
  filters,
  filter,
  onFilter,
  query,
  onQuery,
  sort,
  onSort,
}: {
  /** Tabs to show (tabs that wouldn't change the list are left out). */
  filters: readonly FilterId[];
  filter: FilterId;
  onFilter: (f: FilterId) => void;
  query: string;
  onQuery: (q: string) => void;
  sort: SortId;
  onSort: (s: SortId) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        e.stopPropagation();
        input.current?.focus();
        input.current?.select();
      }
    };
    // Capture phase: on /markets ⌘K filters this table instead of the header's search.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="segmented" role="group" aria-label="Filter markets">
        {FILTERS.filter((f) => filters.includes(f.id)).map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => onFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="flex flex-1 flex-wrap items-center justify-end gap-4">
        <label className="field h-[38px] w-[280px] max-w-full gap-2 pl-3 pr-2">
          <Search size={15} className="shrink-0 text-ink-3" />
          <span className="sr-only">Search markets or tickers</span>
          <input
            ref={input}
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                onQuery("");
              }
            }}
            placeholder="Search markets or tickers"
            className="!text-[13px] [&::-webkit-search-cancel-button]:hidden"
          />
          <kbd className="kbd !py-0.5 bg-canvas text-ink-2" aria-hidden="true">
            ⌘K
          </kbd>
        </label>
        <SortMenu sort={sort} onSort={onSort} />
      </div>
    </div>
  );
}

/**
 * The mockup's sort pill ("Sort  Closest to a level ⌄": card fill, r10, line-2) with its own
 * popover listbox in the same paper style, instead of the OS select menu. Keyboard: ↑/↓ move,
 * Enter/Space pick, Esc closes and returns focus to the pill.
 */
function SortMenu({ sort, onSort }: { sort: SortId; onSort: (s: SortId) => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = SORTS.find((x) => x.id === sort) ?? SORTS[0];

  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const show = () => {
    setActive(Math.max(0, SORTS.findIndex((x) => x.id === sort)));
    setOpen(true);
  };
  const pick = (i: number) => {
    const o = SORTS[i];
    if (o) onSort(o.id);
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        className="field h-[38px] cursor-pointer gap-2 px-3 text-[13px] leading-4"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={`Sort markets: ${current.label}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}
      >
        <ArrowDownUp size={14} className="shrink-0 text-ink-3" />
        <span className="text-ink-3">Sort</span>
        <span className="font-medium text-ink">{current.label}</span>
        <ChevronDown size={14} className={`shrink-0 text-ink-2 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <ul
          ref={list}
          id={`${id}-list`}
          role="listbox"
          tabIndex={-1}
          aria-label="Sort markets"
          aria-activedescendant={`${id}-o${active}`}
          className="absolute right-0 top-[calc(100%+6px)] z-30 flex min-w-full flex-col gap-0.5 rounded-[12px] border border-line-2 bg-card p-1.5 shadow-[var(--sh-popover)] outline-none"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => (a + 1) % SORTS.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a - 1 + SORTS.length) % SORTS.length);
            } else if (e.key === "Home" || e.key === "End") {
              e.preventDefault();
              setActive(e.key === "Home" ? 0 : SORTS.length - 1);
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              pick(active);
            } else if (e.key === "Escape" || e.key === "Tab") {
              if (e.key === "Escape") e.preventDefault();
              setOpen(false);
              if (e.key === "Escape") button.current?.focus();
            }
          }}
        >
          {SORTS.map((o, i) => (
            <li
              key={o.id}
              id={`${id}-o${i}`}
              role="option"
              aria-selected={o.id === sort}
              onPointerEnter={() => setActive(i)}
              onClick={() => pick(i)}
              className={`flex cursor-pointer items-center justify-between gap-6 whitespace-nowrap rounded-[8px] px-2.5 py-2 text-[13px] leading-4 ${
                i === active ? "bg-ink-a1 text-ink" : "text-ink-2"
              } ${o.id === sort ? "font-medium text-ink" : ""}`}
            >
              {o.label}
              <Check size={14} className={o.id === sort ? "text-ink" : "invisible"} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const HEAD = "t-label";

/**
 * Market Table (fufaQ): paper card (r14, line hairline, clipped), ink-a1 head (padding 12/20,
 * gap 20), ~64 px rows (padding 10/20) with a hairline on top. Columns: Market 228 · Last 48h 160
 * · 24h 64 · Other levels 172 · Chance · $10 stake 200 (right) · Bet 52, the slack to the right as
 * in the mockup. Uniform rows, as in the mockup. With the mockup's eight coins that is one row per
 * coin (its headline question, the closer pair as the "Other levels" pill). Phoenix lists three
 * today, so each coin also gets rows for its closer and wider questions (market-utils
 * questionRows): about the mockup's eight rows of real questions, level with the aside, instead of
 * three rows over an empty column. Questions are today's (anchors.ts); every chance opens "Why X%?".
 */
export function MarketTable({
  markets,
  live,
  loading,
  query,
  onClearQuery,
  openSymbols,
  onWhy,
}: {
  markets: readonly MarketSummary[];
  /** Every listed market (for the empty-search suggestions). */
  live: readonly MarketSummary[];
  loading: boolean;
  query: string;
  onClearQuery: () => void;
  openSymbols: ReadonlySet<string>;
  onWhy: (market: MarketSummary, levels: Levels) => void;
}) {
  const { anchorOf } = useQuestionLevels();
  const rows = useMemo(() => questionRows(markets, live.length <= 4, anchorOf), [markets, live.length, anchorOf]);
  return (
    <div className="min-w-0 flex-1 overflow-hidden rounded-card border border-line bg-card" role="table" aria-label="Markets: a question, its chance and what a $10 stake gets back">
      <div role="row" className="flex items-center gap-5 bg-ink-a1 px-5 py-3">
        <span role="columnheader" className={`${HEAD} min-w-[180px] flex-1 lg:w-[228px] lg:flex-none`}>
          Market
        </span>
        <span role="columnheader" className={`${HEAD} hidden w-[160px] shrink-0 sm:block`}>
          Last 48h
        </span>
        <span role="columnheader" className={`${HEAD} hidden w-16 shrink-0 sm:block`}>
          24h
        </span>
        <span role="columnheader" className={`${HEAD} hidden w-[172px] shrink-0 lg:block`}>
          Other levels
        </span>
        <span role="columnheader" className={`${HEAD} w-[200px] shrink-0 text-right`}>
          Chance · <span className="num">$10</span> stake
        </span>
        <span role="columnheader" className="w-[52px] shrink-0">
          <span className="sr-only">Bet</span>
        </span>
      </div>
      <div role="rowgroup" className={s.rows}>
        {rows.map((r) => (
          <MarketRow
            key={`${r.market.symbol}:${r.levels.upper}/${r.levels.lower}`}
            market={r.market}
            levels={r.levels}
            others={r.lead ? r.others.slice(0, 1) : []}
            open={r.lead && openSymbols.has(r.market.symbol)}
            lead={r.lead}
            kind={r.kind}
            onWhy={onWhy}
          />
        ))}
        {loading
          ? [0, 1, 2, 3, 4].map((i) => (
              <div key={i} role="row" className="flex items-center gap-5 border-t border-line px-5 py-2.5">
                <span role="cell" className="contents"><Shimmer className="h-11 w-full rounded-md" /></span>
              </div>
            ))
          : null}
        {!loading && markets.length === 0 ? (
          <div role="row" className="border-t border-line px-5 py-10">
            <div role="cell" className="mx-auto flex max-w-[520px] flex-col items-center gap-3 text-center">
              <p className="font-display text-[22px] leading-[1.2] tracking-[-0.4px] text-ink">
                {query ? <>No market matches &ldquo;{query}&rdquo;</> : "No markets in this view"}
              </p>
              {live.length > 0 ? (
                <p className="text-[14px] leading-[1.5] text-ink-2">
                  Phoenix lists {listWords(live.map((m) => m.symbol))} right now. New coins appear here as soon as Phoenix adds them.
                </p>
              ) : null}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {query ? (
                  <button type="button" className="btn btn-secondary btn-compact" onClick={onClearQuery}>
                    Clear search
                  </button>
                ) : null}
                {live.map((m) => (
                  <Link key={m.symbol} href={`/m/${m.symbol}`} className="chip !px-3 !py-[7px] !text-[13px]">
                    {m.symbol} <span className="num text-ink-3">{price(m.mark, m.tick)}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** "SOL, BTC and ETH". */
function listWords(xs: readonly string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function MarketRow({
  market,
  levels,
  others,
  open,
  lead = true,
  kind = "headline",
  onWhy,
}: {
  market: MarketSummary;
  levels: Levels;
  others: readonly Levels[];
  open: boolean;
  /** First row of its coin: the ticker, price, 48h chart and 24h move. Follow-up rows of the same coin show only their question, so a coin reads as one group. */
  lead?: boolean;
  kind?: PairKind;
  onWhy: (market: MarketSummary, levels: Levels) => void;
}) {
  const router = useRouter();
  const p = chance(market.mark, levels, "up");
  const o = useTenDollarQuote(market.symbol, levels)?.outcomes;
  const href = betHref(market.symbol, levels);
  const paused = market.status !== "active";
  const q = `${level(levels.upper)} before ${level(levels.lower)}`;
  return (
    <div
      role="row"
      className={`${s.row} relative flex cursor-pointer items-center gap-5 border-t px-5 py-[9px] ${lead ? "border-line" : "border-dashed border-line"}`}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button")) return;
        router.push(href);
      }}
    >
      <div role="cell" className="flex min-w-[180px] flex-1 flex-col gap-[5px] lg:w-[228px] lg:flex-none">
        {lead ? (
        <span className="flex items-center gap-[7px]">
          <span aria-hidden="true" className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-full bg-ink font-display text-[10px] leading-none text-on-ink">
            {market.symbol.slice(0, 1)}
          </span>
          <span className="text-[13px] font-semibold leading-4 text-ink">{market.symbol}</span>
          <span className="num text-[12px] leading-[15px] text-ink-3">{price(market.mark, market.tick)}</span>
          {open ? <span className="rounded-full bg-up-soft px-1.5 py-0.5 text-[12px] leading-[15px] text-up-text">open bet</span> : null}
          {paused ? <span className="rounded-full bg-down-soft px-1.5 py-0.5 text-[12px] leading-[15px] text-down-text">paused</span> : null}
        </span>
        ) : (
          <span className="flex items-center gap-[7px] pl-[25px] text-[12px] leading-4 text-ink-3">
            <span className="sr-only">{market.symbol}, </span>
            {kind === "closer" ? "Closer levels" : kind === "wider" ? "Wider levels" : "Other levels"}
          </span>
        )}
        <Link
          href={href}
          className="flex items-end gap-1.5 font-display text-[21px] leading-none tracking-[-0.4px] outline-offset-4"
          tabIndex={-1}
          aria-label={`${market.symbol}: ${q}`}
        >
          <span className="num text-up">{level(levels.upper)}</span>
          <span className="before-word">before</span>
          <span className="num text-down">{level(levels.lower)}</span>
        </Link>
      </div>
      <div role="cell" className="hidden w-[160px] shrink-0 sm:block">
        {lead ? (
          <>
            <RowSpark values={liveCloses(market.closes, market.mark)} upper={levels.upper} lower={levels.lower} />
            <span className="sr-only">{market.symbol} price, last 48 hours</span>
          </>
        ) : (
          // Follow-up rows share the coin's chart and 24h above; they say how far each price is instead of leaving blanks.
          <span className="block whitespace-nowrap text-[12px] leading-[15px] text-ink-2">
            <span className="num text-up-text">{pctSigned((levels.upper - market.mark) / market.mark, 1)}</span> to target ·{" "}
            <span className="num text-down-text">{pctSigned((levels.lower - market.mark) / market.mark, 1)}</span> to floor
          </span>
        )}
      </div>
      <span role="cell" className={`num hidden w-16 shrink-0 text-[12px] leading-[15px] sm:block ${changeTone(market.change24h)}`}>
        {lead ? pctSigned(market.change24h, 2) : null}
      </span>
      <div role="cell" className="hidden h-[25px] w-[172px] shrink-0 flex-wrap items-center gap-x-1.5 gap-y-4 overflow-hidden lg:flex">
        {others.map((l) => (
          <Link
            key={`${l.upper}/${l.lower}`}
            href={betHref(market.symbol, l)}
            className="num inline-flex shrink-0 items-center gap-[5px] rounded-full border border-line-2 px-2 py-[4px] text-[12px] leading-[15px] transition-colors hover:border-ink"
            aria-label={`${market.symbol}: ${level(l.upper)} before ${level(l.lower)}, ${pct(chance(market.mark, l, "up"))} chance`}
          >
            <span className="text-ink-2">
              {level(l.upper)}/{level(l.lower)}
            </span>
            <span className="text-ink-3">{pct(chance(market.mark, l, "up"))}</span>
          </Link>
        ))}
      </div>
      <div role="cell" className="flex w-[200px] shrink-0 flex-col items-end gap-0.5">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => onWhy(market, levels)}
          className={`${s.why} t-figure num text-ink`}
          aria-label={`${pct(p)} chance. Why ${pct(p)}?`}
          title={`Why ${pct(p)}? See the chance worked out`}
        >
          {pct(p)}
        </button>
        <OutcomeLine stake={10} outcomes={o} pending={<Pending width={44} />} className="items-end text-right" />
      </div>
      <span role="cell" className="w-[52px] shrink-0">
        <Link href={href} className={`${s.bet} inline-flex h-8 w-[52px] items-center justify-center rounded-full text-[13px] font-medium leading-4`} aria-label={`Bet on ${market.symbol}: ${q}`}>
          Bet
        </Link>
      </span>
    </div>
  );
}
