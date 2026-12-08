"use client";

import { Shimmer } from "@/components/skeleton/Skeletons";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import type { BetView, MarketSummary } from "@/lib/api/types";
import { pct, usd, usdSigned } from "@/lib/format";
import { useGeo } from "@/lib/geo/GeoProvider";
import { useMarkets } from "@/lib/hooks/use-markets";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { Header } from "../chrome/Header";
import { ConnectOrDemo } from "../session/ConnectOrDemo";
import { DemoTag } from "../ui/DemoTag";
import { SupportLink } from "../support/SupportLink";
import { ArrowDownUp, ArrowRight, Bell, ChevronDown, History, Info } from "../ui/icons";
import { assetName, clock, distancesOf, nearestFrac, portfolio, resultOf, tickOf } from "./bet-math";
import { ExampleBadge, NEAR_LEVEL, Toggle } from "./bits";
import { CashOutPopover, CashOutSheet } from "./CashOutPanel";
import { EmptyArt } from "./EmptyArt";
import { EmptyBets } from "./EmptyBets";
import { Crosshair } from "./icons";
import { MobileOpenCard, MobileSettledCard } from "./MobileBetCard";
import { OPEN_COLS, OpenBetRow, ThinArrow } from "./OpenBetRow";
import { SettledRow } from "./SettledRow";
import { SuggestMini } from "./SuggestMini";
import { ALERT_DISTANCE, useBetAlerts } from "./use-bet-alerts";
import { candlesFromCloses } from "./use-bet-candles";
import { previewCashOutState, useCashOut } from "./use-cash-out";
import { useMyBets } from "./use-my-bets";
import { Nums } from "../ui/Nums";
import { winStats, winStatsLine } from "@/lib/win-rate";

/** Prefilled ticket with the same levels (§5.2 F8 "Bet again with the same levels"). */
export const betAgainHref = (b: Pick<BetView, "symbol" | "upper" | "lower" | "direction" | "stake">) =>
  `/m/${encodeURIComponent(b.symbol)}?u=${b.upper}&l=${b.lower}&d=${b.direction}&s=${Math.round(b.stake)}`;

type Tab = "open" | "settled" | "all";
type Sort = "closest" | "newest" | "stake" | "value";
const SORTS: Record<Sort, string> = { closest: "Closest to a level", newest: "Newest first", stake: "Biggest stake", value: "Highest value" };
const NEAR = NEAR_LEVEL;
const RECENT_MS = 14 * 86_400_000;
const CHIP_ORDER = ["SOL", "BTC", "ETH"];
const chipRank = (s: string) => (CHIP_ORDER.includes(s) ? CHIP_ORDER.indexOf(s) : CHIP_ORDER.length);

/**
 * 08 App — My Bets (APVZW / dark bQiZV) and M7 My bets (GrypH), from GET /api/me/bets (reconciled
 * on read, polled every 5 s). Open bets with the 48 h spark, live chance and cash-out value; recently
 * settled with their touch thumbs; the night summary bar. Cash out opens the 09 popover (desktop) or
 * the M8 sheet (phones). No bets → 14 / M10 (EmptyBets). `?view=empty` previews the empty state.
 */
