"use client";

/**
 * Loading, slow and offline states — design.pen 13 Loading states (WocEf / dark q82JHK).
 * Skeletons keep the real layout so nothing jumps when data arrives; every grey block is the
 * mockup's shimmer grain (loading.skeleton), the big chart slot is loading.priceChartShimmer,
 * the spinner is the mark shader (loading.markSpinner). All share the one WebGL pool and fall
 * back to a still poster under reduced motion.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { level, usd, usdShort } from "@/lib/format";
import { useBalance } from "@/lib/wallet/use-balance";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { ArrowDownRight, ArrowUpRight, Check } from "@/components/ui/icons";
import { Grain } from "@/components/ui/Grain";
import { Nums } from "@/components/ui/Nums";
import { Loader, Timer, WifiOff } from "@/components/proof/icons";
import { directionFromUrl, headlineLevels, plausibleUrlLevels, stakeFromUrl } from "@/lib/levels";
import { useCountdown, useLastMark, useOnline, type RetryWait } from "./use-connection";

/** One shimmer block (design.pen "Skeleton": shimmer grain, 3–8 px radius). Width/height in px or CSS. */
export function Skel({ w, h, r = 4, className = "", style }: { w?: number | string; h: number | string; r?: number; className?: string; style?: CSSProperties }) {
  return (
    <Grain
      fill="loading.skeleton"
      radius={r}
      className={`shrink-0 ${className}`}
      style={{ width: w ?? "100%", height: h, ...style }}
    />
  );
}

/**
 * Drop-in shimmer block sized and rounded by classes (`<Shimmer className="h-11 w-full rounded-md" />`):
 * the mockup's loading.skeleton grain instead of a flat `animate-pulse bg-ink-a1` block.
 */
export function Shimmer({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <Grain fill="loading.skeleton" radius={0} className={`shrink-0 ${className}`} {...(style ? { style } : {})} />;
}

/** Screen-reader status for a skeleton region. */
export function Busy({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={className}>
      {children}
    </div>
  );
}

/** "State Caption" under each specimen: Inter 13/500 label · Inter 12 ink-3 meta. */
export function StateCaption({ label, meta }: { label: string; meta: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="font-sans text-[13px] font-medium leading-4 text-ink">{label}</span>
      <span className="font-sans text-[12px] leading-[15px] text-ink-3">{meta}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------- specimens

/** "Market card Skeleton" (luT5L): 36 avatar + 2 lines, 62 px chart block, chip + pill. */
export function MarketCardSkeleton({ className = "" }: { className?: string }) {
  return (
    <Busy label="Loading market" className={`flex flex-col gap-3.5 rounded-card border border-line bg-card p-5 ${className}`}>
      <div className="flex items-center gap-3">
        <Skel w={36} h={36} r={18} />
        <div className="flex flex-col gap-[7px]">
          <Skel w={128} h={11} />
          <Skel w={80} h={9} />
        </div>
      </div>
      <Skel h={62} r={8} />
      <div className="flex items-center justify-between">
        <Skel w={72} h={22} r={5} />
        <Skel w={96} h={30} r={999} />
      </div>
    </Busy>
  );
}

/** "Open bet rows Skeleton" (UOBRI): rows of avatar · two lines · value. */
export function OpenBetRowsSkeleton({ rows = 3, className = "" }: { rows?: number; className?: string }) {
  const widths = [130, 110, 140, 120, 100];
  return (
    <Busy label="Loading bets" className={`flex flex-col rounded-card border border-line bg-card px-5 py-1.5 ${className}`}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-[61px] items-center gap-3 border-b border-line last:border-b-0">
          <Skel w={28} h={28} r={14} />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skel w={widths[i % widths.length]} h={10} />
            <Skel w={70} h={8} />
          </div>
          <Skel w={54} h={14} />
        </div>
      ))}
    </Busy>
  );
}

