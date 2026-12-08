"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { MarketSummary, Quote, QuoteRequest, Timeframe } from "@/lib/api/types";
import { toQuoteRequestBody } from "@/lib/api/adapt";
import type { Source } from "@/lib/api/client";
import { level, pct, pctSigned, price, usd, usdShort } from "@/lib/format";
import { outcomeCopy } from "@/lib/outcomes";
import { useGeo } from "@/lib/geo/GeoProvider";
import { useCandles, useMarkets } from "@/lib/hooks/use-markets";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { useQuote } from "@/lib/hooks/use-quote";
import { chance, constrainLevel, headlineLevels, levelIssues, snap, type Direction, type Levels } from "@/lib/levels";
import { setupLine, setupState, type SetupState } from "@/lib/setup-cost";
import { useSession } from "@/lib/session/SessionProvider";
import { useBetAction } from "@/lib/session/use-bet-action";
import { useBalance } from "@/lib/wallet/use-balance";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { BetConfirm } from "../bet/BetConfirm";
import { WhyExplainer } from "../why/WhyExplainer";
import { BetPlaced, type PlacedBet } from "../bet/BetPlaced";
import { Arrow, ChevronUp } from "../bet/icons";
import { useTweenedNumber } from "../charts/use-tween";
import { LoaderChip, MarketPageSkeleton, OfflinePanel, StaleSpark, utcTime } from "../skeleton/Skeletons";
import { useOnline, useRetry } from "../skeleton/use-connection";
import { Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { ArrowLeft, Info, Layers, Minus, Plus } from "../ui/icons";
import { betButton, type BetButtonMode } from "./bet-button";
import { BetTicket, freshQuote, stopName, STAKE_MAX, STAKE_MIN } from "./BetTicket";
import { PriceChart } from "./PriceChart";
import { worstCaseLine } from "./ticket-lines";

/** The chart's window toggle (05 "Timeframe Toggle"): each window maps to a candle size and a bar count. */
const WINDOWS = [
  { id: "1H", tf: "1m", bars: 60, label: "1-hour" },
  { id: "4H", tf: "1m", bars: 240, label: "4-hour" },
  { id: "1D", tf: "5m", bars: 288, label: "24-hour" },
  { id: "1W", tf: "1h", bars: 168, label: "7-day" },
  { id: "1M", tf: "4h", bars: 180, label: "30-day" },
] as const satisfies readonly { id: string; tf: Timeframe; bars: number; label: string }[];
type WindowId = (typeof WINDOWS)[number]["id"];

const MOBILE_STAKES = [5, 10, 25, 50] as const;

/** Live marks every 2 s on this screen (the server caches the mark for 2 s). */
const LIVE_MS = 2_000;

/** 05 App — Market & Bet (+ 06 Confirm, 07 Placed; M4/M5/M6 on phones). State is mirrored in the URL. */
export function MarketScreen({ symbol }: { symbol: string }) {
  const markets = useMarkets(LIVE_MS);
  const market = markets.data?.markets.find((m) => m.symbol === symbol);
  // 13 "Phoenix is slow": up to 4 quiet retries (0.8 s → 6.4 s), counted down on the loading page.
  const marketsRetry = useRetry(markets, "markets", 4);
  const marketsFailed = marketsRetry.failed;

  if (marketsFailed) {
    return (
      <Problem
        title="Prices are unavailable right now"
        body="We couldn't reach the market data. Betting is paused until prices are back."
        action={
          <button type="button" className="btn btn-primary btn-lg" onClick={markets.reload}>
            Try again
          </button>
        }
      />
    );
  }
  if (markets.data && !market) {
    return (
      <Problem
        title={`${symbol} isn't a Before market yet`}
        body="For now you can bet on SOL, ETH and BTC, which trade around the clock on Phoenix."
        action={
          <Link href="/markets" className="btn btn-primary btn-lg">
            See markets
          </Link>
        }
      />
    );
  }
  if (!market) return <MarketPageSkeleton symbol={symbol} wait={marketsRetry.waiting} />;
  const solUsd = markets.data?.markets.find((m) => m.symbol === "SOL")?.mark;
  return <MarketLoaded market={market} marketsSource={markets.source} solUsd={solUsd} asOf={markets.data?.asOf} />;
}

function MarketLoaded({ market, marketsSource, solUsd, asOf }: { market: MarketSummary; marketsSource: Source | undefined; solUsd: number | undefined; asOf?: string | undefined }) {
  const { symbol, mark, tick, niceStep: step } = market;
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const desktop = useMediaQuery("(min-width: 768px)", true);
  const wallet = useWallet();
  const address = wallet.status === "connected" ? (wallet.account?.address ?? null) : null;
  const balanceState = useBalance(address);
  const session = useSession();
  // Demo mode: the ticket shows (and checks the stake against) the demo balance.
  const balance = session.kind === "demo" ? session.balance : (balanceState.data?.balance ?? null);
  // One-time Phoenix setup line: the server's onboarding state (GET /api/me/balance `registered`).
  const setup = setupState({ wallet: address, registered: balanceState.data?.registered, loading: balanceState.loading, error: balanceState.error });
  const geo = useGeo();
  // "Bet" (user fix #2): wallet → real flow, demo → demo flow, neither → the gate first.
  const betAction = useBetAction();
  const controller = betAction.driver;
  const state = betAction.state;

  const [direction, setDirection] = useState<Direction>(() => (search.get("d") === "down" ? "down" : "up"));
  const [levels, setLevels] = useState<Levels>(() => {
    const u = Number(search.get("u"));
    const l = Number(search.get("l"));
    if (u > mark && l > 0 && l < mark) return { upper: snap(u, tick), lower: snap(l, tick) };
    return headlineLevels(mark);
  });
  const [stake, setStake] = useState(() => {
    const s = Number(search.get("s"));
    return s >= STAKE_MIN && s <= STAKE_MAX ? s : 10;
  });
  const [win, setWin] = useState<WindowId>("1W");
  const windowDef = WINDOWS.find((w) => w.id === win) ?? WINDOWS[3];
  const candles = useCandles(symbol, windowDef.tf);
  const candlesFailed = useRetry(candles, `${symbol}:${windowDef.tf}`).failed;
  const online = useOnline();
  const [placed, setPlaced] = useState<PlacedBet | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  // "Why X%?" explainer (17 Why modal / M11 sheet); `?why=1` deep-links it.
  const [whyOpen, setWhyOpen] = useState(() => search.get("why") === "1");
  const openWhy = useCallback(() => setWhyOpen(true), []);
  // The chance the open explainer explains for these prices (its title): the ticket holds on it.
  const [explained, setExplained] = useState<number | null>(null);
  const signStarted = useRef<number | null>(null);

  // Mirror the bet in the URL (shareable, survives reload) without adding history entries.
  useEffect(() => {
    const id = window.setTimeout(() => {
      const q = new URLSearchParams({ u: String(levels.upper), l: String(levels.lower), d: direction, s: String(stake) });
      router.replace(`${pathname}?${q.toString()}`, { scroll: false });
    }, 400);
    return () => window.clearTimeout(id);
  }, [levels, direction, stake, pathname, router]);

  const issues = levelIssues(symbol, mark, levels);
  const req: QuoteRequest | null = issues.length === 0 ? { symbol, direction, upper: levels.upper, lower: levels.lower, stake } : null;
  const quote = useQuote(req);
  // The flipped bet, for the direction helper ("Floor first flips the bet: 68.1% chance, $10 → $14.69 back").
  const flipQuote = useQuote(req && desktop ? { ...req, direction: direction === "up" ? "down" : "up" } : null);
  const q = quote.data;
  const fresh = freshQuote(q, symbol, direction, levels, stake);
  // One chance everywhere on the screen: the engine's (and the price it was computed at) while its
  // quote matches the levels, so the figure, "b ÷ (a + b)", the FAQ and "Why X%?" agree; the
  // instant chance from the live mark only while a new quote is on its way.
  // While "Why X%?" is open the screen holds on the number it explains (one number everywhere; a
  // replay at the live price moves them together), with the price that gives it for "b ÷ (a + b)".
  const held = whyOpen && explained !== null ? explained : null;
  const heldMark = held === null ? null : direction === "up" ? levels.lower + held * (levels.upper - levels.lower) : levels.upper - held * (levels.upper - levels.lower);
  const quoteMark = fresh ? fresh.mark : mark;
  const chanceMark = heldMark ?? quoteMark;
  const live = held ?? (fresh ? fresh.chance : chance(mark, levels, direction));
  const { target, stop } = direction === "up" ? { target: levels.upper, stop: levels.lower } : { target: levels.lower, stop: levels.upper };

  const onLevels = useCallback(
    (next: Levels) => setLevels({ upper: constrainLevel("upper", next.upper, mark, tick), lower: constrainLevel("lower", next.lower, mark, tick) }),
    [mark, tick],
  );
  const onChartLevels = useCallback((next: Levels) => setLevels(next), []);

  // The flow: remember when signing started; on success show 07 "You're in." and close the sheet.
  useEffect(() => {
    if (state.step === "signing" || state.step === "sending") signStarted.current ??= Date.now();
    if (state.step === "idle") signStarted.current = null;
    if (state.step === "success") {
      const started = signStarted.current;
      setPlaced({ built: state.built, result: state.result, bet: state.bet, confirmedMs: started ? Date.now() - started : null, at: Date.now() });
      controller?.close();
      window.scrollTo({ top: 0 });
    }
  }, [state, controller]);

  const blocked = fresh?.guard.level === "block";
  const canBet = !!fresh && !blocked && !quote.error && quote.source !== "mock" && !geo.loading && online;
  const { bet: placeBet, busy: betBusy } = betAction;
  const startBet = useCallback(() => {
    if (!canBet || betBusy) return;
    void placeBet(toQuoteRequestBody({ symbol, direction, upper: levels.upper, lower: levels.lower, stake }));
  }, [canBet, betBusy, placeBet, symbol, direction, levels, stake]);

  // Keyboard (05 "Keyboard Hints"): ↑↓ target, ⇧↑↓ the other price, F flip, 1–4 stake, ↵ bet, ? help.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || placed || whyOpen || state.step !== "idle") return;
      if (t && (t.closest("input, textarea, select, button, a, [role=slider], [contenteditable=true], dialog") || t.isContentEditable)) return;
      const key = e.key;
      const targetWhich = direction === "up" ? "upper" : "lower";
      const stopWhich = direction === "up" ? "lower" : "upper";
      if (key === "ArrowUp" || key === "ArrowDown") {
        const which = e.shiftKey ? stopWhich : targetWhich;
        const next = levels[which] + (key === "ArrowUp" ? step : -step);
        setLevels((l) => ({ ...l, [which]: constrainLevel(which, next, mark, step) }));
      } else if (key === "f" || key === "F") setDirection((d) => (d === "up" ? "down" : "up"));
      else if (/^[1-4]$/.test(key)) setStake([10, 25, 50, 100][Number(key) - 1] ?? 10);
      else if (key === "Enter") startBet();
      else if (key === "w" || key === "W") setWhyOpen(true);
      else if (key === "?") setShortcuts((s) => !s);
      else if (key === "Escape") setShortcuts(false);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [direction, levels, mark, step, startBet, placed, whyOpen, state.step]);

  const quoteFor = (x: Quote | undefined) => (x ? { target: x.outcomes.getBackIfTarget, stop: x.outcomes.getBackIfStop } : undefined);
  const getBack = quoteFor(fresh ?? q);
  const notes = getBack
    ? {
        target: (
          <>
            {level(target)} first <Arrow /> {outcomeCopy(stake, { getBackIfTarget: getBack.target, getBackIfStop: getBack.stop }).right} · get back {usd(getBack.target)}
          </>
        ),
        stop: (
          <>
            {level(stop)} first <Arrow /> {outcomeCopy(stake, { getBackIfTarget: getBack.target, getBackIfStop: getBack.stop }).wrong} · get back {usd(getBack.stop)}
          </>
        ),
      }
    : undefined;

  if (placed) {
    return (
      <BetPlaced
        placed={placed}
        mark={mark}
        tick={tick}
        onAnother={() => {
          setPlaced(null);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  const walletName = betAction.mode === "demo" ? "Demo" : (wallet.connector?.name ?? "your wallet");
  const confirm = controller ? (
    <BetConfirm
      controller={controller}
      state={state}
      symbol={symbol}
      mark={mark}
      tick={tick}
      levels={levels}
      direction={direction}
      stake={stake}
      quote={fresh ?? q}
      walletName={walletName}
      walletAddress={address}
      onWhy={openWhy}
      solUsd={solUsd}
    />
  ) : null;

  // 13 Offline: "stale data greyed · actions off" — no Bet until the connection is back.
  const action = (size: "lg" | "xl") => (
    <BetAction size={size} mode={betAction.mode} stake={stake} online={online} canBet={canBet} busy={betBusy} mockSource={quote.source === "mock"} onBet={startBet} />
  );

  const why = (
    <WhyExplainer
      open={whyOpen}
      onClose={() => {
        setWhyOpen(false);
        setExplained(null);
      }}
      onExplained={setExplained}
      symbol={symbol}
      direction={direction}
      upper={levels.upper}
      lower={levels.lower}
      stake={stake}
      quote={fresh ?? q}
      mark={quoteMark}
      tick={tick}
      chance={live}
      onUsePrices={onLevels}
    />
  );

  // 13 "Offline Panel": the last mark stays on screen, greyed; betting waits for the connection.
  const offline = online ? null : (
    <OfflinePanel
      body={
        <>
          Showing the last Phoenix mark: {symbol} {price(mark, tick)}
          {utcTime(asOf, false) ? ` at ${utcTime(asOf, false)}` : ""}. Your open bets keep running on-chain; betting resumes when you&apos;re back.
        </>
      }
      spark={<StaleSpark values={market.closes} />}
    />
  );

  if (!desktop) {
    return (
      <>
        {offline ? <div className="px-5 pt-4">{offline}</div> : null}
        <MobileMarket
          market={market}
          levels={levels}
          direction={direction}
          stake={stake}
          liveChance={live}
          quote={q}
          fresh={!!fresh}
          balance={balance}
          candles={candles.data?.candles ?? null}
          candlesError={candlesFailed}
          onLevels={onChartLevels}
          onDirection={setDirection}
          onStake={setStake}
          onWhy={openWhy}
          action={action("xl")}
          setup={session.kind === "demo" ? "none" : setup}
          solUsd={solUsd}
        />
        {confirm}
        {why}
      </>
    );
  }

  const change = market.change24h;
  return (
    <div className="mx-auto w-full max-w-[1440px] px-5 pb-8 pt-7 md:px-8">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-stretch">
        {/* Market column */}
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-center gap-4">
              <span aria-hidden="true" className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-ink font-display text-[26px] leading-none text-on-ink">
                {symbol.charAt(0)}
              </span>
              <div className="flex flex-col gap-1">
                <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px] leading-4">
                  <Link href="/markets" className="text-ink-3 hover:text-ink">
                    Markets
                  </Link>
                  <span aria-hidden="true" className="text-ink-3">
                    /
                  </span>
                  <span className="font-medium text-ink-2">
                    {symbol} · {market.name}
                  </span>
                </nav>
                <div className="flex items-end gap-3.5">
                  <h1 className="text-[44px] leading-none tracking-[-1.3px] text-ink">
                    <span className="sr-only">{symbol} mark price </span>
                    <span className="num">
                      <LivePrice value={mark} tick={tick} />
                    </span>
                  </h1>
                  <span className={`pb-px text-[13px] leading-4 ${changeTone(change)}`}>
                    <span className="num">{pctSigned(change, 2)}</span> 24h
                  </span>
                  <MockBadgeInline source={marketsSource} />
                </div>
              </div>
            </div>
            <div role="radiogroup" aria-label="Chart window" className="flex gap-0.5 rounded-field border border-line bg-card p-[3px]">
              {WINDOWS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  role="radio"
                  aria-checked={win === w.id}
                  onClick={() => setWin(w.id)}
                  className={`h-[27px] rounded-[7px] px-[13px] text-[12px] leading-[15px] transition-colors ${win === w.id ? "bg-ink text-on-ink" : "text-ink-2 hover:bg-ink-a1"}`}
                >
                  {w.id}
                </button>
              ))}
            </div>
          </header>

          {offline}

          <section aria-label={`${symbol} price chart`} className={online ? undefined : "opacity-55 transition-opacity"} inert={!online}>
            {candles.data ? (
              <PriceChart
                className="h-[520px] lg:h-[640px]"
                symbol={symbol}
                timeframe={windowDef.tf}
                visibleBars={windowDef.bars}
                windowLabel={windowDef.label}
                candles={candles.data.candles}
                mark={mark}
                tick={tick}
                step={step}
                levels={levels}
                direction={direction}
                onLevelsChange={onChartLevels}
                notes={notes}
              />
            ) : candlesFailed ? (
              <div className="flex h-[520px] flex-col items-center justify-center gap-3 rounded-card border border-line bg-card text-center lg:h-[640px]">
                <p className="text-[14px] text-ink-2">The chart couldn&apos;t load. Your bet still uses the live price above.</p>
                <button type="button" className="btn btn-paper" onClick={candles.reload}>
                  Try again
                </button>
              </div>
            ) : (
              <div className="flex h-[520px] items-center justify-center rounded-card border border-line bg-card lg:h-[640px]">
                <ChartLoading symbol={symbol} />
              </div>
            )}
          </section>

          {/* Market stats (88 px row) */}
          <dl className="grid min-h-[88px] grid-cols-2 items-center gap-y-4 px-1 py-3 md:grid-cols-4">
            <Stat label="24h range" value={market.low24h && market.high24h ? `${price(market.low24h, tick)} – ${price(market.high24h, tick)}` : "—"} />
            <Stat label="To target" value={`${target >= mark ? "+" : "−"}${price(Math.abs(target - mark), tick)} · ${pctSigned(target / mark - 1)}`} tone="up" />
            <Stat label={`To ${stopName(direction).toLowerCase()}`} value={`${stop >= mark ? "+" : "−"}${price(Math.abs(stop - mark), tick)} · ${pctSigned(stop / mark - 1)}`} tone="down" />
            <Stat label="Settles on" value="Phoenix mark · Solana" />
          </dl>

          <ChanceFaq symbol={symbol} mark={chanceMark} tick={tick} levels={levels} direction={direction} chanceNow={live} stake={stake} getBack={getBack} />

          <KeyboardHints other={stopName(direction).toLowerCase()} open={shortcuts} onToggle={() => setShortcuts((s) => !s)} />
        </div>

        {/* Ticket */}
        {/* Offline: the last quote stays readable but greyed and inert (13 "stale data greyed · actions off"). */}
        <div id="ticket" className={`w-full shrink-0 lg:w-[400px] ${online ? "" : "opacity-55 transition-opacity"}`} inert={!online}>
          <BetTicket
            className="h-full"
            symbol={symbol}
            mark={mark}
            tick={tick}
            step={step}
            levels={levels}
            direction={direction}
            stake={stake}
            liveChance={live}
            chanceMark={chanceMark}
            quote={q}
            flipQuote={flipQuote.data}
            quoteSource={quote.source}
            quoteError={quote.error}
            quoteLoading={quote.loading}
            balance={balance}
            levelHint={issues[0]?.message}
            onLevels={onLevels}
            onDirection={setDirection}
            onStake={setStake}
            onWhy={openWhy}
            solUsd={solUsd}
            setup={setup}
            demo={session.kind === "demo"}
            stakeInputId="stake-input"
            action={action("lg")}
          />
        </div>
      </div>
      {confirm}
      {why}
    </div>
  );
}

function MockBadgeInline({ source }: { source: Source | undefined }) {
  if (source !== "mock") return null;
  return <span className="rounded-full bg-ink-a1 px-2 py-0.5 font-mono text-[10px] text-ink-2">example data</span>;
}

/**
 * The ticket's one button (05 "Bet Button" / M4 58 px). Always "Bet $X" and pressable without a
 * wallet (user fix #2): the press routes through useBetAction, which opens the gate ("Connect
 * wallet" / "Try demo") when there is no session. Demo mode says so on the button.
 */
function BetAction({
  size,
  mode,
  stake,
  online,
  canBet,
  busy,
  mockSource,
  onBet,
}: {
  size: "lg" | "xl";
  mode: BetButtonMode;
  stake: number;
  online: boolean;
  canBet: boolean;
  busy: boolean;
  mockSource: boolean;
  onBet: () => void;
}) {
  const cls = size === "xl" ? "btn btn-primary btn-xl h-[58px] w-full" : "btn btn-primary btn-lg h-12 w-full";
  const v = betButton({ mode, stake, online, canBet, busy });
  return (
    <button
      id="bet-action"
      type="button"
      className={cls}
      disabled={v.disabled}
      title={mockSource ? "Example data: bets need the live API." : v.hint}
      aria-haspopup={mode === "none" ? "dialog" : undefined}
      onClick={onBet}
    >
      <span>
        <Nums>{v.label}</Nums>
      </span>
    </button>
  );
}

/**
 * The mark, steady in ink (req. B: the page's main number must not keep changing colour). On a tick
 * only the digits that changed ("$61.4|2") take a soft sage/clay tint for 600 ms, so the eye still
 * catches the move without the whole 44 px figure flickering.
 */
function LivePrice({ value, tick }: { value: number; tick: number }) {
  const text = price(value, tick);
  const [last, setLast] = useState({ value, text, at: text.length, dir: 0, n: 0 });
  if (last.text !== text) {
    let i = 0;
    while (i < text.length && i < last.text.length && text[i] === last.text[i]) i++;
    setLast({ value, text, at: i, dir: value > last.value ? 1 : -1, n: last.n + 1 });
  }
  const at = last.text === text ? last.at : text.length;
  return (
    <span className="tabular-nums">
      {text.slice(0, at)}
      {at < text.length ? (
        <span
          key={last.n}
          className={last.dir ? "value-flash" : undefined}
          style={{ ["--flash" as string]: `color-mix(in oklab, ${last.dir > 0 ? "var(--c-up-text)" : "var(--c-down-text)"} 75%, var(--c-ink))`, animationDuration: "600ms" }}
        >
          {text.slice(at)}
        </span>
      ) : null}
    </span>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-[12px] leading-[15px] text-ink-3">{label}</dt>
      <dd className={`text-[13px] leading-4 tabular-nums ${tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}`}>
        <Nums>{value}</Nums>
      </dd>
    </div>
  );
}

function ChanceFaq({
  symbol,
  mark,
  tick,
  levels,
  direction,
  chanceNow,
  stake,
  getBack,
}: {
  symbol: string;
  mark: number;
  tick: number;
  levels: Levels;
  direction: Direction;
  chanceNow: number;
  stake: number;
  getBack: { target: number; stop: number } | undefined;
}) {
  const { target, stop } = direction === "up" ? { target: levels.upper, stop: levels.lower } : { target: levels.lower, stop: levels.upper };
  const a = Math.abs(target - mark);
  const b = Math.abs(mark - stop);
  const range = a + b;
  const c = Number.isFinite(chanceNow) ? pct(chanceNow) : "—";
  const stopWord = stopName(direction).toLowerCase();
  const share = range > 0 ? b / range : 0.5;
  const n = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <div className="border-t border-line">
      <details id="why-chance" open className="group scroll-mt-24 border-b border-line px-1 py-[18px]">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">
          <span className="font-display text-[20px] leading-[1.2] tracking-[-0.2px] text-ink">
            Why is the chance <span className="num">{c}</span>?
          </span>
          <Minus size={16} className="hidden text-ink-2 group-open:block" />
          <Plus size={16} className="text-ink-3 group-open:hidden" />
        </summary>
        <div className="mt-3 flex flex-col gap-6 px-0 xl:flex-row xl:gap-10">
          <p className="flex-1 text-[13px] leading-[1.55] text-ink-2">
            <Nums>
            {symbol} is {price(a, tick)} {target > mark ? "below" : "above"} your target and {price(b, tick)} {stop < mark ? "above" : "below"} your {stopWord} — {price(range, tick)} between the two lines. If
            the next move is as likely to be up as down, the chance of touching {level(target)} first is the {stopWord} gap over the full range. Nobody sets these odds; the distance does.
            {getBack ? ` It’s also why ${usdShort(stake)} pays ${usd(getBack.target)} if ${level(target)} comes first (${usd(getBack.stop)} back if ${level(stop)} does), after fees.` : ""}
            </Nums>
          </p>
          <div className="flex w-full flex-col gap-2 xl:w-[340px] xl:shrink-0">
            <div className="flex h-2.5 gap-0.5" aria-hidden="true">
              <span className="rounded-l-[5px] bg-up transition-[width] duration-300" style={{ width: `${share * 100}%` }} />
              <span className="flex-1 rounded-r-[5px] bg-down-soft" />
            </div>
            <div className="flex justify-between whitespace-pre text-[12px] leading-[15px] text-ink-2">
              <span>
                <Nums>{`b  ${price(b, tick)} to ${stopWord}`}</Nums>
              </span>
              <span>
                <Nums>{`a  ${price(a, tick)} to target`}</Nums>
              </span>
            </div>
            <p className="pt-2 font-mono text-[12px] leading-4 text-ink">
              b ÷ (a + b) = {n(b)} ÷ {n(range)} = {c}
            </p>
          </div>
        </div>
      </details>
      <FaqItem q="Where does the price come from?">
        From Phoenix, Solana&apos;s on-chain order book. Your bet settles when Phoenix&apos;s mark price for {symbol} touches one of your two prices. Phoenix fires the exit order;
        Before runs no resolution step and holds no funds.
      </FaqItem>
      <FaqItem q={`What happens to my ${usdShort(stake)} in between?`}>
        It sits in its own isolated Phoenix account, separate from everything else. You can watch the live chance and cash out at any time at the live value. When a price is
        touched, the proceeds go to your Before balance; withdrawing to your wallet costs a $0.50 Phoenix fee.
      </FaqItem>
    </div>
  );
}