export function BetsScreen() {
  const { wallet, address, bets, mock, usable, demo, signedOut } = useMyBets();
  const geo = useGeo();
  const search = useSearchParams();
  const markets = useMarkets();
  const desktop = useMediaQuery("(min-width: 768px)", true);
  const wide = useMediaQuery("(min-width: 1024px)", true);
  const [tab, setTab] = useState<Tab>(() => (search.get("tab") === "settled" ? "settled" : search.get("tab") === "all" ? "all" : "open"));
  // `?symbol=JUP` (e.g. from a market page) filters to one market, even one with no bets yet (rmDrl).
  const [symbol, setSymbol] = useState<string | null>(() => search.get("symbol")?.toUpperCase() || null);
  const [nearOnly, setNearOnly] = useState(false);
  const [alertOnly, setAlertOnly] = useState(false);
  const [sort, setSort] = useState<Sort>("closest");
  const [mountedAt] = useState(() => Date.now());
  // Example bets (`?mock=1`): Cash out opens the same panel as a preview that never signs (`&cashout=<id>` opens one).
  const [previewId, setPreviewId] = useState<string | null>(() => search.get("cashout"));
  const reload = bets.reload;
  const cash = useCashOut({ address, connector: wallet.connector }, reload, demo);
  const [queue, setQueue] = useState<string[]>([]);
  const [queueTotal, setQueueTotal] = useState(0);

  const all = useMemo(() => bets.data?.bets ?? [], [bets.data]);
  const p = useMemo(() => portfolio(all), [all]);
  const alerts = useBetAlerts(p.open);
  const now = Date.parse(bets.data?.updatedAt ?? "") || mountedAt;
  const marketBy = useMemo(() => new Map<string, MarketSummary>((markets.data?.markets ?? []).map((m) => [m.symbol, m])), [markets.data]);
  // The feed's hourly closes with their times: settled thumbnails draw the recorded marks between entry and settlement.
  const marksBy = useMemo(
    () => new Map((markets.data?.markets ?? []).map((m) => [m.symbol, candlesFromCloses(m.closes, markets.data?.asOf)] as const)),
    [markets.data],
  );
  const hrefSuffix = search.get("mock") === "1" ? "?mock=1" : "";
  const hrefOf = (b: BetView) => `/bets/${encodeURIComponent(b.id)}${hrefSuffix}`;

  const { start: startCashOut, reset: resetCash } = cash;
  const onCashOut = useCallback(
    (id: string) => {
      setQueue([]);
      setQueueTotal(0);
      if (mock) setPreviewId(id);
      else void startCashOut(id);
    },
    [startCashOut, mock],
  );
  // "Cash out all": one bet at a time, one signature each; the next opens when the last closes.
  // A hard error (nothing to retry) stops the queue instead of moving on to the next bet.
  const hardError = cash.state.step === "error" && cash.state.retry === "none";
  const closePanel = useCallback(() => {
    resetCash();
    if (hardError) {
      setQueue([]);
      return;
    }
    setQueue((q) => {
      const [next, ...rest] = q;
      if (next) window.setTimeout(() => void startCashOut(next), 0);
      return rest;
    });
  }, [resetCash, startCashOut, hardError]);

  const cashBlocked = !mock && !demo && geo.simulation ? "Simulation mode: cash-out isn't available in your region." : null;
  const forceEmpty = search.get("view") === "empty";

  if (bets.error && !bets.data && usable) {
    return shell(
      <div className="page-app pb-20 pt-10">
        <div role="alert" className="card flex flex-col items-center gap-4 px-6 py-16 text-center">
          <p className="font-display text-[28px] tracking-[-0.6px]">We couldn&apos;t load your bets.</p>
          <p className="max-w-[440px] text-[14px] leading-[1.5] text-ink-2">
            {bets.error.message || "Before can't reach its server right now."} Your bets are safe on Phoenix either way: they settle on their own.
          </p>
          <div className="flex items-center gap-4">
            <button type="button" className="btn btn-primary" onClick={reload}>
              Try again
            </button>
            <SupportLink where="bets-error" className="text-[14px] text-ink-2" />
          </div>
        </div>
      </div>,
    );
  }
  // No wallet and no demo (user fix #4): one honest empty state with both ways in.
  if (signedOut && !forceEmpty) {
    return shell(
      <div className="page-app flex flex-col gap-6 pb-20 pt-[max(24px,env(safe-area-inset-top))] md:gap-8 md:pt-10">
        <h1 className="t-page text-ink">My bets</h1>
        <ConnectOrDemo
          title="Your bets live here"
          body="Connect a wallet to follow your real bets, or try the demo: $100 of demo money on live Phoenix prices, no wallet needed."
        />
      </div>,
      "app",
    );
  }
  if (forceEmpty || (!bets.loading && (!usable || all.length === 0))) {
    return shell(<EmptyBets connected={wallet.status === "connected" || demo} demo={demo} balance={bets.data?.balance ?? null} />, "app");
  }
  if (bets.loading) return shell(<BetsSkeleton />);

  const matches = (b: BetView) => symbol === null || b.symbol === symbol;
  const openShown = p.open
    .filter(matches)
    .filter((b) => !nearOnly || nearestFrac(b) <= NEAR)
    .filter((b) => !alertOnly || alerts.isArmed(b.id))
    .sort((a, b) =>
      sort === "closest"
        ? nearestFrac(a) - nearestFrac(b)
        : sort === "newest"
          ? Date.parse(b.openedAt) - Date.parse(a.openedAt)
          : sort === "stake"
            ? b.stake - a.stake
            : (b.cashOutValue ?? 0) - (a.cashOutValue ?? 0),
    );
  const settledAll = all
    .filter((b) => p.settled.includes(b) || b.status === "FAILED_OPEN")
    .sort((a, b) => Date.parse(b.settledAt ?? b.openedAt) - Date.parse(a.settledAt ?? a.openedAt));
  const settledShown = settledAll.filter(matches);
  const recent = settledShown.filter((b) => now - Date.parse(b.settledAt ?? b.openedAt) <= RECENT_MS);
  const recentNet = recent.reduce((s, b) => s + (resultOf(b) ?? 0), 0);
  const recentStake = recent.reduce((s, b) => s + b.stake, 0);
  const settledNet = settledShown.reduce((s, b) => s + (resultOf(b) ?? 0), 0);
  const nearest = [...p.open].filter((b) => b.mark != null).sort((a, b) => nearestFrac(a) - nearestFrac(b))[0];
  const nearestD = nearest ? distancesOf(nearest) : null;
  // Chip order as in 08: SOL · BTC · ETH first (the markets people bet most), then the rest A–Z.
  const symbols = [...new Set(p.open.map((b) => b.symbol))].sort((a, b) => chipRank(a) - chipRank(b) || a.localeCompare(b));
  // Only bets settled at the target or the floor count; cash-outs are shown apart (lib/win-rate).
  const wins = winStats(p.settled);
  const winRate = wins.rate;
  const updatedLabel = clock(now);
  const previewBet = mock && previewId !== null ? (all.find((b) => b.id === previewId) ?? null) : null;
  const preview = cash.state.step === "idle" && previewBet !== null;
  const cs = preview && previewBet ? previewCashOutState(previewBet) : cash.state;
  const activeBet = cs.step !== "idle" ? (all.find((b) => b.id === cs.betId) ?? null) : null;
  const queueLabel = queueTotal > 1 ? `${queueTotal - queue.length} of ${queueTotal}` : null;
  const panelProps = activeBet
    ? preview
      ? { bet: activeBet, state: cs, onConfirm: () => setPreviewId(null), onClose: () => setPreviewId(null), onRetry: () => undefined, queueLabel: null, example: true }
      : { bet: activeBet, state: cs, onConfirm: () => void cash.confirm(), onClose: closePanel, onRetry: () => void cash.start(activeBet.id), queueLabel, demo }
    : null;
  const cashAll = () => {
    const ids = openShown.filter((b) => b.canCashOut !== false && b.cashOutValue != null).map((b) => b.id);
    const [first, ...rest] = ids;
    if (!first) return;
    if (mock) {
      setPreviewId(first);
      return;
    }
    setQueue(rest);
    setQueueTotal(ids.length);
    void startCashOut(first);
  };
  const busy = cs.step !== "idle";
  const showOpen = tab !== "settled";
  const settledList = tab === "open" ? recent.slice(0, 4) : settledShown;

  const worthLine = p.valued.length ? ` Your ${p.open.length === 1 ? "open bet is" : `${p.open.length} open bets are`} worth ${usd(p.worth)} now.` : "";
  const subtitle = nearest && nearestD
    ? nearestD.targetFrac <= nearestD.floorFrac
      ? `Your ${assetName(nearest.symbol)} bet is ${pct(nearestD.targetFrac)} from its target.${worthLine}`
      : `Your ${assetName(nearest.symbol)} bet is ${pct(nearestD.floorFrac)} from its floor.${worthLine}`
    : `Each bet settles on its own the moment price touches its target or its floor.${worthLine}`;

  return shell(
    <div className="page-app flex flex-col gap-[22px] pb-6 pt-[max(24px,env(safe-area-inset-top))] md:gap-10 md:pb-20 md:pt-10">
      {mock ? <ExampleBadge /> : null}
      {cashBlocked ? (
        <p role="note" className="flex items-center gap-2 rounded-[10px] bg-ink-a1 px-4 py-2.5 text-[13px] text-ink-2">
          <Info size={14} /> {cashBlocked} Your bets still settle on their own at their target or floor.
        </p>
      ) : null}
      {bets.data?.stale ? (
        <p role="status" className="flex items-center gap-2 rounded-[10px] bg-ink-a1 px-4 py-2.5 text-[13px] text-ink-2">
          <Info size={14} /> Phoenix is slow to answer, so live values may be a few seconds behind. Your bets still settle on their own.
        </p>
      ) : null}

      {/* ---------- M7 header + night summary + segmented (phones) ---------- */}
      <header className="flex items-end justify-between md:hidden">
        <div className="flex flex-col gap-1">
          <p className="text-[14px] leading-[17px] text-ink-3 tabular-nums">
            {p.open.length} open · {settledAll.length} settled
          </p>
          <h1 className="flex items-center gap-2.5 font-display text-[36px] leading-[1.05] tracking-[-1.1px] text-ink">
            My bets {demo ? <DemoTag /> : null}
          </h1>
        </div>
        <button
          type="button"
          aria-label={tab === "settled" ? "Show open bets" : "Show settled bets"}
          onClick={() => setTab(tab === "settled" ? "open" : "settled")}
          className="flex size-10 items-center justify-center rounded-full text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)]"
        >
          <History size={18} />
        </button>
      </header>
      <section aria-label="Summary" className="flex flex-col gap-[18px] rounded-[14px] bg-night p-5 md:hidden">
        <div className="flex flex-col gap-1.5">
          <p className="text-[13px] leading-4 text-on-night-2">Worth now · live prices</p>
          <p className="flex flex-wrap items-end gap-x-2.5">
            <span className="num text-[44px] leading-none tracking-[-1.3px] text-on-night">{p.valued.length ? usd(p.worth) : "—"}</span>
            {p.valued.length ? (
              <span className={`pb-0.5 text-[12px] leading-[15px] ${p.worth >= p.worthStake ? "text-up-night" : "text-down-night"}`}>
                <span className="num">{usdSigned(p.worth - p.worthStake)}</span> on <span className="num">{usd(p.atStake).replace(/\.00$/, "")}</span> staked
              </span>
            ) : null}
          </p>
        </div>
        <dl className="grid grid-cols-3 border-t border-night-line pt-3.5">
          <NightStat label="If all hit" value={usdSigned(p.ifAllHit)} />
          <NightStat label="All-time" value={p.settled.length ? usdSigned(p.pnl) : "—"} />
          <NightStat label="Won" value={`${wins.won} of ${wins.decided}`} />
        </dl>
      </section>
      <div role="tablist" aria-label="Bets" className="flex rounded-full bg-ink-a1 p-1 md:hidden">
        {(
          [
            ["open", `Open · ${p.open.length}`],
            ["settled", `Settled · ${settledAll.length}`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={(tab === "settled") === (id === "settled")}
            onClick={() => setTab(id)}
            className={`h-[38px] flex-1 rounded-full text-[14px] font-medium leading-[17px] transition-colors ${(tab === "settled") === (id === "settled") ? "bg-card text-ink shadow-tab" : "text-ink-3"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-[22px] md:hidden">
        {tab !== "settled" ? (
          p.open.length ? (
            p.open.map((b, i) => (
              <MobileOpenCard key={b.id} bet={b} href={hrefOf(b)} primary={i === 0} blocked={cashBlocked} busy={busy} onCashOut={onCashOut} />
            ))
          ) : (
            <p className="rounded-[14px] border border-line bg-card p-5 text-[14px] text-ink-2">
              No open bets. <Link href="/markets" className="text-ink underline underline-offset-4">Browse markets</Link>
            </p>
          )
        ) : settledAll.length ? (
          settledAll.map((b) => <MobileSettledCard key={b.id} bet={b} href={hrefOf(b)} marks={marksBy.get(b.symbol)} />)
        ) : (
          <p className="rounded-[14px] border border-line bg-card p-5 text-[14px] text-ink-2">Nothing settled yet. Settled bets land here with the touch{demo ? " price" : " and a Solscan receipt"}.</p>
        )}
      </div>

      {/* ---------- 08 desktop ---------- */}
      <header className="hidden items-end justify-between gap-6 md:flex">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 t-page text-ink">
            My bets {demo ? <DemoTag label="Demo · on this device" /> : null}
          </h1>
          <p className="text-[15px] leading-[1.55] text-ink-2">
            <Nums>{subtitle}</Nums>
          </p>
        </div>
        <Link href="/markets" className="btn btn-primary shrink-0 px-[22px] py-[13px] text-[15px] leading-[18px]">
          New bet
        </Link>
      </header>

      <dl className="hidden border-y border-line-2 md:grid md:grid-cols-3 lg:grid-cols-5">
        <Stat first label="Open bets" value={String(p.open.length)} sub={symbols.join(" · ") || "none"} />
        <Stat label="At stake" value={usd(p.atStake)} sub="Most you can lose" />
        <Stat
          label="Cash-out value"
          value={p.valued.length ? usd(p.worth) : "—"}
          sub={p.valued.length ? `${usdSigned(p.worth - p.worthStake)} if you cash out now` : "Shown once bets are live"}
        />
        <Stat
          label="All-time P&L"
          value={p.settled.length ? usdSigned(p.pnl) : "—"}
          tone={p.settled.length ? (p.pnl >= 0 ? "up" : "down") : undefined}
          sub={p.settled.length ? `On ${usd(p.settledStake).replace(/\.00$/, "")} staked` : "Nothing settled yet"}
          className="md:border-l-0 lg:border-l"
        />
        <Stat label="Win rate" value={winRate !== null ? pct(winRate, 0) : "—"} sub={winStatsLine(wins)} />
      </dl>

      {/* 08 rhythm: 53 px from the KPI rule to the tabs (the page gap less 2). */}
      <section aria-label="Your bets" className="hidden flex-col gap-[18px] md:-mt-0.5 md:flex">
        <div className="flex flex-wrap items-center justify-between gap-y-3 border-b border-line">
          <div role="tablist" aria-label="Bets" className="flex gap-8">
            {(
              [
                ["open", "Open", p.open.length],
                ["settled", "Settled", settledAll.length],
                ["all", "All", all.length],
              ] as const
            ).map(([id, label, n]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`-mb-px flex items-center gap-2 border-b-[1.5px] pb-3.5 pt-[5px] text-[15px] leading-[18px] ${tab === id ? "border-ink font-medium text-ink" : "border-transparent text-ink-3 hover:text-ink-2"}`}
              >
                {label}
                <span className={`num text-[12px] leading-[15px] ${tab === id ? "text-ink-2" : "text-ink-3"}`}>{n}</span>
              </button>
            ))}
          </div>
          <div className="pb-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={alerts.near}
              onClick={() => alerts.setNear(!alerts.near)}
              className="flex h-8 items-center gap-2.5 rounded-full border border-line bg-card py-[7px] pl-3.5 pr-2 text-[13px] leading-4 text-ink-2 hover:text-ink"
            >
              <Bell size={14} />
              Notify me at {Math.round(ALERT_DISTANCE * 100)}% from a level
              <Toggle on={alerts.near} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Settled tab: only the market filter applies (counts of settled bets); level, alert and sort filters are for open bets. */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter bets">
            <FilterChip
              pressed={symbol === null && (!showOpen || (!nearOnly && !alertOnly))}
              onClick={() => (setSymbol(null), setNearOnly(false), setAlertOnly(false))}
              label="All markets"
              count={showOpen ? p.open.length : settledAll.length}
            />
            {(() => {
              const list = showOpen ? symbols : [...new Set(settledAll.map((b) => b.symbol))].sort((a, b) => chipRank(a) - chipRank(b) || a.localeCompare(b));
              return symbol && !list.includes(symbol) ? [...list, symbol] : list;
            })().map((s) => (
              <FilterChip
                key={s}
                pressed={symbol === s}
                onClick={() => setSymbol(symbol === s ? null : s)}
                label={s}
                count={(showOpen ? p.open : settledAll).filter((b) => b.symbol === s).length}
              />
            ))}
            {showOpen ? (
              <>
                <FilterChip
                  pressed={nearOnly}
                  onClick={() => setNearOnly(!nearOnly)}
                  icon={<Crosshair size={12} />}
                  label={`Within ${Math.round(NEAR * 100)}% of a level`}
                  count={p.open.filter((b) => nearestFrac(b) <= NEAR).length}
                />
                <FilterChip pressed={alertOnly} onClick={() => setAlertOnly(!alertOnly)} icon={<Bell size={12} />} label="Alert on" count={alerts.armedCount} />
              </>
            ) : null}
          </div>
          <label className={`items-center gap-2.5 ${showOpen ? "flex" : "hidden"}`}>
            <span className="t-label">Sort</span>
            <span className="relative flex h-[30px] items-center gap-2 rounded-[8px] border border-line-2 bg-card pl-3 pr-2.5 text-[13px] leading-4 text-ink focus-within:ring-2 focus-within:ring-ink/30">
              <ArrowDownUp size={13} className="text-ink-2" />
              {SORTS[sort]}
              <ChevronDown size={13} className="text-ink-3" />
              <select aria-label="Sort bets" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="absolute inset-0 cursor-pointer opacity-0">
                {(Object.keys(SORTS) as Sort[]).map((k) => (
                  <option key={k} value={k}>
                    {SORTS[k]}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </div>

        {showOpen ? (
          <>
            {openShown.length ? (
              <>
                <div className="hidden overflow-visible rounded-[14px] border border-line bg-card lg:block">
                  <div className={`t-label grid gap-x-10 border-b border-line px-7 py-3.5 ${OPEN_COLS}`} aria-hidden="true">
                    <span>Bet</span>
                    <span>Last 48h</span>
                    <span className="flex items-center gap-[5px]">
                      Entry <ThinArrow /> now
                    </span>
                    <span>Stake</span>
                    <span>Cash-out value</span>
                    <span />
                  </div>
                  {openShown.map((b) => (
                    <OpenBetRow
                      key={b.id}
                      bet={b}
                      href={hrefOf(b)}
                      closes={marketBy.get(b.symbol)?.closes ?? []}
                      tick={tickOf(b.symbol, marketBy.get(b.symbol)?.tick)}
                      updatedLabel={updatedLabel}
                      actions={{
                        onCashOut,
                        blocked: cashBlocked,
                        busy,
                        armed: alerts.isArmed(b.id),
                        onToggleAlert: alerts.toggle,
                        popover:
                          wide && panelProps && activeBet?.id === b.id ? (
                            <CashOutPopover {...panelProps} className="absolute right-0 top-[calc(100%+14px)]" caretStyle={{ right: 38 }} />
                          ) : null,
                      }}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-4 lg:hidden">
                  {openShown.map((b, i) => (
                    <MobileOpenCard key={b.id} bet={b} href={hrefOf(b)} primary={i === 0} blocked={cashBlocked} busy={busy} onCashOut={onCashOut} />
                  ))}
                </div>
              </>
            ) : (
              <div className="flex flex-col items-start gap-3 rounded-[14px] border border-line bg-card px-7 py-8">
                <p className="font-display text-[24px] tracking-[-0.5px]">
                  {p.open.length ? "No open bets match these filters." : "No open bets right now."}
                </p>
                {p.open.length ? (
                  <button type="button" className="text-[13px] font-medium text-ink underline underline-offset-4" onClick={() => (setSymbol(null), setNearOnly(false), setAlertOnly(false))}>
                    Clear filters
                  </button>
                ) : (
                  <Link href="/markets" className="btn btn-primary">
                    Browse markets
                  </Link>
                )}
              </div>
            )}
            <p className="text-[13px] leading-4 text-ink-3">
              Each bet settles on its own the moment price touches its target or floor.{" "}
              {/* The "Cash-out value" shown is the engine's close at the live Phoenix price (core cashOut), so the note says exactly that, not an expected-value formula. */}
              Cash-out value is what closing the bet at the live Phoenix price pays back now, after fees.{" "}
              The most you can lose is your stake.
            </p>
          </>
        ) : null}
      </section>

      {/* Recently settled / settled list */}
      <section aria-labelledby="settled-title" className={`hidden flex-col gap-[18px] md:flex ${showOpen ? "pt-6" : ""}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
            <h2 id="settled-title" className="font-display text-[22px] leading-[1.25] tracking-[-0.8px] text-ink">
              {tab === "open" ? "Recently settled" : "Settled"}
            </h2>
            <span className="t-label">{tab === "open" ? "Last 14 days" : `${settledShown.length} ${settledShown.length === 1 ? "bet" : "bets"}`}</span>
            {(tab === "open" ? recent : settledShown).length ? (
              <span className={`t-label ${(tab === "open" ? recentNet : settledNet) >= 0 ? "!text-up-text" : "!text-down-text"}`}>
                Net <span className="num">{usdSigned(tab === "open" ? recentNet : settledNet)}</span> on{" "}
                <span className="num">{usd(tab === "open" ? recentStake : settledShown.reduce((s, b) => s + b.stake, 0)).replace(/\.00$/, "")}</span> staked
              </span>
            ) : null}
          </div>
          {tab === "open" && settledShown.length ? (
            <button type="button" onClick={() => setTab("settled")} className="flex items-center gap-1.5 text-[14px] leading-[17px] text-ink-2 hover:text-ink">
              View all {settledShown.length} <ArrowRight size={13} strokeWidth={1.25} />
            </button>
          ) : null}
        </div>
        {settledList.length ? (
          <div className="overflow-hidden rounded-[14px] border border-line bg-card">
            {settledList.map((b) => (
              <SettledRow key={b.id} bet={b} href={hrefOf(b)} tick={tickOf(b.symbol, marketBy.get(b.symbol)?.tick)} marks={marksBy.get(b.symbol)} />
            ))}
          </div>
        ) : (
          <SettledEmpty
            symbol={symbol}
            listed={symbol === null || marketBy.has(symbol) || !markets.data}
            market={marketBy.get(symbol ?? "SOL") ?? marketBy.get("SOL") ?? markets.data?.markets[0] ?? null}
            onClear={() => setSymbol(null)}
            filtered={symbol !== null}
          />
        )}
      </section>

      {p.open.length ? (
        <div
          role="region"
          aria-label="Open bets summary"
          className="sticky bottom-5 z-20 hidden flex-wrap items-center gap-x-7 gap-y-2 rounded-[14px] border border-night-line bg-night py-3.5 pl-6 pr-3.5 md:flex"
        >
          <span className="flex items-center gap-[7px] text-[12px] font-normal leading-[15px] text-on-night-2">
            <span aria-hidden="true" className="size-[7px] rounded-full bg-up" />
            Live price
          </span>
          <BarStat k="Open" v={String(p.open.length)} />
          <BarStat k="Staked" v={usd(p.atStake)} />
          <BarStat k="Worth now" v={p.valued.length ? usd(p.worth) : "—"} />
          <BarStat k="Since entry" v={p.valued.length ? usdSigned(p.worth - p.worthStake) : "—"} tone={p.worth >= p.worthStake ? "up" : "down"} />
          <BarStat k="Max loss" v={usd(p.atStake)} className="hidden xl:flex" />
          <BarStat k={demo ? "Demo balance" : "Balance"} v={bets.data?.balance != null ? usd(bets.data.balance) : "—"} className="hidden xl:flex" />
          <span className="flex-1" />
          <button
            type="button"
            onClick={cashAll}
            disabled={cashBlocked !== null || busy || !p.valued.length}
            title={cashBlocked ?? (demo ? "Demo cash-out at live prices" : "One wallet signature per bet")}
            className="btn bg-on-night px-[18px] py-2.5 text-[14px] leading-[17px] text-night hover:opacity-90"
          >
            <span>
              Cash out all · <span className="num">{usd(p.worth)}</span>
            </span>
          </button>
        </div>
      ) : null}

      {!desktop && panelProps ? <CashOutSheet {...panelProps} /> : null}
      {desktop && !wide && panelProps ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-a2" onClick={closePanel}>
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <CashOutPopover {...panelProps} className="relative" caretStyle={{ display: "none" }} />
          </div>
        </div>
      ) : null}
    </div>,
    undefined,
    mock ? p.open.length : undefined,
  );
}

function shell(node: React.ReactNode, variant?: "app", openBets?: number) {
  return (
    <>
      <Header {...(variant ? { variant } : {})} {...(openBets !== undefined ? { openBets } : {})} />
      <main id="main">{node}</main>
    </>
  );
}

function NightStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[12px] leading-[15px] text-on-night-2">{label}</dt>
      <dd className="num text-[14px] leading-[17px] text-on-night">{value}</dd>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
  subTone,
  first = false,
  className = "",
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "up" | "down";
  subTone?: "up" | "down";
  first?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-2 pb-5 pt-[22px] ${first ? "pl-0 pr-6" : "border-l border-line px-6"} ${className}`}>
      <dt className="t-stat-label">{label}</dt>
      <dd className={`t-kpi ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{value}</dd>
      <dd className={`text-[12px] leading-[15px] tracking-[0.01em] ${subTone === "up" ? "text-up-text" : subTone === "down" ? "text-down-text" : "text-ink-3"}`}>
        <Nums>{sub}</Nums>
      </dd>
    </div>
  );
}

function FilterChip({ pressed, onClick, label, count, icon }: { pressed: boolean; onClick: () => void; label: string; count: number; icon?: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`flex h-[30px] items-center gap-[7px] rounded-full px-3 text-[13px] leading-4 transition-colors ${pressed ? "bg-ink text-on-ink" : "text-ink-2 shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:text-ink"}`}
    >
      {icon}
      <span>
        <Nums>{label}</Nums>
      </span>
      <span className={`num text-[12px] leading-[15px] ${pressed ? "text-on-ink-2" : "text-ink-3"}`}>{count}</span>
    </button>
  );
}

function BarStat({ k, v, tone, className = "" }: { k: string; v: string; tone?: "up" | "down"; className?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span className="text-[12px] leading-[15px] text-on-night-2">{k}</span>
      <span className={`num text-[14px] leading-[17px] ${tone === "up" ? "text-up-night" : tone === "down" ? "text-down-night" : "text-on-night"}`}>{v}</span>
    </span>
  );
}

/** "Settled · filtered to JUP" empty state (rmDrl): artwork, copy, and a live suggestion on that market. */
function SettledEmpty({
  symbol,
  listed,
  market,
  onClear,
  filtered,
}: {
  symbol: string | null;
  /** False when the filtered symbol has no live market: the suggestion falls back to SOL and the CTA to all markets. */
  listed: boolean;
  market: MarketSummary | null;
  onClear: () => void;
  filtered: boolean;
}) {
  const s = symbol ?? "SOL";
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center gap-2.5">
        <span className="t-label">{filtered ? `Settled · Filtered to ${s}` : "Settled"}</span>
        <span aria-hidden="true" className="h-px flex-1 bg-line" />
      </div>
      <div className="flex flex-col items-center gap-10 rounded-[14px] border border-line bg-card p-7 lg:flex-row">
        <div className="h-[200px] w-full shrink-0 overflow-hidden rounded-[10px] lg:w-[300px]">
          <EmptyArt variant="small" className="size-full" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3.5">
          <p className="flex flex-wrap items-end gap-x-[9px] font-display text-[30px] leading-[30px] tracking-[-0.6px] text-ink">
            {filtered ? `No settled ${s} bets` : "No settled bets"} <span className="before-word">yet.</span>
          </p>
          <p className="max-w-[460px] text-[14px] leading-[1.5] text-ink-2">
            {listed ? "" : `${s} isn't open for bets on Before yet. `}When a{filtered ? ` ${s}` : ""} bet touches its target or its floor, it lands here with the touch price, the minute it
            happened and a Solscan receipt.
          </p>
          <div className="flex items-center gap-[18px] pt-1.5">
            <Link href={filtered && listed ? `/m/${s}` : "/markets"} className="btn btn-primary">
              {filtered && listed ? `Browse ${s} markets` : "Browse markets"}
            </Link>
            {filtered ? (
              <button type="button" onClick={onClear} className="text-[13px] font-medium leading-4 text-ink hover:underline hover:underline-offset-4">
                Clear filter
              </button>
            ) : null}
          </div>
        </div>
        {market ? <SuggestMini market={market} /> : <Shimmer className="h-[176px] w-full rounded-[10px] lg:w-[300px] lg:shrink-0" />}
      </div>
    </div>
  );
}

