"use client";

import { Shimmer } from "@/components/skeleton/Skeletons";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { BetView, Candle, Quote } from "@/lib/api/types";
import { isSettled } from "@/lib/bet-status";
import { level, pct, pctSigned, price, usd, usdSigned } from "@/lib/format";
import { useGeo } from "@/lib/geo/GeoProvider";
import { useMarkets } from "@/lib/hooks/use-markets";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { useQuote } from "@/lib/hooks/use-quote";
import { isDemoId } from "@/lib/demo/model";
import { useSession } from "@/lib/session/SessionProvider";
import { Header } from "../chrome/Header";
import { RealBetsOnly } from "../chrome/RealBetsOnly";
import { ConnectOrDemo } from "../session/ConnectOrDemo";
import { DemoTag } from "../ui/DemoTag";
import { SupportLink } from "../support/SupportLink";
import { Grain } from "../ui/Grain";
import { ArrowLeft, ArrowUpRight, Bell, Info } from "../ui/icons";
import { WhyChanceTrigger } from "../why/WhyChanceTrigger";
import { activityOf, type ActivityEvent, type ActivityKind } from "./activity";
import { assetName, chanceAt, dayTimeUtc, distancesOf, floorOf, liveChanceOf, shortSig, sizeEstimate, targetOf, tickOf, worthAt } from "./bet-math";
import { BetChart, type ChartRange } from "./BetChart";
import { AssetDot, BetTag, ExampleBadge, tugPoster } from "./bits";
import { FastForwardButton } from "./FastForward";
import { CashOutPopover, CashOutSheet, openFeeEstimate } from "./CashOutPanel";
import { BellRing, ChevronUp, Cog, ExternalLink, Share, Share2, Split } from "./icons";
import { BetSettled } from "./BetSettled";
import { cashOutState } from "./OpenBetRow";
import { useBetAlerts } from "./use-bet-alerts";
import { useBetCandles } from "./use-bet-candles";
import { previewCashOutState, useCashOut } from "./use-cash-out";
import { useMyBets } from "./use-my-bets";
import { Nums } from "@/components/ui/Nums";

const solscanTx = (sig: string) => `https://solscan.io/tx/${encodeURIComponent(sig)}`;

/** /bets/[id]: 09 Bet Detail (open) or 12 Bet Won (settled), from GET /api/me/bets. Renders the app header and <main>. */
export function BetDetailScreen({ id }: { id: string }) {
  const my = useMyBets();
  const { bets, mock } = my;
  const openCount = mock ? (bets.data?.bets ?? []).filter((b) => !isSettled(b.status)).length : undefined;
  return (
    <>
      <Header {...(openCount !== undefined ? { openBets: openCount } : {})} />
      <main id="main">
        <BetDetailBody id={id} my={my} />
      </main>
    </>
  );
}

function BetDetailBody({ id, my }: { id: string; my: ReturnType<typeof useMyBets> }) {
  const { wallet, address, bets, mock, usable, demo, signedOut } = my;
  const session = useSession();
  const search = useSearchParams();
  const suffix = search.get("mock") === "1" ? "?mock=1" : "";
  const all = bets.data?.bets ?? [];
  const bet = all.find((b) => b.id === id || b.code === id) ?? null;

  if (bets.loading) return <DetailSkeleton />;
  // No session (user fix #4): a demo bet lives on this device, a real one with its wallet.
  if (signedOut) {
    return (
      <div className="page-app pb-20 pt-10">
        <ConnectOrDemo
          title={isDemoId(id) ? "This is a demo bet" : "Connect your wallet to see this bet"}
          body={
            isDemoId(id)
              ? "Demo bets live on this device. Turn the demo back on to follow it on live prices."
              : "Bets belong to the wallet that placed them. Connect it to see live values and cash out, or try the demo."
          }
        />
      </div>
    );
  }
  if (!usable || !bet) {
    const wrongMode = demo ? !isDemoId(id) : isDemoId(id);
    return (
      <div className="page-app pb-20 pt-10">
        <div className="flex flex-col items-start gap-4 rounded-[14px] border border-line bg-card p-8">
          <p className="t-label">My bets</p>
          <p className="font-display text-[30px] leading-[1.1] tracking-[-0.6px]">
            {!usable
              ? "Connect your wallet to see this bet."
              : bets.error
                ? "We couldn't load this bet."
                : demo
                  ? wrongMode
                    ? "This is a real bet, not a demo one."
                    : "This demo bet isn't on this device."
                  : wrongMode
                    ? "This is a demo bet."
                    : "This bet isn't in your wallet's bets."}
          </p>
          <p className="max-w-[520px] text-[14px] leading-[1.5] text-ink-2">
            {!usable
              ? "Bets belong to the wallet that placed them. Connect it from the header to see live values and cash out."
              : demo
                ? wrongMode
                  ? "Demo mode shows demo bets only. Exit the demo and connect the wallet that placed it to see it."
                  : "Demo bets are stored in this browser only. A reset or another device won't have it."
                : wrongMode
                  ? "Demo bets live on the device that placed them. Turn on the demo there to see it."
                  : "It may belong to another wallet. Every real bet is also listed with its Solscan receipts on the proof page."}
          </p>
          <div className="flex items-center gap-4">
            <Link href={`/bets${suffix}`} className="btn btn-primary">
              My bets
            </Link>
            {demo && wrongMode && session.realAvailable ? (
              <button type="button" onClick={() => void session.connectWallet()} className="text-[13px] font-medium text-ink hover:underline hover:underline-offset-4">
                Connect wallet
              </button>
            ) : !demo && wrongMode ? (
              <button type="button" onClick={() => void session.startDemo()} className="text-[13px] font-medium text-ink hover:underline hover:underline-offset-4">
                Try demo
              </button>
            ) : (
              <RealBetsOnly>
                <Link href="/proof" className="text-[13px] font-medium text-ink hover:underline hover:underline-offset-4">
                  Proof of bets
                </Link>
              </RealBetsOnly>
            )}
          </div>
        </div>
      </div>
    );
  }
  if (isSettled(bet.status)) return <BetSettled bet={bet} all={all} suffix={suffix} mock={mock} demo={demo} />;
  return (
    <BetDetail
      bet={bet}
      suffix={suffix}
      mock={mock}
      demo={demo}
      address={address}
      connector={wallet.connector}
      reload={bets.reload}
      stale={bets.data?.stale ?? false}
      shared={mock ? { candles: my.feedCandles.get(bet.symbol) } : undefined}
    />
  );
}

