"use client";

import { Shimmer } from "@/components/skeleton/Skeletons";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api/client";
import type { BetView, MarketSummary } from "@/lib/api/types";
import { isSettled } from "@/lib/bet-status";
import { pct, pctSigned, price, usd, usdSigned } from "@/lib/format";
import { useGeo } from "@/lib/geo/GeoProvider";
import { useMarkets } from "@/lib/hooks/use-markets";
import { useResource } from "@/lib/hooks/use-resource";
import { chance } from "@/lib/levels";
import { useDemoBets } from "@/lib/demo/use-demo";
import { useSession } from "@/lib/session/SessionProvider";
import { useBalance } from "@/lib/wallet/use-balance";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { CashOutDialog } from "../bets/CashOutDialog";
import { useCashOut } from "../bets/use-cash-out";
import { Dot, FeaturedMarket } from "./FeaturedMarket";
import { FilterRow, MarketTable } from "./MarketTable";
import type { MarketsSeed } from "@/app/markets/seed";
import type { Anchors } from "./anchors";
import { FILTERS, changeTone, coinFlipLevels, greeting, visibleMarkets, type FilterId, type SortId } from "./market-utils";
import { MobileMarkets } from "./MobileMarkets";
import { OddsAside } from "./OddsAside";
import { OpenBetsStrip, StarterStrip } from "./OpenBetsStrip";
import { QuestionLevelsContext, useAnchors } from "./use-anchors";
import { useFrozenOrder } from "./use-frozen-order";
import { QuoteSeedContext, useTenDollarQuote } from "./use-shared-quote";
import { useWhy, WhyLayer } from "./why-layer";
import { Nums } from "../ui/Nums";

const noop = () => () => {};

/** Local hour on the client (null while server-rendering, so hydration matches). */
function useHour(): number | null {
  return useSyncExternalStore(noop, () => new Date().getHours(), () => null);
}

/** Name chosen in onboarding (03b Profile), if this browser saved one. */
function useDisplayName(): string | null {
  const raw = useSyncExternalStore(
    noop,
    () => {
      try {
        return window.localStorage.getItem("before.profile") ?? window.localStorage.getItem("before-profile");
      } catch {
        return null;
      }
    },
    () => null,
  );
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { name?: unknown; username?: unknown; handle?: unknown };
    const n = v.username ?? v.name ?? v.handle;
    return typeof n === "string" && n.trim() ? n.trim() : null;
  } catch {
    return raw.trim() || null;
  }
}

/** Reads ?q= (the header search submits here) and the dev-only ?view=demo. */
function UrlParams({ onQuery, onDemo }: { onQuery: (q: string) => void; onDemo: (demo: boolean) => void }) {
  const sp = useSearchParams();
  const q = sp.get("q") ?? "";
  const demo = process.env.NODE_ENV !== "production" && sp.get("view") === "demo";
  useEffect(() => onQuery(q), [q, onQuery]);
  useEffect(() => onDemo(demo), [demo, onDemo]);
  return null;
}

/**
 * 04 App — Markets (xiIGo / dark fsGnL), M3 (egGbx) below md: "Markets" with the greeting and the
 * portfolio summary, "Your open bets", "All markets" (filters, search, sort, table) with the
 * How-odds-work aside, then the featured question on its grain level field. Live: marks every 5 s,
 * $10 quotes per row (shared cache). Every chance shown can open the "Why X%?" explainer.
 * `seed` (app/markets/seed.ts) is the server's first paint: markets and quotes, so nothing waits.
 */
export function MarketsScreen({ seed = null, anchors = NO_ANCHORS }: { seed?: MarketsSeed | null; anchors?: Anchors }) {
  return (
    <QuoteSeedContext.Provider value={seed?.quotes ?? NO_QUOTES}>
      <Screen seed={seed} initialAnchors={anchors} />
    </QuoteSeedContext.Provider>
  );
}

const NO_QUOTES = { at: 0, quotes: {} } as const;
const NO_ANCHORS: Anchors = {};
const ALL_FILTERS: readonly FilterId[] = FILTERS.map((f) => f.id);
const bySymbol = (m: MarketSummary) => m.symbol;