function BetsSkeleton() {
  return (
    <div className="page-app flex flex-col gap-[22px] pb-6 pt-[max(24px,env(safe-area-inset-top))] md:gap-10 md:pb-20 md:pt-10" aria-busy="true" aria-label="Loading your bets">
      {/* M7 (phones): title, night summary, segmented control, stacked bet cards: the same places the data lands. */}
      <div className="flex items-end justify-between md:hidden">
        <div className="flex flex-col gap-1">
          <Shimmer className="h-[17px] w-32 rounded-[4px]" />
          <p className="font-display text-[36px] leading-[1.05] tracking-[-1.1px] text-ink">My bets</p>
        </div>
        <span aria-hidden="true" className="size-10 rounded-full shadow-[inset_0_0_0_1px_var(--c-line-2)]" />
      </div>
      <div className="flex h-[170px] flex-col justify-between rounded-[14px] bg-night p-5 md:hidden">
        <div className="flex flex-col gap-2">
          <div className="h-[15px] w-36 animate-pulse rounded-[4px] bg-on-night/10" />
          <div className="h-11 w-44 animate-pulse rounded-[6px] bg-on-night/10" />
        </div>
        <div className="h-9 w-full animate-pulse rounded-[6px] bg-on-night/10" />
      </div>
      <Shimmer className="h-[46px] rounded-full md:hidden" />
      {[0, 1].map((i) => (
        <div key={i} className="flex h-[192px] flex-col gap-3.5 rounded-[14px] border border-line bg-card p-[18px] md:hidden">
          <Shimmer className="h-[22px] w-48 rounded-[4px]" />
          <Shimmer className="h-[22px] w-full rounded-[4px]" />
          <div className="mt-auto flex items-end justify-between">
            <Shimmer className="h-11 w-32 rounded-[6px]" />
            <Shimmer className="h-10 w-24 rounded-full" />
          </div>
        </div>
      ))}
      <div className="hidden flex-col gap-3.5 md:flex">
        <Shimmer className="h-3.5 w-44 rounded-[4px]" />
        <Shimmer className="h-14 w-full max-w-[650px] rounded-[8px]" />
        <Shimmer className="h-5 w-full max-w-[450px] rounded-[6px]" />
      </div>
      <Shimmer className="hidden h-[126px] border-y border-line-2 md:block" />
      <div className="hidden flex-col overflow-hidden rounded-[14px] border border-line bg-card md:flex">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex h-[127px] items-center gap-10 border-b border-line px-7 last:border-b-0">
            <Shimmer className="h-12 w-[260px] rounded-[8px]" />
            <Shimmer className="hidden h-12 flex-1 rounded-[8px] md:block" />
            <Shimmer className="h-9 w-24 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