/** "Chance & payout Skeleton" (CdRJX). */
export function ChancePayoutSkeleton({ className = "" }: { className?: string }) {
  return (
    <Busy label="Loading chance and payout" className={`flex flex-col gap-3.5 rounded-card border border-line bg-card p-5 ${className}`}>
      <span className="font-sans text-[12px] leading-[15px] text-ink-3">Chance</span>
      <Skel w={150} h={48} r={6} />
      <Skel w={110} h={9} />
      <div className="flex gap-0.5">
        <Skel w="22%" h={8} />
        <Skel h={8} className="flex-1" style={{ width: "auto" }} />
      </div>
      <div className="flex items-center justify-between">
        <Skel w={130} h={10} />
        <Skel w={64} h={22} r={5} />
      </div>
    </Busy>
  );
}

/** "Loader" (PBAkE): mark spinner chip + step checklist. Steps: done = sage check, current = spinner. */
export function LoaderChip({ label, steps }: { label: string; steps?: readonly { label: string; done: boolean }[] }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3.5">
      <span className="flex items-center gap-3 rounded-full border border-line bg-card py-1.5 pl-1.5 pr-[18px] shadow-[0_6px_18px_var(--c-ink-a1)]">
        <Grain fill="loading.markSpinner" className="size-9" />
        <span className="font-sans text-[14px] font-medium leading-[17px] text-ink">{label}</span>
      </span>
      {steps ? (
        <span className="flex items-center gap-4">
          {steps.map((s) => (
            <span key={s.label} className={`flex items-center gap-1.5 font-mono text-[11px] leading-[14px] ${s.done ? "text-ink-2" : "text-ink-3"}`}>
              {s.done ? <Check size={12} className="text-up" /> : <Loader size={12} className="motion-safe:animate-spin" />}
              {s.label}
            </span>
          ))}
        </span>
      ) : null}
    </div>
  );
}

/** "Error · Phoenix slow" (x2DPv): clay banner with retry, countdown bar, reassurance. */
export function SlowPanel({
  title = "Phoenix is slow — retrying",
  sub,
  progress,
  body,
  onRetry,
  className = "",
}: {
  title?: string;
  sub?: string;
  /** 0..1 of the countdown. */
  progress?: number;
  body?: ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={`flex flex-col gap-4 rounded-card border border-line bg-card p-[22px] ${className}`}>
      <div className="flex items-center gap-3 rounded-field bg-down-soft px-3.5 py-3">
        <Timer size={16} className="shrink-0 text-down" />
        <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <span className="font-sans text-[14px] font-medium leading-[17px] text-ink">{title}</span>
          {sub ? (
            <span className="font-sans text-[12px] leading-[15px] text-ink-2">
              <Nums>{sub}</Nums>
            </span>
          ) : null}
        </span>
        {onRetry ? (
          <button type="button" onClick={onRetry} className="shrink-0 rounded-full border border-ink px-3 py-[7px] font-sans text-[12px] font-medium leading-[15px] text-ink hover:bg-ink hover:text-on-ink">
            Retry now
          </button>
        ) : null}
      </div>
      {progress !== undefined ? (
        <span className="relative h-[3px] overflow-hidden rounded-[2px] bg-ink-a1" aria-hidden="true">
          <span className="absolute inset-y-0 left-0 rounded-[2px] bg-down transition-[width] duration-1000 ease-linear" style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      ) : null}
      {body ? <p className="font-sans text-[13px] leading-[1.5] text-ink-2">{body}</p> : null}
    </div>
  );
}