function FaqItem({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="group border-b border-line px-1 py-3.5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[14px] leading-[17px] text-ink [&::-webkit-details-marker]:hidden">
        <span>
          <Nums>{q}</Nums>
        </span>
        <Minus size={16} className="hidden text-ink-2 group-open:block" />
        <Plus size={16} className="text-ink-3 group-open:hidden" />
      </summary>
      <p className="mt-3 max-w-[640px] text-[13px] leading-[1.55] text-ink-2">
        <Nums>{children}</Nums>
      </p>
    </details>
  );
}

function Keycap({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-xs border border-line-2 bg-card px-1.5 font-mono text-[12px] leading-4 text-ink-2">{children}</kbd>
  );
}

function KeyboardHints({ other, open, onToggle }: { other: string; open: boolean; onToggle: () => void }) {
  return (
    <div className="relative mt-auto hidden items-center gap-[22px] px-1 pt-10 md:flex">
      <span className="text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-3">Tip</span>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-haspopup="dialog" className="group flex items-center gap-1 rounded-xs">
        <Keycap>?</Keycap>
        <span className="text-[12px] leading-[15px] text-ink-3 group-hover:text-ink">shows every keyboard shortcut</span>
      </button>
      {open ? (
        <div role="dialog" aria-label="Keyboard shortcuts" className="absolute bottom-8 left-0 z-20 w-[320px] rounded-md border border-line-2 bg-card p-4 shadow-popover">
          <p className="pb-2 text-[13px] font-medium leading-4 text-ink">Keyboard shortcuts</p>
          <ul className="flex flex-col gap-2 text-[12px] leading-4 text-ink-2">
            <li className="flex items-center gap-2"><Keycap>↑</Keycap><Keycap>↓</Keycap> move the target one step</li>
            <li className="flex items-center gap-2"><Keycap>⇧</Keycap><Keycap>↑</Keycap><Keycap>↓</Keycap> move the {other} one step</li>
            <li className="flex items-center gap-2"><Keycap>F</Keycap> flip which price must come first</li>
            <li className="flex items-center gap-2"><Keycap>1</Keycap>–<Keycap>4</Keycap> <span><Nums>stake $10, $25, $50, $100</Nums></span></li>
            <li className="flex items-center gap-2"><Keycap>W</Keycap> why this chance</li>
            <li className="flex items-center gap-2"><Keycap>↵</Keycap> place the bet (you review it first)</li>
            <li className="flex items-center gap-2"><Keycap>?</Keycap> show or hide this list</li>
          </ul>
          <p className="pt-2 text-[12px] leading-4 text-ink-3">On a chart handle: ↑ ↓ one step, ⇧ ten steps, ⌥ one tick.</p>
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------------------- phone (M4)

function MobileMarket({
  market,
  levels,
  direction,
  stake,
  liveChance,
  quote,
  fresh,
  balance,
  candles,
  candlesError,
  onLevels,
  onDirection,
  onStake,
  onWhy,
  action,
  setup = "none",
  solUsd,
}: {
  market: MarketSummary;
  levels: Levels;
  direction: Direction;
  stake: number;
  liveChance: number;
  quote: Quote | undefined;
  fresh: boolean;
  balance: number | null;
  candles: Parameters<typeof PriceChart>[0]["candles"] | null;
  candlesError: boolean;
  onLevels: (l: Levels) => void;
  onDirection: (d: Direction) => void;
  onStake: (s: number) => void;
  onWhy: () => void;
  action: ReactNode;
  setup?: SetupState;
  solUsd?: number | undefined;
}) {
  const { symbol, mark, tick, niceStep: step } = market;
  const router = useRouter();
  const shown = useTweenedNumber(liveChance, 380);
  const [hood, setHood] = useState(false);
  const [custom, setCustom] = useState(false);
  const { target, stop } = direction === "up" ? { target: levels.upper, stop: levels.lower } : { target: levels.lower, stop: levels.upper };
  const o = quote?.outcomes;
  const c = Number.isFinite(shown) ? pct(shown) : "—";
  const isCustom = custom || !MOBILE_STAKES.includes(stake as (typeof MOBILE_STAKES)[number]);
  const oneIn = liveChance > 0 ? Math.max(1, Math.round(1 / liveChance)) : null;
  const loss = o ? stake - o.getBackIfStop : null;
  const oc = o ? outcomeCopy(stake, o) : null;
  const worst = worstCaseLine(direction, stake);
  const once = setupLine(setup, solUsd ?? (symbol === "SOL" ? mark : undefined));
  return (
    <div className="flex flex-col gap-[15px] px-5 pb-[168px] pt-[max(8px,env(safe-area-inset-top))]">
      {/* M4 "Bet Header": back · asset + live price · why */}
      <header className="flex items-center justify-between">
        <button type="button" aria-label="Back" onClick={() => (window.history.length > 1 ? router.back() : router.push("/markets"))} className="flex size-10 items-center justify-center rounded-full border border-line-2 text-ink">
          <ArrowLeft size={18} />
        </button>
        <div className="flex flex-col items-center gap-0.5">
          <h1 className="flex items-center gap-2">
            <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-ink font-display text-[12px] leading-none text-on-ink">
              {symbol.charAt(0)}
            </span>
            <span className="text-[16px] font-semibold leading-[19px] text-ink">{symbol}</span>
          </h1>
          <p className="num flex items-center gap-1.5 text-[12px] leading-[15px]">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-up" />
            <span className="text-ink-2">{price(mark, tick)}</span>
            <span className={changeTone(market.change24h)}>{pctSigned(market.change24h, 2)}</span>
          </p>
        </div>
        <button type="button" aria-label={`Why ${c}?`} aria-haspopup="dialog" onClick={onWhy} className="flex size-10 items-center justify-center rounded-full border border-line-2 text-ink">
          <Info size={18} />
        </button>
      </header>

      {/* Chart block (350 × 196 field + 24 px axis row) */}
      <section aria-label={`${symbol} price chart`} className="flex flex-col gap-2">
        {candles ? (
          <PriceChart compact className="h-[196px]" symbol={symbol} timeframe="1h" visibleBars={168} windowLabel="7-day" candles={candles} mark={mark} tick={tick} step={step} levels={levels} direction={direction} onLevelsChange={onLevels} />
        ) : (
          <div className="flex h-[196px] items-center justify-center rounded-field border border-line bg-card">
            {candlesError ? (
              <span className="rounded-full bg-glass px-3 py-1.5 text-[12px] leading-[15px] text-ink-2">Chart unavailable · the live price above still works</span>
            ) : (
              <ChartLoading symbol={symbol} />
            )}
          </div>
        )}
        <div className="relative h-6 border-t border-line font-mono text-[11px] leading-[14px] text-ink-3" aria-hidden="true">
          <span className="absolute left-0 top-2">7d ago</span>
          <span className="absolute top-2" style={{ left: "37.4%" }}>
            3d ago
          </span>
          <span className="absolute top-2" style={{ left: "71.4%" }}>
            now
          </span>
          <span className="absolute right-1.5 top-2 text-ink-2">drag ⇅</span>
        </div>
      </section>

      {/* Question */}
      <div className="flex flex-col gap-1">
        <p className="flex items-center justify-between text-[14px] leading-[17px] text-ink-3">
          Will {symbol} hit
          <button
            type="button"
            onClick={() => onDirection(direction === "up" ? "down" : "up")}
            className="-my-2 py-2 text-[12px] leading-[15px] text-ink-2 underline-offset-2 hover:underline"
            aria-label={`Flip: bet on ${level(stop)} first instead`}
          >
            ⇄ <span className="num">{level(stop)}</span> first instead
          </button>
        </p>
        <p className="font-display text-[40px] leading-none tracking-[-1.2px]">
          <span className="num text-up">{level(target)}</span> <span className="before-word">before</span>{" "}
          <span className="text-down">
            <span className="num">{level(stop)}</span>?
          </span>
        </p>
      </div>

      {/* Stats: Chance · If right · If wrong */}
      <div className={`grid grid-cols-3 gap-3 border-y border-line py-2.5`} aria-live="polite">
        <div className="flex flex-col gap-1">
          <p className="text-[13px] leading-4 text-ink-3">Chance</p>
          <p className="num text-[34px] leading-none tracking-[-0.8px] text-ink">{c}</p>
        </div>
        <div className={`flex flex-col gap-1 transition-opacity ${fresh ? "" : "opacity-60"}`}>
          <p className="text-[13px] leading-4 text-ink-3">If right</p>
          <p className="num text-[24px] font-medium leading-6 tracking-[-0.24px] text-up">{oc ? oc.right : "—"}</p>
          <p className="text-[12px] leading-[15px] text-ink-3">
            <Nums>{oc ? `get back ${oc.backRight}` : "quoting…"}</Nums>
          </p>
        </div>
        <div className={`flex flex-col gap-1 transition-opacity ${fresh ? "" : "opacity-60"}`}>
          <p className="text-[13px] leading-4 text-ink-3">If wrong</p>
          <p className="num text-[24px] font-medium leading-6 tracking-[-0.24px] text-down">{oc ? oc.wrong : "—"}</p>
          <p className="text-[12px] leading-[15px] text-ink-3">
            <Nums>{oc ? `get back ${oc.backWrong}` : ""}</Nums>
          </p>
        </div>
      </div>

      {/* Why the chance (M4 "Why Chance Strip"): opens the explainer sheet */}
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onWhy}
        className="flex h-[52px] items-center gap-3 rounded-btn border border-line-2 bg-card p-1.5 text-left transition-colors hover:border-ink"
      >
        <span className="flex w-[120px] shrink-0 flex-col gap-[3px]">
          <span className="text-[13px] font-medium leading-4 text-ink">
            Why <span className="num">{c}</span>? <Arrow spoken="" />
          </span>
          <span className="text-[12px] leading-[1.3] text-ink-2">
            <Nums>{oneIn ? `1 in ${oneIn} paths hit ${level(target)} first` : "From the distance to each price"}</Nums>
          </span>
        </span>
        <Grain fill="mBet.pathsFirstTouch" uniforms={{ u_chance: Number.isFinite(liveChance) ? liveChance : 0.5 }} className="h-10 min-w-0 flex-1 border border-line" radius={10} />
      </button>

      {/* Stake */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between">
          <p className="text-[13px] leading-4 text-ink-3">Stake</p>
          <p className="text-[12px] leading-[15px] text-ink-3">
            <Nums>{balance !== null ? `Balance ${usd(balance)}` : `${usdShort(STAKE_MIN)} to ${usdShort(STAKE_MAX)}`}</Nums>
          </p>
        </div>
        <div className="flex gap-2" role="group" aria-label="Stake">
          {MOBILE_STAKES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={!isCustom && stake === s}
              onClick={() => {
                setCustom(false);
                onStake(s);
              }}
              className={`num h-[42px] flex-1 rounded-full text-[14px] font-medium leading-[17px] ${!isCustom && stake === s ? "bg-ink text-on-ink" : "border border-line bg-card text-ink"}`}
            >
              ${s}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={isCustom}
            onClick={() => setCustom(true)}
            className={`h-[42px] flex-1 rounded-full text-[13px] font-medium leading-4 ${isCustom ? "bg-ink text-on-ink" : "border border-line bg-card text-ink"}`}
          >
            Custom
          </button>
        </div>
        {isCustom ? <MobileStakeInput value={stake} onCommit={onStake} /> : null}
      </div>

      {/* Always-visible cost lines (items 13 + 14): the gap worst case and, for a real first bet, the one-time setup rent. Never behind "Under the hood". */}
      <dl className="flex flex-col border-y border-line" aria-label="Worst case and one-time costs">
        <TicketLine label={worst.label} sub={worst.sub} value={worst.value} valueSub="your whole stake, never more" tone="down" />
        {once ? <TicketLine label={once.label} sub={once.sub} value={once.value} valueSub={once.valueSub} /> : null}
      </dl>

      {/* Under the hood */}
      <div className="flex flex-col gap-2">
        <button type="button" aria-expanded={hood} onClick={() => setHood((h) => !h)} className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[14px] leading-[17px] text-ink-2">
            <Layers size={15} />
            Under the hood
          </span>
          <span className="flex items-center gap-1.5 text-[12px] leading-[15px] text-ink-3">
            <span>
              fees + funding <span className="num">{o ? usd(o.cost) : "—"}</span>
            </span>
            <ChevronUp size={16} className={`text-ink-2 transition-transform ${hood ? "" : "rotate-180"}`} />
          </span>
        </button>
        {hood && quote ? <HoodLegs quote={quote} symbol={symbol} direction={direction} target={target} stop={stop} stake={stake} /> : null}
      </div>

      {/* Action bar (M4 "Bet Action Bar": 14/20/30, 58 px button, note 12) */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2.5 bg-canvas px-5 pb-[max(30px,env(safe-area-inset-bottom))] pt-3.5">
        {action}
        <p className="text-center text-[12px] leading-[15px] text-ink-3">
          <Nums>{loss !== null ? `Usually −${usd(loss)} if ${level(stop)} comes first · cash out anytime` : "Never lose more than your stake · cash out anytime"}</Nums>
          <br />
          <Nums>{worst.text}</Nums>, never more
        </p>
      </div>
    </div>
  );
}

/** "Under the hood · one Phoenix order" legs (M5), Inter 12 rows. */
export function HoodLegs({
  quote,
  symbol,
  direction,
  target,
  stop,
  stake,
}: {
  quote: Quote;
  symbol: string;
  direction: Direction;
  target: number;
  stop: number;
  stake: number;
}) {
  const o = quote.outcomes;
  const rows: [string, string, "up" | "down" | null][] = [
    [`Isolated ${direction === "up" ? "long" : "short"} · ${o.leverage.toFixed(1)}×`, `margin ${usd(stake)}`, null],
    ["Notional", usd(o.notional), null],
    [`Take-profit ${price(target, quote.tick)}`, `+${usd(o.win)}`, "up"],
    [`Stop-loss ${price(stop, quote.tick)}`, `−${usd(o.loss)}`, "down"],
    ["Fees + funding · Phoenix", usd(o.cost), null],
  ];
  return (
    <div className="flex flex-col" aria-label={`The Phoenix order behind this ${symbol} bet`}>
      {rows.map(([k, v, tone], i) => (
        <div key={k} className={`flex items-center justify-between py-1.5 text-[12px] leading-[15px] ${i ? "border-t border-line" : ""}`}>
          <span className="text-ink-2">
            <Nums>{k}</Nums>
          </span>
          <span className={tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}>
            <Nums>{v}</Nums>
          </span>
        </div>
      ))}
    </div>
  );
}

/** One always-visible mobile ticket line (label + sub left, value + sub right), the M4 12 px row style. */
function TicketLine({ label, sub, value, valueSub, tone }: { label: string; sub: string; value: string; valueSub: string; tone?: "down" }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 [&+&]:border-t [&+&]:border-line">
      <dt className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13px] leading-4 text-ink">{label}</span>
        <span className="text-[12px] leading-[15px] text-ink-3">
          <Nums>{sub}</Nums>
        </span>
      </dt>
      <dd className="flex shrink-0 flex-col items-end gap-0.5 text-right">
        <span className={`text-[13px] font-medium leading-4 ${tone === "down" ? "text-down-text" : "text-ink"}`}>
          <Nums>{value}</Nums>
        </span>
        <span className="text-[12px] leading-[15px] text-ink-3">
          <Nums>{valueSub}</Nums>
        </span>
      </dd>
    </div>
  );
}

function MobileStakeInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft.replace(/[$,\s]/g, ""));
    setDraft(null);
    if (Number.isFinite(v)) onCommit(Math.min(STAKE_MAX, Math.max(STAKE_MIN, Math.round(v * 100) / 100)));
  };
  return (
    <label className="flex h-[46px] items-center gap-2 rounded-field bg-raised px-3.5 shadow-[inset_0_0_0_1px_var(--c-ink)]">
      <span className="num text-[22px] leading-none text-ink-3">$</span>
      <input
        inputMode="decimal"
        autoComplete="off"
        aria-label={`Stake, ${usdShort(STAKE_MIN)} to ${usdShort(STAKE_MAX)}`}
        className="num w-full min-w-0 bg-transparent text-[22px] leading-none text-ink outline-none"
        value={draft ?? value.toFixed(2)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
      <span className="font-mono text-[11px] text-ink-3">USDC</span>
    </label>
  );
}

/** The chart's loading note (13 "Loader" chip over the shimmer field), so a slow candle fetch never looks broken. */
function ChartLoading({ symbol }: { symbol: string }) {
  return (
    <LoaderChip
      label={`Fetching the Phoenix ${symbol} chart…`}
      steps={[
        { label: "Market", done: true },
        { label: "Live mark", done: true },
        { label: "Chart", done: false },
      ]}
    />
  );
}

function Problem({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="relative isolate">
      <Grain fill="loading.offlinePulseImage" className="right-[8%] top-16 hidden size-[120px] md:block" style={{ position: "absolute" }} />
      <div className="page flex min-h-[60vh] flex-col items-start justify-center gap-4 py-20">
        <h1 className="t-h3 text-ink">{title}</h1>
        <p className="max-w-[520px] text-[15px] leading-[1.55] text-ink-2">{body}</p>
        {action}
      </div>
    </div>
  );
}

/** 24h change colour: sage up, clay down, ink-2 when it rounds to 0.00% (a flat day isn't "up"). */
function changeTone(change: number): string {
  if (!Number.isFinite(change) || Math.abs(change) < 0.00005) return "text-ink-2";
  return change > 0 ? "text-up-text" : "text-down-text";
}