function BetDetail({
  bet,
  suffix,
  mock,
  demo,
  address,
  connector,
  reload,
  stale,
  shared,
}: {
  bet: BetView;
  suffix: string;
  mock: boolean;
  demo: boolean;
  address: string | null;
  connector: ReturnType<typeof useMyBets>["wallet"]["connector"];
  reload: () => void;
  stale: boolean;
  /** Example preview: the 1h candles useMyBets already fetched for this symbol. */
  shared?: { candles: readonly Candle[] | undefined } | undefined;
}) {
  const geo = useGeo();
  const search = useSearchParams();
  const markets = useMarkets();
  const market = markets.data?.markets.find((m) => m.symbol === bet.symbol);
  const tick = tickOf(bet.symbol, market?.tick);
  const chart = useBetCandles(bet.symbol, market, markets.data?.asOf, shared);
  const [range, setRange] = useState<ChartRange>("2D");
  const [filter, setFilter] = useState<"all" | ActivityKind>("all");
  const [hood, setHood] = useState(true);
  const [mountedAt] = useState(() => Date.now());
  const wide = useMediaQuery("(min-width: 1024px)", true);
  const desktop = useMediaQuery("(min-width: 768px)", true);
  const alerts = useBetAlerts(useMemo(() => [bet], [bet]));
  const cash = useCashOut({ address, connector }, reload, demo);
  const blocked = !mock && !demo && geo.simulation ? "Simulation mode: cash-out isn't available in your region. Your bet still settles on its own." : null;
  const co = cashOutState(bet, blocked);

  const target = targetOf(bet);
  const floor = floorOf(bet);
  const chance = liveChanceOf(bet);
  const d = distancesOf(bet);
  const value = bet.cashOutValue ?? null;
  const delta = value !== null ? value - bet.stake : null;
  // "Why X% now?": the explainer opens on the live price and chance this page shows (not a fresher
  // mark fetched on click), so the chip, "Chance now" and the explainer's title always agree. The
  // engine quote for these levels supplies the rest (tick, timing); price moves after that are
  // offered as "Price moved · Replay" inside the explainer.
  const liveQuote = useQuote(chance !== null ? { symbol: bet.symbol, direction: bet.direction, upper: bet.upper, lower: bet.lower, stake: bet.stake } : null);
  const whyQuote = useMemo<Quote | undefined>(() => {
    const q = liveQuote.data;
    if (!q || bet.mark == null || chance === null) return q;
    return { ...q, mark: bet.mark, chance, distanceUp: (bet.upper - bet.mark) / bet.mark, distanceDown: (bet.mark - bet.lower) / bet.mark };
  }, [liveQuote.data, bet.mark, bet.upper, bet.lower, chance]);
  const lossIfWrong = Math.max(0, bet.stake - bet.getBackIfStop);
  const sinceEntry = bet.mark != null && bet.entryPrice != null ? bet.mark - bet.entryPrice : null;
  const list: readonly Candle[] = chart.candles;
  const events = useMemo(() => activityOf(bet, list, tick, mountedAt), [bet, list, tick, mountedAt]);
  const counts = { all: events.length, trade: events.filter((e) => e.kind === "trade").length, price: events.filter((e) => e.kind === "price").length, alert: 0 };
  const shown = filter === "all" ? events : events.filter((e) => e.kind === filter || e.kind === "settle");
  const size = sizeEstimate(bet);
  const openFee = openFeeEstimate(bet, size?.notional ?? null);
  const armed = alerts.isArmed(bet.id);
  // Example bet (`?mock=1`): Cash out opens the 09 popover / M8 sheet as a preview that never signs (`&cashout=1` opens it).
  const [previewOpen, setPreviewOpen] = useState(() => mock && search.get("cashout") !== null);
  const preview = previewOpen && cash.state.step === "idle";
  const open = cash.state.step !== "idle" || preview;
  const panel = preview
    ? { bet, state: previewCashOutState(bet), onConfirm: () => setPreviewOpen(false), onClose: () => setPreviewOpen(false), onRetry: () => undefined, example: true }
    : open
      ? { bet, state: cash.state, onConfirm: () => void cash.confirm(), onClose: cash.reset, onRetry: () => void cash.start(bet.id), demo }
      : null;
  // "$66 first · 53.7%  tick = entry 27.8%  46.3% · $57 first" fits the 372 px row only with short levels.
  const tugLabelLong = `${level(target)} first · 00.0%tick = entry 00.0%00.0% · ${level(floor)} first`.length > 52;
  /** "2.50 ÷ 9.00": distance from the floor over the span between the levels. */
  // Whole dollars for wide spans (BTC "1,040 ÷ 3,500"), so the formula keeps to one line in its tile.
  const dp = Math.abs(target - floor) >= 100 ? 0 : 2;
  const fmt = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const ratio = (p: number) => `${fmt(Math.abs(p - floor))} ÷ ${fmt(Math.abs(target - floor))}`;
  const nearer = d ? (d.targetFrac <= d.floorFrac ? `${pct(d.targetFrac)} from target` : `${pct(d.floorFrac)} from floor`) : bet.status === "OPEN" ? "waiting for price" : "";

  return (
    <div className="page-app flex flex-col gap-6 pb-10 pt-4 md:gap-8 md:pb-20 md:pt-9">
      {mock ? <ExampleBadge text="Example data for design review, not a real position" /> : null}
      {stale ? (
        <p role="status" className="flex items-center gap-2 rounded-[10px] bg-ink-a1 px-4 py-2.5 text-[13px] text-ink-2">
          <Info size={14} /> Phoenix is slow to answer, so live values may be a few seconds behind. Your bet still settles on its own.
        </p>
      ) : null}

      {/* Top row: breadcrumb + actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px] leading-4">
          <ArrowLeft size={14} className="text-ink-3" />
          <Link href={`/bets${suffix}`} className="text-ink-3 hover:text-ink">
            My bets
          </Link>
          <span className="text-ink-3">/</span>
          <span aria-current="page" className="flex items-center gap-1 text-ink-2">
            {bet.symbol} · <span className="num">{level(target)}</span> <span className="before-word-ui text-[14px]">before</span> <span className="num">{level(floor)}</span>
          </span>
        </nav>
        <div className="flex items-center gap-2 sm:flex-wrap">
          {bet.openSig ? (
            <a href={bet.openUrl ?? solscanTx(bet.openSig)} target="_blank" rel="noreferrer" className="flex h-8 items-center gap-[7px] rounded-full px-3 text-[13px] font-medium leading-4 text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1 sm:px-3.5">
              <ExternalLink size={14} className="text-ink-2" /> Solscan
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : null}
          <button
            type="button"
            aria-pressed={armed}
            onClick={() => alerts.toggle(bet.id)}
            className="flex h-8 items-center gap-[7px] whitespace-nowrap rounded-full px-3 text-[13px] font-medium leading-4 text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1 sm:px-3.5"
          >
            {armed ? <BellRing size={14} className="text-up" /> : <Bell size={14} className="text-ink-2" />}
            {/* Phones: the three actions keep to one row ("Set alert", "Share"). */}
            {armed ? (
              "Alert on · 2%"
            ) : (
              <span>
                Set <span className="hidden sm:inline">price </span>alert
              </span>
            )}
          </button>
          {demo ? (
            <DemoTag />
          ) : (
          <Link href={`/b/${bet.code}`} className="flex h-8 items-center gap-[7px] whitespace-nowrap rounded-full bg-ink px-3 text-[13px] font-medium leading-4 text-on-ink hover:opacity-90 sm:px-3.5">
            <Share2 size={14} />
            <span>
              Share<span className="hidden sm:inline"> this call</span>
            </span>
          </Link>
          )}
        </div>
      </div>

      {/* Bet header */}
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-4">
          <p className="flex flex-wrap items-center gap-2.5">
            <AssetDot symbol={bet.symbol} size={24} />
            <span className="text-[14px] font-semibold leading-[17px] text-ink">{assetName(bet.symbol)}</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-up-soft px-[9px] py-[3px] text-[12px] leading-[15px] text-up-text">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-up" />
              <span>
                <Nums>
                  {/* NEAR_* reads "Open" here: the Near badge beside it follows the live price (2 % rule). */}
                  {bet.status === "OPEN" || bet.status === "NEAR_TARGET" || bet.status === "NEAR_STOP" ? "Open" : (bet.statusLine?.split(".")[0] ?? "Open")}
                  {nearer ? ` · ${nearer}` : ""}
                </Nums>
              </span>
            </span>
            <BetTag bet={bet} />
            <span className="text-[12px] leading-[15px] text-ink-3 tabular-nums">
              <Nums>
                Opened {dayTimeUtc(bet.openedAt)} UTC · {usd(bet.stake).replace(/\.00$/, "")} stake
              </Nums>
            </span>
          </p>
          <h1 className="flex flex-wrap items-end gap-x-3 font-display text-[30px] leading-none tracking-[-0.8px] md:text-[40px]">
            <span className="text-ink-2">{bet.symbol}</span>
            <span className="num text-up">{level(target)}</span>
            <span className="before-word">before</span>
            <span className="text-down">
              <span className="num">{level(floor)}</span>?
            </span>
          </h1>
        </div>
        <div className="flex flex-col items-start gap-1.5 md:items-end">
          <p className="t-label">{bet.symbol} · live price</p>
          <p className="num text-[40px] leading-none tracking-[-1px] text-ink">{bet.mark != null ? price(bet.mark, tick) : "—"}</p>
          {sinceEntry !== null && bet.entryPrice ? (
            <p className={`text-[12px] leading-[15px] ${sinceEntry >= 0 ? "text-up-text" : "text-down-text"}`}>
              <Nums>{`${sinceEntry >= 0 ? "+" : "−"}${price(Math.abs(sinceEntry), tick)} · ${pctSigned(sinceEntry / bet.entryPrice, 2)} since entry`}</Nums>
            </p>
          ) : null}
        </div>
      </header>

      {/* Phones and tablets: the number people check every day (Worth now + Cash out) comes right after the question; ≥ lg it is the side column's first card (09). */}
      <div className="grid grid-cols-1 gap-y-7 lg:grid-cols-[minmax(0,916fr)_420px] lg:grid-rows-[auto_1fr] lg:gap-x-10 lg:gap-y-5">
        <section aria-label="Cash-out value" className="flex min-w-0 flex-col gap-[22px] rounded-[14px] border border-line bg-card px-5 pb-[22px] pt-6 md:px-6 lg:col-start-2 lg:row-start-1">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="t-stat-label">Worth now</span>
              {demo ? (
                <span className="t-label">Demo money</span>
              ) : (
                <Link href={`/b/${bet.code}`} className="flex h-[30px] items-center gap-[7px] rounded-full px-3.5 text-[13px] font-medium leading-4 text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1">
                  <Share size={13} /> Share bet
                </Link>
              )}
            </div>
            <p className="flex flex-wrap items-end gap-x-3.5">
              <span className="num text-[48px] leading-none tracking-[-2px] text-ink">{value !== null ? usd(value) : "—"}</span>
              {delta !== null ? (
                <span className={`num pb-2 text-[13px] leading-4 ${delta >= 0 ? "text-up-text" : "text-down-text"}`}>
                  {usdSigned(delta)} · {pctSigned(delta / bet.stake)}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Grain fill="betDetail.liveChanceTug" uniforms={{ u_chance: chance ?? bet.chanceAtEntry }} style={tugPoster(chance ?? bet.chanceAtEntry)} className="relative h-[60px] border border-line">
              <span aria-hidden="true" className="absolute top-0 h-2.5 w-0.5 bg-ink" style={{ left: `${bet.chanceAtEntry * 100}%` }} />
              <span aria-hidden="true" className="absolute bottom-0 h-2.5 w-0.5 bg-ink" style={{ left: `${bet.chanceAtEntry * 100}%` }} />
              <span className="absolute left-2 top-2 flex items-center gap-[5px] rounded-[4px] bg-glass px-1.5 py-0.5 font-mono text-[11px] leading-[14px] text-ink-2">
                <span aria-hidden="true" className="size-[5px] rounded-full bg-up" />
                live chance
              </span>
            </Grain>
            {/* Long levels ("$55.50") tighten the mono tracking a little so "tick = entry" still fits beside both labels. */}
            <div className={`flex justify-between gap-2 whitespace-nowrap font-mono text-[11px] leading-[14px] ${tugLabelLong ? "tracking-[-0.35px]" : ""}`}>
              <span className="text-up-text">
                {level(target)} first{chance !== null ? ` · ${pct(chance)}` : ""}
              </span>
              {/* Phones: the entry tick is explained in "Chance at entry" below; three labels don't fit one line. */}
              <span className="hidden text-ink-3 min-[440px]:inline">tick = entry {pct(bet.chanceAtEntry)}</span>
              <span className="text-down-text">
                {chance !== null ? `${pct(1 - chance)} · ` : ""}
                {level(floor)} first
              </span>
            </div>
          </div>
          {chance !== null ? (
            <WhyChanceTrigger
              symbol={bet.symbol}
              direction={bet.direction}
              upper={bet.upper}
              lower={bet.lower}
              stake={bet.stake}
              chance={chance}
              quote={whyQuote}
              mark={bet.mark ?? undefined}
              tick={tick}
              label={`Why ${pct(chance)} now?`}
              outcomes={bet}
              ctaLabel="Back to my bet"
            />
          ) : null}
          <dl className="grid grid-cols-2 border-t border-line">
            <SideStat
              label="If wrong"
              value={`−${usd(lossIfWrong)}`}
              tone="down"
              sub={`get back ${usd(Math.max(0, bet.getBackIfStop))} at ${level(floor)}`}
            />
            <SideStat right label="If right" value={usdSigned(bet.getBackIfTarget - bet.stake)} tone="up" sub={`get back ${usd(bet.getBackIfTarget)} at ${level(target)}`} />
            <SideStat label="Chance at entry" value={pct(bet.chanceAtEntry)} mono sub={bet.entryPrice != null ? `${ratio(bet.entryPrice)} at ${price(bet.entryPrice, tick)}` : "at entry"} />
            <SideStat
              right
              mono
              label="Chance now"
              value={chance !== null ? pct(chance) : "—"}
              sub={
                chance === null ? (
                  "waiting for price"
                ) : bet.mark != null ? (
                  <>
                    {ratio(bet.mark)}
                    {/* Phones: one line; "Chance at entry" beside it already shows where it started. */}
                    <span className="hidden sm:inline"> · {ptsChange(chance, bet.chanceAtEntry)}</span>
                  </>
                ) : (
                  ptsChange(chance, bet.chanceAtEntry)
                )
              }
            />
          </dl>
          <div className="relative">
            <button
              type="button"
              className="btn btn-primary btn-block h-12 rounded-[12px] text-[15px]"
              disabled={co.reason !== null}
              aria-expanded={open}
              title={co.reason ?? undefined}
              onClick={() => {
                if (open) return;
                if (mock) setPreviewOpen(true);
                else void cash.start(bet.id);
              }}
            >
              <span>
                <Nums>
                  {co.label} {value !== null ? usd(value) : ""}
                </Nums>
              </span>
            </button>
            {panel && wide ? <CashOutPopover {...panel} className="absolute -right-6 -top-2.5" caretStyle={{ left: 128 }} /> : null}
          </div>
          <p className="-mt-1 text-[12px] leading-[15px] text-ink-3">
            <Nums>{co.reason ?? `Or let it ride. It settles on its own at ${level(target)} or ${level(floor)}.`}</Nums>
          </p>
          <FastForwardButton bet={bet} className="h-10 self-start px-4 text-[14px]" />
        </section>

        <div className="flex min-w-0 flex-col gap-7 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {/* Chart card */}
          <section aria-label="Price chart" className="flex flex-col gap-5 rounded-[14px] border border-line bg-card px-5 pb-6 pt-[22px] md:px-7">
            <div className="flex items-center justify-between gap-3">
              <h2 className="whitespace-nowrap font-display text-[20px] leading-[22px] tracking-[-0.4px] text-ink md:text-[22px]">
                {bet.symbol} · <span className="hidden sm:inline">Phoenix </span>mark price, 1h
              </h2>
              <div role="group" aria-label="Range" className="flex gap-0.5 rounded-full bg-canvas p-[3px]">
                {(["1D", "2D", "7D"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={range === r}
                    onClick={() => setRange(r)}
                    className={`rounded-full px-3 py-[5px] text-[12px] leading-[15px] ${range === r ? "bg-card text-ink" : "text-ink-3 hover:text-ink-2"}`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            {list.length >= 2 ? (
              <BetChart bet={bet} candles={list} range={range} tick={tick} />
            ) : chart.failed ? (
              <div role="status" className="flex h-[292px] flex-col items-center justify-center gap-3 rounded-[8px] bg-ink-a1 px-6 text-center md:h-[392px]">
                <p className="text-[14px] leading-[1.5] text-ink-2">Phoenix isn&apos;t answering for the price history right now. Retrying every few seconds.</p>
                <button type="button" className="btn btn-secondary btn-compact" onClick={chart.reload}>
                  Try now
                </button>
              </div>
            ) : (
              <span role="status" aria-label="Loading chart" className="contents"><Shimmer className="h-[292px] rounded-[8px] md:h-[392px]" /></span>
            )}
          </section>

          {/* Activity */}
          <section aria-labelledby="activity-title" className="flex flex-col gap-1.5 rounded-[14px] border border-line bg-card px-5 pb-2.5 pt-[22px] md:px-7">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2">
              <h2 id="activity-title" className="font-display text-[22px] leading-[22px] tracking-[-0.4px] text-ink">
                Activity
              </h2>
              <div role="group" aria-label="Filter activity" className="flex gap-0.5 rounded-full bg-ink-a1 p-[3px]">
                {(
                  [
                    ["all", "All", counts.all],
                    ["trade", "Trades", counts.trade],
                    ["price", "Price", counts.price],
                    ["alert", "Alerts", counts.alert],
                  ] as const
                ).map(([k, label, n]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={filter === k}
                    onClick={() => setFilter(k)}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-[5px] text-[12px] leading-[15px] ${filter === k ? "bg-card font-medium text-ink" : "text-ink-2 hover:text-ink"}`}
                  >
                    {label} <span className="num text-[12px] font-normal leading-[15px] text-ink-3">{n}</span>
                  </button>
                ))}
              </div>
            </div>
            <ol>
              {shown.map((e) => (
                <EventRow key={e.key} e={e} />
              ))}
              {filter === "alert" ? (
                <li className="py-3.5 text-[14px] leading-[1.5] text-ink-2">
                  No alerts yet. {armed ? "Your 2% alert is on: it fires in this browser while Before is open." : "Set a price alert to be told when this bet nears a level."}
                </li>
              ) : null}
            </ol>
          </section>
        </div>

        {/* Side column (below Worth now) */}
        <div className="flex min-w-0 flex-col gap-5 lg:col-start-2 lg:row-start-2 lg:self-start">
          <section aria-labelledby="hood-title" className="flex flex-col gap-3.5 rounded-[14px] border border-line bg-card px-5 pb-5 pt-[18px] md:px-6">
            <button type="button" aria-expanded={hood} onClick={() => setHood(!hood)} className="flex items-center justify-between text-left">
              <span className="flex items-center gap-2.5">
                <Cog size={15} className="text-ink-2" />
                <span id="hood-title" className="text-[14px] font-medium leading-[17px] text-ink">
                  Under the hood
                </span>
              </span>
              <ChevronUp size={16} className={`text-ink-3 transition-transform ${hood ? "" : "rotate-180"}`} />
            </button>
            {hood ? (
              <>
                <p className="text-[13px] leading-[1.5] text-ink-2">
                  {demo ? "Demo, priced as an" : "An"} isolated Phoenix perp {bet.direction === "up" ? "long" : "short"} with a take-profit at <span className="num">{level(target)}</span> and a stop-loss at{" "}
                  <span className="num">{level(floor)}</span>
                  {demo ? ", on the live Phoenix price. Nothing is on-chain." : "."} Fees are listed separately, never folded into the chance.
                </p>
                <dl className="flex flex-col border-t border-line text-[12px] leading-[15px]">
                  <HoodRow k="Position" v={`Isolated ${bet.direction === "up" ? "long" : "short"} ${bet.symbol}-PERP${size ? ` · ≈${size.leverage.toFixed(1)}×` : ""}`} />
                  {size && bet.entryPrice != null ? (
                    <HoodRow k="Notional" v={`≈${usd(size.notional)} · ${size.size.toFixed(2)} ${bet.symbol} @ ${price(bet.entryPrice, tick)}`} />
                  ) : null}
                  <HoodRow k="Isolated margin" v={usd(bet.stake)} />
                  <HoodRow k="Take-profit" v={`${price(target, tick)} → ${usdSigned(bet.getBackIfTarget - bet.stake)}`} />
                  <HoodRow k="Stop-loss" v={`${price(floor, tick)} → ${usdSigned(bet.getBackIfStop - bet.stake)}`} />
                  <HoodRow k="Fees paid" v={openFee !== null ? `≈${usd(openFee)} · Phoenix taker + builder` : "Phoenix taker + builder · on Solscan"} />
                  <HoodRow k="Funding so far" v={bet.fundingSoFar != null ? usdSigned(-bet.fundingSoFar) : "—"} />
                  {bet.openSig ? (
                    <HoodRow
                      k="Transaction"
                      v={
                        <a href={bet.openUrl ?? solscanTx(bet.openSig)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono hover:text-ink">
                          {shortSig(bet.openSig)} <ArrowUpRight size={11} />
                          <span className="sr-only">(Solscan, opens in a new tab)</span>
                        </a>
                      }
                    />
                  ) : null}
                </dl>
              </>
            ) : null}
          </section>

          <WhatIf bet={bet} tick={tick} />
          <p className="px-1 text-[12px] leading-[1.5] text-ink-3">
            Questions about this bet? <SupportLink where="bet-detail">Contact support</SupportLink>
          </p>
        </div>
      </div>

      {panel && !wide ? (
        desktop ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-a2 p-6" onClick={cash.reset}>
            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <CashOutPopover {...panel} className="relative" caretStyle={{ display: "none" }} />
            </div>
          </div>
        ) : (
          <CashOutSheet {...panel} />
        )
      ) : null}
    </div>
  );
}

/** Stats Grid cell (GmF5R): label t-stat-label · value t-kpi (sage / clay / ink) · sub Inter 12 (mono for the ratio formulas). */
const ptsChange = (now: number, entry: number) => `${now >= entry ? "+" : "−"}${Math.abs((now - entry) * 100).toFixed(1)} pts`;

function SideStat({ label, value, sub, tone, mono = false, right = false }: { label: string; value: string; sub: React.ReactNode; tone?: "up" | "down"; mono?: boolean; right?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-col gap-[5px] border-b border-line py-3.5 ${right ? "border-l pl-[18px]" : ""}`}>
      <dt className="t-stat-label">{label}</dt>
      <dd className={`t-kpi ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{value}</dd>
      <dd className={`text-[12px] leading-[15px] text-ink-3 ${mono ? "font-mono tracking-[-0.3px]" : ""}`}>{mono ? sub : <Nums>{sub}</Nums>}</dd>
    </div>
  );
}

function HoodRow({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line py-2">
      <dt className="shrink-0 text-ink-3">{k}</dt>
      <dd className="text-right text-ink-2">
        <Nums>{v}</Nums>
      </dd>
    </div>
  );
}

const KIND: Record<ActivityKind | "settle", string> = { trade: "Trade", price: "Price", alert: "Alert", settle: "Settle" };

function EventRow({ e }: { e: ActivityEvent }) {
  const dot =
    e.dot === "ink"
      ? "bg-ink"
      : e.dot === "up"
        ? "bg-up"
        : e.dot === "down"
          ? "bg-down"
          : e.dot === "ring"
            ? "bg-card shadow-[inset_0_0_0_2px_var(--c-ink)]"
            : "bg-card shadow-[inset_0_0_0_1px_var(--c-ink-3)]";
  const d = e.at !== null ? new Date(e.at) : null;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const stamp = d ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} · ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}` : "Next";
  return (
    // Phones: the time sits above the event (one line), so the body keeps the full width instead of wrapping in a narrow column.
    <li className="grid grid-cols-[10px_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-b border-line py-3.5 last:border-b-0 md:grid-cols-[110px_10px_minmax(0,1fr)] md:gap-x-5 md:gap-y-0">
      <div className="col-start-2 flex gap-2 md:col-start-1 md:row-start-1 md:flex-col md:gap-[5px] md:pt-[3px]">
        <span className="t-label whitespace-nowrap tabular-nums">{stamp}</span>
        <span aria-hidden="true" className="t-label md:hidden">
          ·
        </span>
        <span className="t-label">{KIND[e.kind]}</span>
      </div>
      <span aria-hidden="true" className={`col-start-1 row-start-2 mt-[5px] size-2.5 rounded-full md:col-start-2 md:row-start-1 ${dot}`} />
      <div className="col-start-2 row-start-2 flex min-w-0 flex-col gap-1 md:col-start-3 md:row-start-1">
        <p className={`text-[15px] font-medium leading-[18px] ${e.dot === "next" ? "text-ink-2" : "text-ink"}`}>
          <Nums>{e.title}</Nums>
        </p>
        <p className="text-[14px] leading-[1.5] text-ink-2">
          <Nums>{e.desc}</Nums>
        </p>
        {e.links?.length ? (
          <p className="flex flex-wrap items-center gap-3.5 pt-0.5">
            {e.links.map((l) => (
              <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-[5px] font-mono text-[12px] leading-4 text-ink hover:underline hover:underline-offset-4">
                {l.label} <ArrowUpRight size={12} className="text-ink-3" />
                <span className="sr-only">(Solscan, opens in a new tab)</span>
              </a>
            ))}
          </p>
        ) : null}
      </div>
    </li>
  );
}

/** 09 "What if SOL goes to…" (okHcX): target, halfway up, now, halfway down, floor. */
function WhatIf({ bet, tick }: { bet: BetView; tick: number }) {
  const t = targetOf(bet);
  const f = floorOf(bet);
  const now = bet.mark ?? null;
  const step = tick >= 1 ? 1 : tick >= 0.1 ? 0.5 : tick >= 0.01 ? 1 : tick * 100;
  const round = (p: number) => Math.round(p / step) * step;
  const rows: { p: number; tag?: "target" | "now" | "floor"; chance: number | null; worth: number }[] = [{ p: t, tag: "target", chance: null, worth: bet.getBackIfTarget }];
  if (now !== null) {
    const a = round((t + now) / 2);
    const b = round((now + f) / 2);
    if (a !== t && a !== now) rows.push({ p: a, chance: chanceAt(bet, a), worth: worthAt(bet, a) });
    rows.push({ p: now, tag: "now", chance: liveChanceOf(bet), worth: bet.cashOutValue ?? worthAt(bet, now) });
    if (b !== f && b !== now) rows.push({ p: b, chance: chanceAt(bet, b), worth: worthAt(bet, b) });
  }
  rows.push({ p: f, tag: "floor", chance: null, worth: bet.getBackIfStop });
  const span = Math.abs(t - f);
  return (
    <section aria-labelledby="whatif-title" className="flex flex-col gap-3 rounded-[14px] border border-line bg-card px-4 pb-5 pt-[18px] min-[400px]:px-5 md:px-6">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2.5">
          <Split size={15} className="text-ink-2" />
          <h2 id="whatif-title" className="text-[14px] font-medium leading-[17px] text-ink">
            What if {bet.symbol} goes to…
          </h2>
        </span>
        <span className="t-label">Estimate · fees in</span>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr className="t-label">
            <th scope="col" className="px-1.5 py-1.5 text-left font-medium md:px-2">
              Price
            </th>
            <th scope="col" className="whitespace-nowrap px-1.5 py-1.5 text-right font-medium md:px-2">
              Chance
            </th>
            <th scope="col" className="whitespace-nowrap px-1.5 py-1.5 text-right font-medium md:px-2">
              Worth
            </th>
            <th scope="col" className="whitespace-nowrap px-1.5 py-1.5 text-right font-medium md:px-2">
              Vs <span className="num">{usd(bet.stake).replace(/\.00$/, "")}</span>
            </th>
          </tr>
        </thead>
        <tbody className="text-[14px] leading-[17px]">
          {rows.map((r) => {
            const vs = r.worth - bet.stake;
            const isNow = r.tag === "now";
            return (
              <tr key={`${r.tag ?? ""}${r.p}`} className={isNow ? "bg-ink-a1 [&>td:first-child]:rounded-l-[8px] [&>td:last-child]:rounded-r-[8px]" : "border-t border-line [tr.bg-ink-a1+&]:border-t-0"}>
                <td className="whitespace-nowrap px-1.5 py-[9px] text-left text-ink md:px-2">
                  <span className="num">{price(r.p, tick)}</span>
                  {r.tag ? <span className={`ml-1 text-[12px] md:ml-1.5 ${r.tag === "target" ? "text-up-text" : r.tag === "floor" ? "text-down-text" : "text-ink-3"}`}>{r.tag}</span> : null}
                </td>
                <td className={`whitespace-nowrap px-1.5 py-[9px] text-right text-ink-2 md:px-2 ${r.chance === null ? "text-[13px]" : ""}`}>{r.chance === null ? "settles" : <span className="num">{pct(r.chance)}</span>}</td>
                <td className="num whitespace-nowrap px-1.5 py-[9px] text-right text-ink md:px-2">{usd(r.worth)}</td>
                <td className={`num whitespace-nowrap px-1.5 py-[9px] text-right md:px-2 ${vs >= 0 ? "text-up-text" : "text-down-text"}`}>{usdSigned(vs)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[12px] leading-[1.5] text-ink-3">
        <Nums>
          chance = (price − {level(f)}) ÷ {usd(span).replace(/\.00$/, "")} · worth ≈ {usd(bet.getBackIfStop)} + chance × {usd(bet.getBackIfTarget - bet.getBackIfStop)}. Touching {level(t)} or {level(f)}{" "}
          settles the bet.
        </Nums>
      </p>
    </section>
  );
}

function DetailSkeleton() {
  return (
    <div className="page-app flex flex-col gap-8 pb-20 pt-9" aria-busy="true" aria-label="Loading bet">
      <Shimmer className="h-8 w-64 rounded-full" />
      <Shimmer className="h-24 w-full max-w-[600px] rounded-[10px]" />
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,916fr)_420px]">
        <Shimmer className="h-[489px] rounded-[14px]" />
        <Shimmer className="h-[567px] rounded-[14px]" />
      </div>
    </div>
  );
}