/** "Offline Panel" (g2jwa1): pulse mark · title · last mark · stale spark · reconnecting chip. */
export function OfflinePanel({ body, spark, className = "" }: { body: ReactNode; spark?: ReactNode; className?: string }) {
  return (
    <div role="alert" className={`flex flex-col gap-5 rounded-card border border-line bg-card p-[22px] sm:flex-row sm:items-center ${className}`}>
      <Grain fill="loading.offlinePulseImage" className="size-[120px] shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <p className="flex items-center gap-2">
          <WifiOff size={15} className="text-ink-2" />
          <span className="font-display text-[22px] leading-[22px] tracking-[-0.3px] text-ink">You&apos;re offline</span>
        </p>
        <p className="font-sans text-[13px] leading-[1.5] text-ink-2">{body}</p>
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1 opacity-70">{spark}</span>
          <span className="flex items-center gap-1.5 rounded-full bg-ink-a1 px-2.5 py-[5px] font-sans text-[12px] leading-[15px] text-ink-2">
            <span className="live-dot size-1.5 rounded-full bg-ink-3" aria-hidden="true" />
            Reconnecting…
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------- page skeletons

/**
 * App page header placeholder (screens 04–11, daily-use pass): the real `t-page` title ("Leaderboard",
 * "Profile") over a shimmer summary line. `eyebrow` is an optional sentence-case label above it.
 */
export function HeaderSkeleton({ eyebrow, title, subtitle = true }: { eyebrow?: string; title?: ReactNode; subtitle?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      {eyebrow ? <p className="t-label">{eyebrow}</p> : null}
      {title ? <h1 className="t-page text-ink">{title}</h1> : <Skel w={200} h={37} r={6} />}
      {subtitle ? <Skel w="min(520px, 80%)" h={14} className="mt-1.5" /> : null}
    </div>
  );
}

/** A table card of skeleton rows (leaderboard, activity, /proof). */
export function TableSkeleton({ rows = 6, className = "" }: { rows?: number; className?: string }) {
  const w = [120, 96, 140, 110, 84, 128, 100];
  return (
    <Busy label="Loading rows" className={`overflow-hidden rounded-card border border-line bg-card ${className}`}>
      <div className="flex gap-6 border-b border-line px-6 py-3.5">
        <Skel w={20} h={9} />
        <Skel w={60} h={9} />
        <Skel w={40} h={9} className="ml-auto" />
        <Skel w={60} h={9} />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-[62px] items-center gap-4 border-b border-line px-6 last:border-b-0">
          <Skel w={18} h={11} />
          <Skel w={30} h={30} r={15} />
          <Skel w={w[i % w.length]} h={12} />
          <Skel w={64} h={16} className="ml-auto" />
          <Skel w={110} h={12} className="hidden md:block" />
        </div>
      ))}
    </Busy>
  );
}

const ASSET_NAMES: Readonly<Record<string, string>> = { SOL: "Solana", ETH: "Ethereum", BTC: "Bitcoin" };
const TIMEFRAMES = ["1H", "4H", "1D", "1W", "1M"] as const;

/** "$70.00" / "$53,000.00" for a price field before the market's tick size is known. */
function fieldPrice(v: number): string {
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A small stale sparkline (Offline Panel): the last closes we have, greyed. */
export function StaleSpark({ values, className = "" }: { values: readonly number[]; className?: string }) {
  const pts = values.filter((v) => Number.isFinite(v));
  if (pts.length < 2) return null;
  const W = 340;
  const H = 34;
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const span = hi - lo || 1;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * (W - 6) + 1, H - 4 - ((v - lo) / span) * (H - 8)] as const);
  const last = xy[xy.length - 1] ?? [0, 0];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`h-[34px] w-full ${className}`} aria-hidden="true">
      <polyline points={xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} fill="none" stroke="var(--c-ink-3)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r="3" fill="var(--c-ink-3)" />
    </svg>
  );
}

/**
 * "Error · Phoenix slow" (x2DPv) wired to a real retry: counts the wait down ("retrying in 3s"),
 * the clay bar fills as it runs out, Retry now fires it straight away.
 */
export function SlowRetryPanel({ wait, lastMark, body, className = "" }: { wait: RetryWait; lastMark?: string | undefined; body: ReactNode; className?: string }) {
  const left = useCountdown(wait.delayMs, wait.key);
  const secs = Math.max(1, Math.ceil(left / 1000));
  return (
    <SlowPanel
      className={className}
      title={left > 0 ? `Phoenix is slow — retrying in ${secs}s` : "Phoenix is slow — retrying…"}
      sub={`Attempt ${wait.attempt} of ${wait.of}${lastMark ? ` · last mark ${lastMark}` : ""}`}
      progress={1 - left / wait.delayMs}
      onRetry={wait.retryNow}
      body={body}
    />
  );
}