function Screen({ seed, initialAnchors }: { seed: MarketsSeed | null; initialAnchors: Anchors }) {
  const markets = useMarkets();
  const wallet = useWallet();
  const geo = useGeo();
  const address = wallet.account?.address ?? null;
  const connected = wallet.status === "connected";
  const balance = useBalance(address);
  const [demo, setDemo] = useState(false);
  // The demo session (user fix #5): its device-held bets fill "Your open bets" and cash out to the
  // demo balance, like a wallet's. (`demo` above is the dev ?view=demo example preview.)
  const session = useSession();
  const demoSession = session.kind === "demo" && !demo;
  const demoBets = useDemoBets();
  const bets = useResource(
    demoSession ? null : `market-bets:${address ?? "-"}:${demo ? "demo" : ""}`,
    (signal) => api.myBets(address, { signal, ...(demo ? { mode: "always" as const } : {}) }),
    { refreshMs: 5_000 },
  );
  const betsLoading = demoSession ? !session.ready : bets.loading;
  const cash = useCashOut({ address, connector: wallet.connector }, bets.reload, demoSession);
  const { start: startCashOut } = cash;
  const onCashOut = useCallback((id: string) => void startCashOut(id), [startCashOut]);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterId>("all");
  const [sort, setSort] = useState<SortId>("closest");
  const [mobilePick, setMobilePick] = useState<string | null>(null);
  const hour = useHour();
  const name = useDisplayName();

  const all = useMemo(() => markets.data?.markets ?? seed?.markets.markets ?? [], [markets.data, seed]);
  const listLoading = !markets.data && !markets.error && !seed;
  // No prices at all (the list request failed and the server had none either): say so, offer a retry.
  const listFailed = !markets.data && !seed && !!markets.error;
  // Today's questions hold still (anchors.ts): a row asks the same thing all day, only its chance moves.
  const questions = useAnchors(all, initialAnchors);
  const { anchorOf, headlineOf } = questions;
  // The mockup's four tabs, always (a tab that lists the same as All, like Majors with three
  // majors, is still a true answer, and an empty one says so in the table).
  const filters = ALL_FILTERS;
  const activeFilter: FilterId = filter;
  // Sorted when the screen opens and when the person changes the sort, filter or search, not on
  // every 5 s price refresh, so rows don't jump under the pointer.
  const rows = useFrozenOrder(all, bySymbol, (xs) => visibleMarkets(xs, activeFilter, query, sort, anchorOf), `${activeFilter}|${query}|${sort}`);
  const featured: MarketSummary | undefined = all.find((m) => m.symbol === "SOL") ?? all[0];
  const mobileFeatured = (mobilePick ? all.find((m) => m.symbol === mobilePick) : undefined) ?? featured;

  const featuredLevels = useMemo(() => (featured ? headlineOf(featured) : null), [featured, headlineOf]);
  const featuredChance = featured && featuredLevels ? chance(featured.mark, featuredLevels, "up") : Number.NaN;
  const featuredQuote = useTenDollarQuote(featured?.symbol, featuredLevels);
  const mobileLevels = mobileFeatured ? headlineOf(mobileFeatured) : null;
  const mobileQuote = useTenDollarQuote(mobileFeatured?.symbol, mobileLevels);

  const allBets: readonly BetView[] = useMemo(() => (demoSession ? demoBets.bets : (bets.data?.bets ?? [])), [demoSession, demoBets.bets, bets.data]);
  const showBets = demo || connected || demoSession;
  const featuredSymbol = featured?.symbol;
  // The featured coin's bet first (as in the mockup: SOL, BTC, ETH), then the oldest first: a
  // fixed order, so the columns stay put as values update.
  const open = useMemo(
    () =>
      showBets
        ? allBets
            .filter((b) => !isSettled(b.status))
            .sort((a, b) => Number(b.symbol === featuredSymbol) - Number(a.symbol === featuredSymbol) || a.openedAt.localeCompare(b.openedAt))
        : [],
    [showBets, allBets, featuredSymbol],
  );
  const openSymbols = useMemo(() => new Set(open.map((b) => b.symbol)), [open]);
  const inPlay = open.reduce((s, b) => s + b.stake, 0);
  const worth = open.reduce((s, b) => s + (b.cashOutValue ?? b.stake), 0);
  const since = worth - inPlay;
  const cashBlocked = demoSession ? null : bets.source === "mock" ? "Example data: nothing to cash out." : geo.simulation ? "Simulation mode: cash-out is not available in your region." : null;
  const cs = cash.state;
  const dialogBet = cs.step !== "idle" ? (allBets.find((b) => b.id === cs.betId) ?? null) : null;

  const hello = `${greeting(hour)}${name ? `, ${name}` : ""}`;
  const { why, openWhy, closeWhy } = useWhy();
  const lead = featured
    ? changeTone(featured.change24h) === "text-ink-3"
      ? `${featured.symbol} is flat today.`
      : `${featured.symbol} is ${featured.change24h > 0 ? "up" : "down"} ${pct(Math.abs(featured.change24h), 2)} today.`
    : "Live Phoenix prices.";
  const tail =
    open.length > 0
      ? ` Your ${open.length} open bet${open.length === 1 ? " is" : "s are"} worth ${usd(worth)}.`
      : connected
        ? " Pick two prices below to place your first bet."
        : " Pick a coin, then two prices: the chance is set by how far each one is.";
  // Closest to a coin flip, picked once per visit (and when markets are listed or paused).
  const balanced = useFrozenOrder(
    all,
    bySymbol,
    (xs) => xs.filter((m) => m.status === "active").sort((a, b) => Math.abs(0.5 - (chance(a.mark, coinFlipLevels(a.mark, a.tick), "up") || 0)) - Math.abs(0.5 - (chance(b.mark, coinFlipLevels(b.mark, b.tick), "up") || 0))),
    `balanced|${all.map((m) => m.status === "active").join()}`,
  );

  return (
    <QuestionLevelsContext.Provider value={questions}>
      <Suspense fallback={null}>
        <UrlParams onQuery={setQuery} onDemo={setDemo} />
      </Suspense>

      <MobileMarkets
        markets={all}
        featured={mobileFeatured}
        featuredQuote={mobileQuote}
        selected={mobilePick}
        onSelect={setMobilePick}
        hello={hello}
        balance={balance.data?.balance ?? null}
        connected={connected}
        loading={listLoading}
        failed={listFailed}
        onRetry={markets.reload}
        onWhy={openWhy}
        starters={open.length === 0 && (!showBets || !betsLoading) ? balanced : []}
      />

      {/* Markets Body (QEBxD): padding 40/32/72/32, gap 24. */}
      <div className="page-app hidden flex-col gap-6 pb-[72px] pt-10 md:flex">
        {/* Greeting Row (VTcN6) */}
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="flex flex-col gap-1.5">
            <h1 className="t-page text-ink">Markets</h1>
            <p className="t-body text-ink-2">
              <Nums>
                {hello}. {lead}
                {tail}
              </Nums>
            </p>
          </div>
          {open.length > 0 ? (
            <dl className="flex items-end gap-9">
              <Summary label="In play" value={usd(inPlay)} />
              <Summary label="Value now" value={usd(worth)} />
              <Summary label="Since open" value={usdSigned(since)} tone={since >= 0 ? "up" : "down"} />
            </dl>
          ) : all.length > 0 ? (
            // No bets to sum up yet: the live prices in the same place and type (Inter 24/500).
            <dl className="flex items-end gap-9" aria-label="Live Phoenix prices">
              {all.slice(0, 3).map((m) => (
                <Summary
                  key={m.symbol}
                  label={
                    <>
                      {m.symbol} <span className={`num ${changeTone(m.change24h)}`}>{pctSigned(m.change24h, 2)}</span>
                    </>
                  }
                  value={price(m.mark, m.tick)}
                />
              ))}
            </dl>
          ) : null}
        </div>

        {listFailed ? <PricesDown onRetry={markets.reload} /> : null}

        {open.length > 0 ? (
          <OpenBetsStrip bets={open} worth={worth} markets={all} onCashOut={onCashOut} blocked={cashBlocked} busy={cash.state.step !== "idle"} />
        ) : balanced.length > 0 && (!showBets || !betsLoading) ? (
          // Without a wallet there is nothing to wait for: show the suggestions on first paint.
          <StarterStrip markets={balanced} connected={connected} onWhy={openWhy} />
        ) : null}

        {/* Grid Header (kFIT1) */}
        <div className="flex flex-wrap items-end justify-between gap-3 pt-5">
          <h2 className="font-display text-[30px] leading-none tracking-[-0.9px] text-ink">All markets</h2>
          <p className="flex items-center gap-[7px] text-[13px] leading-4 text-ink-3">
            <Dot /> Phoenix mark prices · live
            {all.length > 0
              ? ` · ${all.length} market${all.length === 1 ? "" : "s"}`
              : ""}
          </p>
        </div>

        <FilterRow filters={filters} filter={activeFilter} onFilter={setFilter} query={query} onQuery={setQuery} sort={sort} onSort={setSort} />

        {/* Markets Grid (LaK7m): table + 320 px aside, 24 apart. */}
        <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
          <MarketTable
            markets={rows}
            live={all}
            loading={listLoading}
            query={query}
            onClearQuery={() => setQuery("")}
            openSymbols={openSymbols}
            onWhy={openWhy}
          />
          {featured ? <OddsAside market={featured} /> : null}
        </div>

        {featured && featuredLevels ? (
          <FeaturedMarket
            market={featured}
            levels={featuredLevels}
            quote={featuredQuote}
            chance={featuredChance}
            onWhy={() => openWhy(featured, featuredLevels)}
          />
        ) : markets.error ? null : (
          <Shimmer className="h-[440px] rounded-card border border-line" />
        )}
      </div>

      <CashOutDialog
        bet={dialogBet}
        state={cash.state}
        demo={demoSession}
        onConfirm={() => void cash.confirm()}
        onClose={cash.reset}
        onRetry={() => dialogBet && void cash.start(dialogBet.id)}
      />
      <WhyLayer target={why} onClose={closeWhy} />
    </QuestionLevelsContext.Provider>
  );
}

/** The list request failed and there is nothing to show: a calm notice with a retry (04 and M3). */
export function PricesDown({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-card px-6 py-5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-[15px] font-medium leading-[1.35] text-ink">Prices are unavailable right now</p>
        <p className="text-[14px] leading-[1.5] text-ink-2">Betting is paused until Phoenix prices are back. We retry every few seconds.</p>
      </div>
      <button type="button" className="btn btn-secondary btn-compact" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function Summary({ label, value, tone }: { label: React.ReactNode; value: string; tone?: "up" | "down" }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <dt className="t-stat-label">{label}</dt>
      <dd className={`t-kpi leading-none ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{value}</dd>
    </div>
  );
}