/** "17:00:04 UTC" for the slow / offline copy. */
export function utcTime(iso: string | number | Date | undefined, seconds = true): string | undefined {
  if (iso === undefined) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return `${d.toISOString().slice(11, seconds ? 19 : 16)} UTC`;
}

/**
 * Screen 05 while the market loads (13 Loading states, FYobz + EVvRi): the real page around shimmer —
 * breadcrumb, ink avatar, timeframe tabs, the shimmer chart (stale line) with the "Fetching Phoenix
 * order book…" chip and its Wallet · Market · Order book checklist, the stats row, and a real ticket
 * shell holding the prices from the URL (`?u=&l=&d=&s=`), so nothing the person set is lost.
 * `wait` swaps the loader for the "Phoenix is slow" panel; offline swaps it for the Offline panel.
 */
export function MarketPageSkeleton({ symbol = "", wait }: { symbol?: string; wait?: RetryWait | null }) {
  const search = useSearchParams();
  const wallet = useWallet();
  const balance = useBalance(wallet.status === "connected" ? (wallet.account?.address ?? null) : null).data?.balance ?? null;
  const online = useOnline();
  const name = ASSET_NAMES[symbol];
  const down = directionFromUrl(search.get("d")) === "down";
  const stake = stakeFromUrl(search.get("s"), 5, 100, 10);
  // The URL's prices (when plausible: finite, positive, within the allowed band), else the default pair
  // the live ticket opens with (headlineLevels of the last mark this browser saw), so the question and
  // Target/Floor stay filled like 13; only chance and payout shimmer.
  const lastMark = useLastMark(symbol);
  const fromUrl = plausibleUrlLevels(search.get("u"), search.get("l"));
  const pair = fromUrl ?? (lastMark !== null ? headlineLevels(lastMark) : null);
  const levels = pair ? { target: down ? pair.lower : pair.upper, stop: down ? pair.upper : pair.lower, ...pair } : null;
  const stopName = down ? "Ceiling" : "Floor";
  const kept = levels ? (
    <>
      Your {level(levels.target)} and {level(levels.stop)} and your {usdShort(stake)} stake are kept.
    </>
  ) : (
    <>Your {usdShort(stake)} stake is kept.</>
  );

  let overlay: ReactNode;
  if (!online) {
    overlay = (
      <OfflinePanel
        className="w-[min(560px,calc(100%-32px))] text-left"
        body={<>We can&apos;t reach Phoenix without a connection. {kept} Your open bets keep running on-chain; betting resumes when you&apos;re back.</>}
      />
    );
  } else if (wait) {
    overlay = <SlowRetryPanel wait={wait} className="w-[min(520px,calc(100%-32px))] text-left" body={<>{kept} Betting is paused until a fresh Phoenix mark arrives — we never place a bet on a stale price.</>} />;
  } else {
    overlay = (
      <LoaderChip
        label="Fetching Phoenix order book…"
        steps={[
          { label: "Wallet", done: wallet.status !== "connecting" },
          { label: "Market", done: true },
          { label: "Order book", done: false },
        ]}
      />
    );
  }

  return (
    <div aria-busy="true" className="mx-auto w-full max-w-[1440px] px-5 pb-8 pt-7 md:px-8">
      <p role="status" className="sr-only">
        Loading the {symbol || "market"} market…
      </p>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-stretch">
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-center gap-4">
              <span aria-hidden="true" className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-ink font-display text-[26px] leading-none text-on-ink">
                {symbol.charAt(0) || "·"}
              </span>
              <div className="flex flex-col gap-1">
                <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px] leading-4">
                  <Link href="/markets" className="text-ink-3 hover:text-ink">
                    Markets
                  </Link>
                  <span aria-hidden="true" className="text-ink-3">
                    /
                  </span>
                  <span className="font-medium text-ink-2">{name ? `${symbol} · ${name}` : symbol || "…"}</span>
                </nav>
                <div className="flex items-end gap-3.5">
                  <Skel w={148} h={44} r={6} />
                  <Skel w={84} h={13} className="mb-0.5" />
                </div>
              </div>
            </div>
            <div aria-hidden="true" className="flex gap-0.5 rounded-field border border-line bg-card p-[3px]">
              {TIMEFRAMES.map((t) => (
                <span key={t} className={`flex h-[27px] items-center rounded-[7px] px-[13px] text-[12px] leading-[15px] ${t === "1W" ? "bg-ink text-on-ink" : "text-ink-2"}`}>
                  {t}
                </span>
              ))}
            </div>
          </header>

          <Grain fill="loading.priceChartShimmer" className="relative h-[420px] border border-line md:h-[520px] lg:h-[640px]">
            <div className="absolute inset-x-0 top-[44%] flex justify-center lg:top-[58%]">{overlay}</div>
            <span className="absolute bottom-5 left-6 font-sans text-[13px] leading-4 text-ink-2">Odds appear when the live {symbol || "Phoenix"} mark arrives</span>
          </Grain>

          <div className="grid min-h-[88px] grid-cols-2 items-center gap-y-4 px-1 py-3 md:grid-cols-4">
            {(
              [
                ["24h range", 120],
                ["To target", 80],
                [`To ${stopName.toLowerCase()}`, 60],
                ["Settles on", 150],
              ] as const
            ).map(([label, w]) => (
              <div key={label} className="flex flex-col gap-2">
                <span className="font-sans text-[13px] leading-4 text-ink-2">{label}</span>
                <Skel w={w} h={12} />
              </div>
            ))}
          </div>
        </div>

        {/* The ticket shell (EVvRi): the person's own prices stay put while the odds load. */}
        <div className="w-full shrink-0 lg:w-[400px]">
          <section aria-label="Bet ticket, waiting for live odds" className="flex flex-col gap-3 rounded-card border border-line bg-card p-6 lg:min-h-[832px]">
            {levels ? (
              <h2 className="font-display text-[32px] leading-[1.12] tracking-[-1px] text-ink">
                Will {symbol} hit <span className="num text-up">{level(levels.target)}</span>
                <br />
                <span className="before-word">before</span>{" "}
                <span className="text-down">
                  <span className="num">{level(levels.stop)}</span>?
                </span>
              </h2>
            ) : (
              <div className="font-display text-[32px] leading-[1.12] tracking-[-1px] text-ink">
                <div className="flex items-center gap-2.5">
                  Will {symbol} hit <Skel w={64} h={28} r={5} />
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="before-word">before</span> <Skel w={64} h={28} r={5} />?
                </div>
              </div>
            )}
            <div aria-hidden="true" className="flex h-[38px] gap-[3px] rounded-field bg-canvas p-[3px]">
              {(
                [
                  ["up", down ? "Ceiling first" : "Target first"],
                  ["down", down ? "Target first" : "Floor first"],
                ] as const
              ).map(([d, label]) => {
                const on = (d === "down") === down;
                return (
                  <span key={d} className={`flex flex-1 items-center justify-center gap-1.5 rounded-md text-[13px] leading-4 ${on ? "bg-raised font-medium text-ink shadow-[inset_0_0_0_1px_var(--c-line)]" : "text-ink-2"}`}>
                    {d === "up" ? <ArrowUpRight size={14} className={on ? "text-up" : "text-ink-3"} /> : <ArrowDownRight size={14} className={on ? "text-up" : "text-ink-3"} />}
                    {label}
                  </span>
                );
              })}
            </div>
            <div className="flex flex-col gap-2.5 pt-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] leading-4 text-ink-2">Your prices</span>
                <span aria-hidden="true" className="flex gap-1.5">
                  {["Tight", "Wide", "Custom"].map((p) => (
                    <span
                      key={p}
                      className={`flex h-[25px] items-center rounded-full px-[10px] text-[12px] leading-[15px] ${p === "Custom" ? "bg-raised font-medium text-ink shadow-[inset_0_0_0_1px_var(--c-ink)]" : "text-ink-2 shadow-[inset_0_0_0_1px_var(--c-line-2)]"}`}
                    >
                      {p}
                    </span>
                  ))}
                </span>
              </div>
              <div className="flex gap-2">
                {(
                  [
                    [down ? "Ceiling" : "Target", levels?.upper, down ? "down" : "up"],
                    [down ? "Target" : "Floor", levels?.lower, down ? "up" : "down"],
                  ] as const
                ).map(([label, v, tone]) => (
                  <div key={label} className="flex min-w-0 flex-1 flex-col gap-1 rounded-field border border-line-2 bg-raised px-3 py-2.5">
                    <span className="flex items-center gap-1.5 text-[12px] leading-[15px] text-ink-3">
                      <span aria-hidden="true" className={`h-0.5 w-2 rounded-full ${tone === "up" ? "bg-up" : "bg-down"}`} />
                      {label}
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      {v !== undefined ? <span className="num truncate text-[15px] leading-[18px] text-ink">{fieldPrice(v)}</span> : <Skel w={72} h={16} />}
                      <Skel w={40} h={10} r={3} />
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-1.5 flex items-end justify-between gap-3 border-t border-line pt-4">
              <div className="flex flex-col gap-2">
                <span className="text-[12px] leading-[15px] text-ink-3">Chance</span>
                <Skel w={132} h={44} r={8} />
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <Skel w={150} h={10} r={3} />
                <Skel w={104} h={10} r={3} />
              </div>
            </div>
            <div className="flex flex-col gap-2 pt-1">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] leading-4 text-ink-2">Stake</span>
                <span className="text-[12px] leading-[15px] text-ink-3">
                  <Nums>{balance !== null ? `Balance ${usd(balance)}` : "$5 to $100"}</Nums>
                </span>
              </div>
              <div className="flex h-[46px] items-center gap-2 rounded-field border border-ink bg-raised px-3.5">
                <span className="num text-[20px] leading-none text-ink">$</span>
                <span className="num flex-1 text-[16px] font-medium leading-5 text-ink">{stake.toFixed(2)}</span>
                <span className="font-sans text-[13px] leading-4 text-ink-2">USDC</span>
              </div>
              <div aria-hidden="true" className="flex gap-1.5">
                {["$10", "$25", "$50", "Max"].map((c) => (
                  <span
                    key={c}
                    className={`num flex h-[27px] flex-1 items-center justify-center rounded-full text-[12px] leading-[15px] ${c === `$${stake}` ? "bg-ink text-on-ink" : "text-ink-2 shadow-[inset_0_0_0_1px_var(--c-line-2)]"}`}
                  >
                    {c}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-3 pt-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] leading-4 text-ink-2">If right{levels ? ` · ${level(levels.target)} first` : ""}</span>
                <Skel w={72} h={16} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] leading-4 text-ink-2">If wrong{levels ? ` · ${level(levels.stop)} first` : ""}</span>
                <Skel w={56} h={16} />
              </div>
            </div>
            <div className="mt-1 flex flex-col gap-[9px] rounded-field bg-canvas p-3.5">
              <span className="text-[12px] font-medium leading-[15px] text-ink-2">Under the hood</span>
              <Skel w="92%" h={9} r={3} />
              <Skel w="68%" h={9} r={3} />
            </div>
            <div className="mt-auto flex flex-col gap-3 pt-6">
              <button type="button" disabled className="btn btn-primary btn-lg h-12 w-full disabled:opacity-[0.36]">
                Waiting for live odds
              </button>
              <p className="text-center text-[12px] leading-[1.5] text-ink-3">Your prices stay as set. Chance and payout fill in the moment Phoenix answers.</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** Generic app-page skeleton for screens 08–11: header + three cards + a table (32 px app gutters). */
export function AppPageSkeleton({ eyebrow, title }: { eyebrow?: string; title?: ReactNode }) {
  return (
    <div className="page-app flex flex-col gap-10 pb-20 pt-8 md:pt-10">
      <HeaderSkeleton {...(eyebrow ? { eyebrow } : {})} {...(title ? { title } : {})} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <MarketCardSkeleton />
        <OpenBetRowsSkeleton />
        <ChancePayoutSkeleton />
      </div>
      <TableSkeleton rows={6} />
    </div>
  );
}

/** /leaderboard while it loads (10 VHh9f layout): title · period pills · podium (440/380/340) · table + side cards. */
export function LeaderboardSkeleton() {
  return (
    <div className="page-app flex flex-col gap-10 pb-20 pt-8 md:pt-10">
      <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <HeaderSkeleton title="Leaderboard" />
        <Skel w={252} h={40} r={999} />
      </div>
      <Busy label="Loading the podium" className="flex flex-col gap-5 lg:flex-row lg:items-end">
        {[380, 440, 340].map((h, i) => (
          <div key={h} className={`relative isolate flex flex-col justify-end gap-2.5 overflow-hidden rounded-card border border-line bg-card p-7 lg:flex-1 ${i === 1 ? "order-first lg:order-none" : ""}`} style={{ height: h }}>
            {/* Where the card's art / live chart will be: the shimmer grain, fading into the card. */}
            <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-[1]" style={{ height: h - 150 }}>
              <Grain fill="loading.priceChartShimmer" layer radius={0} />
              <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, transparent 55%, var(--c-card) 100%)" }} />
            </div>
            <Skel w={48} h={14} />
            <Skel w={i === 1 ? 220 : 180} h={i === 1 ? 38 : 32} r={6} />
            <Skel w={90} h={11} />
            <div className="flex gap-6 border-t border-line pt-3.5">
              <Skel w={48} h={30} />
              <Skel w={32} h={30} />
              <Skel w={140} h={30} className="ml-auto" />
            </div>
          </div>
        ))}
      </Busy>
      <div className="flex flex-col gap-10 min-[1400px]:flex-row">
        <TableSkeleton rows={7} className="min-w-0 flex-1" />
        <div className="flex flex-col gap-3.5 min-[1400px]:w-[360px]">
          <OpenBetRowsSkeleton rows={3} />
          <OpenBetRowsSkeleton rows={3} />
        </div>
      </div>
    </div>
  );
}

/** Card title as the real cards set it (Profile analytics, Activity, side cards). */
function CardTitle({ children }: { children: ReactNode }) {
  return <p className="font-display text-[22px] leading-none tracking-[-0.4px] text-ink">{children}</p>;
}

/**
 * /profile while it loads (11 vqvKC layout, skeleton rule from 13): title + summary and the
 * profile-mark pill · wallet card (its real grain) + P&L chart · Win rate by asset, Bets by asset,
 * Your stats · Activity + the side cards. Same boxes and heights as ProfileScreen, so nothing jumps.
 */
export function ProfileSkeleton() {
  return (
    <div className="page-app flex flex-col gap-6 pb-14 pt-8 md:pt-10">
      <div className="flex flex-col justify-between gap-6 pb-4 lg:flex-row lg:items-end">
        <HeaderSkeleton title="Profile" />
        <div className="flex shrink-0 items-center gap-4 self-start rounded-[48px] border border-line bg-card py-2.5 pl-2.5 pr-6 lg:self-auto">
          <Skel w={76} h={76} r={38} />
          <div className="flex flex-col gap-2">
            <Skel w={120} h={11} />
            <Skel w={190} h={20} r={5} />
            <Skel w={140} h={10} />
          </div>
        </div>
      </div>
      <Busy label="Loading your account" className="grid grid-cols-1 gap-6 lg:grid-cols-[440px_minmax(0,1fr)]">
        <Grain fill="profile.walletCard" className="flex min-h-[356px] flex-col justify-between gap-3.5 rounded-card border border-line px-7 pb-7 pt-[22px]">
          <div className="flex items-center justify-between">
            <Skel w={182} h={34} r={999} />
            <Skel w={56} h={12} />
          </div>
          <div className="flex flex-col gap-2.5">
            <span className="font-sans text-[13px] leading-4 text-ink-2">Available to bet</span>
            <Skel w={220} h={60} r={8} />
          </div>
          <div className="flex flex-col border-t border-ink-a2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-2.5 border-b border-ink-a1 py-[7px] last:border-b-0">
                <Skel w={44} h={12} />
                <Skel w={120} h={10} className="flex-1" style={{ maxWidth: 120 }} />
                <Skel w={64} h={13} className="ml-auto" />
              </div>
            ))}
          </div>
          <div className="flex gap-2.5">
            <Skel h={44} r={999} className="flex-1" style={{ width: "auto" }} />
            <Skel h={44} r={999} className="flex-1" style={{ width: "auto" }} />
          </div>
        </Grain>
        <div className="flex min-h-[356px] flex-col gap-[18px] rounded-card border border-line bg-card px-7 pb-[22px] pt-6">
          <div className="flex justify-between gap-4">
            <div className="flex flex-col gap-2">
              <span className="font-sans text-[13px] leading-4 text-ink-3">P&amp;L</span>
              <Skel w={180} h={40} r={6} />
            </div>
            <Skel w={180} h={30} r={999} />
          </div>
          <Grain fill="loading.priceChartShimmer" className="min-h-[200px] flex-1 border border-line" />
        </div>
      </Busy>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        <div className="flex flex-col gap-5 rounded-card border border-line bg-card px-6 pb-6 pt-[22px] md:min-h-[262px]">
          <div className="flex items-end justify-between">
            <CardTitle>Win rate by asset</CardTitle>
            <Skel w={90} h={11} />
          </div>
          <div className="flex flex-col gap-3.5">
            {[0.59, 0.57, 0.71, 0.5, 0.5].map((w, i) => (
              <div key={i} className="flex h-[15px] items-center gap-3.5">
                <Skel w={30} h={10} />
                <Skel h={8} className="flex-1" style={{ width: "auto", opacity: 0.4 + w * 0.6 }} />
                <Skel w={72} h={10} />
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-5 rounded-card border border-line bg-card px-6 pb-6 pt-[22px] md:min-h-[262px]">
          <div className="flex items-end justify-between">
            <CardTitle>Bets by asset</CardTitle>
            <Skel w={54} h={11} />
          </div>
          <Skel h={10} r={3} />
          <div className="flex flex-col">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-2.5 border-b border-line py-[6.5px]">
                <Skel w={8} h={8} r={2} />
                <Skel w={36} h={10} />
                <Skel w={44} h={10} className="ml-auto" />
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-5 rounded-card border border-line bg-card px-6 pb-[3px] pt-[22px] md:col-span-2 md:min-h-[262px] xl:col-span-1">
          <div className="flex items-end justify-between">
            <CardTitle>Your stats</CardTitle>
            <span className="t-label">All time</span>
          </div>
          <div className="grid grid-cols-2 border-t border-line">
            {["Avg. stake", "Avg. hold", "Best bet", "Longest streak"].map((l, i) => (
              <div key={l} className={`flex flex-col gap-1.5 py-[15px] ${i % 2 ? "border-l border-line pl-[18px]" : ""} ${i > 1 ? "border-t border-line" : ""}`}>
                <span className="t-stat-label">{l}</span>
                <Skel w={96} h={24} r={5} />
                <Skel w={80} h={10} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <TableSkeleton rows={6} className="min-w-0" />
        <div className="flex flex-col gap-6">
          <OpenBetRowsSkeleton rows={3} />
        </div>
      </div>
    </div>
  );
}
