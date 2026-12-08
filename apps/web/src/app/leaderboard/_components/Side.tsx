"use client";

import Link from "next/link";
import { useState } from "react";
import { CallQ } from "@/components/proof/CallQ";
import { CornerDownLeft, X } from "@/components/proof/icons";
import { Art } from "@/components/ui/Art";
import { chanceOverlay, Grain } from "@/components/ui/Grain";
import { ArrowUpRight, Check } from "@/components/ui/icons";
import type { FeedItem, FeedResponse } from "@/lib/api-types";
import type { BetView } from "@/lib/api/types";
import { pct, shortAddress, usdSigned } from "@/lib/format";
import { Nums } from "@/components/ui/Nums";
import { useResource } from "@/lib/hooks/use-resource";
import { resultOf, SETTLED_STATUSES, stopOf, targetOf, useMyBets } from "@/components/proof/use-my-bets";
import { DemoTag } from "@/components/ui/DemoTag";
import { useDemoBets } from "@/lib/demo/use-demo";
import { useSession } from "@/lib/session/SessionProvider";
import type { Caller } from "../board";
import { winStats } from "@/lib/win-rate";
import { posterVars } from "./posters";
import { Move, ROW_GRID, WinBar } from "./Table";

const SETTLED = SETTLED_STATUSES;

// ------------------------------------------------------------------------------------ You pinned

/**
 * "You Pinned" (j0rxz): the connected wallet's own row on the night surface. In demo mode the row is
 * the demo's own result, labelled "Your demo · not ranked" and never given a rank (user fix #5).
 */
export function YouRow({ callers, from }: { callers: readonly Caller[]; from: string | null }) {
  const session = useSession();
  if (session.kind === "demo") return <DemoYouRow from={from} />;
  return <WalletYouRow callers={callers} from={from} />;
}

function WalletYouRow({ callers, from }: { callers: readonly Caller[]; from: string | null }) {
  const session = useSession();
  const { address, bets } = useMyBets();
  const short = address ? shortAddress(address) : null;
  const me = short ? (callers.find((c) => c.wallet === short) ?? null) : null;
  const t0 = from ? Date.parse(from) : -Infinity;
  const mine = (bets ?? []).filter((b) => !b.isCanary);
  const settled = mine.filter((b) => SETTLED.has(b.status) && b.settledAt && Date.parse(b.settledAt) > t0);
  // Win rate over bets settled at a level only (cash-outs aren't losses): lib/win-rate.
  const w = winStats(settled);
  const won = w.won;
  const pnl = settled.reduce((s, b) => s + (resultOf(b) ?? 0), 0);
  const best = settled.reduce<BetView | null>((a, b) => ((resultOf(b) ?? -Infinity) > (a ? (resultOf(a) ?? -Infinity) : -Infinity) ? b : a), null);
  const opened = mine.filter((b) => Date.parse(b.openedAt) > t0).length;

  return (
    <div
      className={`${ROW_GRID} min-h-[66px] rounded-card border border-transparent bg-night px-6 py-[18px] text-on-night [[data-theme=dark]_&]:border-line`}
      aria-label="Your rank"
    >
      <span className="num text-[12px] leading-[15px] text-on-night-2">{me ? me.rank.toLocaleString("en-US") : "—"}</span>
      <span className="hidden lg:block">{me ? <Move move={me.move} night /> : <span className="font-sans text-[12px] text-on-night-2">—</span>}</span>
      <span className="flex min-w-0 items-center gap-3">
        {address ? (
          <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-on-night font-sans text-[12px] text-night">YO</span>
        ) : (
          // Signed out there is no "you" to abbreviate: an empty seat ring instead of initials.
          <span aria-hidden="true" className="size-[30px] shrink-0 rounded-full border border-dashed border-on-night-2 opacity-70" />
        )}
        <span className="truncate font-sans text-[15px] font-medium leading-[18px]">{short ? `You · ${short}` : "You"}</span>
      </span>
      {address ? (
        <>
          <span className="num hidden text-right text-[14px] leading-[17px] lg:block">{opened}</span>
          <span className="hidden items-center justify-end gap-2.5 lg:flex">
            <WinBar rate={w.rate ?? 0} night />
            <span className="whitespace-nowrap font-sans text-[13px] leading-4">
              {won} of {w.decided}
            </span>
          </span>
          <span className={`t-figure text-right ${pnl < 0 ? "text-down-night" : "text-up-night"}`}>{usdSigned(pnl)}</span>
          <span className="hidden min-w-0 items-end gap-2 lg:flex">
            {best ? (
              <>
                <span className="pb-px font-sans text-[12px] leading-[15px] text-on-night-2">{best.symbol}</span>
                <CallQ target={targetOf(best)} stop={stopOf(best)} size={16} tone="night" />
              </>
            ) : (
              <Link href="/markets" className="font-sans text-[13px] text-on-night-2 underline-offset-4 hover:underline">
                Settle a bet to rank
              </Link>
            )}
          </span>
        </>
      ) : (
        <span className="col-span-1 flex items-center justify-end gap-2.5 lg:col-span-4">
          <span className="mr-1.5 hidden font-sans text-[13px] text-on-night-2 lg:inline">Connect to see your rank</span>
          {session.realAvailable ? (
            <button type="button" onClick={() => void session.connectWallet()} className="btn btn-paper btn-sm">
              Connect wallet
            </button>
          ) : null}
          <button type="button" onClick={() => void session.startDemo()} className="btn btn-sm border border-night-line text-on-night hover:bg-night-2">
            Try demo
          </button>
        </span>
      )}
    </div>
  );
}

/** The demo's own result over the same window, on the night row, clearly outside the ranking. */
function DemoYouRow({ from }: { from: string | null }) {
  const { bets } = useDemoBets();
  const t0 = from ? Date.parse(from) : -Infinity;
  const settled = bets.filter((b) => SETTLED.has(b.status) && b.settledAt && Date.parse(b.settledAt) > t0);
  // Win rate over bets settled at a level only (cash-outs aren't losses): lib/win-rate.
  const w = winStats(settled);
  const won = w.won;
  const pnl = settled.reduce((s, b) => s + (resultOf(b) ?? 0), 0);
  const best = settled.reduce<BetView | null>((a, b) => ((resultOf(b) ?? -Infinity) > (a ? (resultOf(a) ?? -Infinity) : -Infinity) ? b : a), null);
  const opened = bets.filter((b) => Date.parse(b.openedAt) > t0).length;
  return (
    <div className="flex flex-col gap-2">
      <div
        className={`${ROW_GRID} min-h-[66px] rounded-card border border-dashed border-night-line bg-night px-6 py-[18px] text-on-night`}
        aria-label="Your demo result, not ranked"
      >
        <span className="font-sans text-[12px] leading-[15px] text-on-night-2" title="Demo results are never ranked">
          —
        </span>
        <span className="hidden font-sans text-[12px] text-on-night-2 lg:block">—</span>
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full border border-dashed border-on-night-2 font-sans text-[11px] text-on-night-2">
            D
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-sans text-[15px] font-medium leading-[18px]">
              Your demo<span className="hidden lg:inline"> · not ranked</span>
            </span>
            <span className="truncate font-sans text-[12px] leading-[15px] text-on-night-2 lg:hidden">
              Not ranked · {won} of {w.decided} won
            </span>
          </span>
        </span>
        <span className="num hidden text-right text-[14px] leading-[17px] lg:block">{opened}</span>
        <span className="hidden items-center justify-end gap-2.5 lg:flex">
          <WinBar rate={w.rate ?? 0} night />
          <span className="whitespace-nowrap font-sans text-[13px] leading-4">
            {won} of {w.decided}
          </span>
        </span>
        <span className={`t-figure text-right ${pnl < 0 ? "text-down-night" : "text-up-night"}`}>{usdSigned(pnl)}</span>
        <span className="hidden min-w-0 items-end gap-2 lg:flex">
          {best ? (
            <>
              <span className="pb-px font-sans text-[12px] leading-[15px] text-on-night-2">{best.symbol}</span>
              <CallQ target={targetOf(best)} stop={stopOf(best)} size={16} tone="night" />
            </>
          ) : (
            <Link href="/markets" className="font-sans text-[13px] text-on-night-2 underline-offset-4 hover:underline">
              Settle a demo bet
            </Link>
          )}
        </span>
      </div>
      <p className="flex flex-wrap items-center gap-2 px-1 font-sans text-[12px] leading-[15px] text-ink-3">
        <DemoTag />
        Demo results use demo money on live prices. They are never ranked or mixed with real players.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------------------------ Live feed

const VERB: Record<string, string> = { WON: "won", LOST_STOP: "stopped", LOST_LIQUIDATED: "stopped", CASHED_OUT: "cashed out" };

/** A feed line as the mockup prints it (k2xiZ7). `meta` is the grey third line. */
interface Line {
  readonly key: string;
  readonly href: string | null;
  readonly who: string;
  readonly verb: string;
  readonly when: string;
  readonly target: number;
  readonly stop: number;
  readonly meta: string;
  readonly won: boolean;
}

/** The mockup's three sample lines, for `?sample=1` (dev only), labelled "sample". */
const SAMPLE_LINES: readonly Line[] = [
  { key: "s1", href: null, who: "@lowtide", verb: "opened", when: "12s", target: 50_000, stop: 44_000, meta: "BTC · $50 at 41.0% · back $121.95", won: false },
  { key: "s2", href: null, who: "@fernwood", verb: "won", when: "48s", target: 0.59, stop: 0.55, meta: "SUI · $30 at 37.5% · +$50.00", won: true },
  { key: "s3", href: null, who: "@kestrel", verb: "cashed out", when: "1m", target: 66, stop: 57, meta: "SOL · $20 at 27.8% → $38.64 · +$18.64", won: false },
];

const ago = (s: number) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`);

/** "Live Feed" (k2xiZ7): the public real-bet feed (10 s delay, bucketed stakes), newest 3. */
export function LiveFeed({ sample = false }: { sample?: boolean }) {
  const res = useResource<FeedResponse>(
    "lb-feed",
    async (signal) => {
      const r = await fetch("/api/feed", { signal, headers: { accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { data: (await r.json()) as FeedResponse, source: "api" };
    },
    { refreshMs: 10_000 },
  );
  const [mountedAt] = useState(() => Date.now());
  const now = Date.parse(res.data?.updatedAt ?? "") || mountedAt;
  const real = (res.data?.items ?? []).filter((i) => !i.isDemo).slice(0, 3).map((it) => lineOf(it, now));
  const lines = sample ? SAMPLE_LINES : real;
  return (
    <section aria-labelledby="feed-title" className="overflow-hidden rounded-card border border-line bg-card">
      <header className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 id="feed-title" className="font-display text-[22px] leading-[22px] tracking-[-0.4px] text-ink">
          Live
        </h2>
        <span className="flex items-center gap-1.5">
          <span className="live-dot size-1.5 rounded-full bg-up" aria-hidden="true" />
          <span className="t-caption text-ink-3">{sample ? "live feed · sample" : `live feed · ${res.data?.delaySeconds ?? 10}s delay`}</span>
        </span>
      </header>
      {lines.length === 0 ? (
        <p className="t-body-sm px-5 py-6 text-ink-2">
          {res.loading ? "Loading the feed…" : res.error ? "The feed is unreachable right now." : "No bets yet. Each one shows here a few seconds after it is confirmed on Solana."}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {lines.map((l) => (
            <FeedRow key={l.key} line={l} />
          ))}
        </ul>
      )}
    </section>
  );
}

function lineOf(it: FeedItem, now: number): Line {
  const up = it.direction === "up_first";
  const s = Math.max(0, Math.round((now - Date.parse(it.openedAt)) / 1000));
  return {
    key: it.code,
    href: `/b/${it.code}`,
    who: it.wallet,
    verb: VERB[it.status] ?? "opened",
    when: ago(s),
    target: up ? it.upper : it.lower,
    stop: up ? it.lower : it.upper,
    meta: `${it.symbol} · ${it.stakeBucket} at ${pct(it.chanceAtEntry)}${it.isCanary ? " · team test" : ""}`,
    won: it.status === "WON",
  };
}

function FeedRow({ line: l }: { line: Line }) {
  const Icon = l.won ? Check : l.verb === "cashed out" ? CornerDownLeft : l.verb === "stopped" ? X : ArrowUpRight;
  const body = (
    <>
      <span className={`flex size-[26px] shrink-0 items-center justify-center rounded-full ${l.won ? "bg-up-soft text-up" : "bg-ink-a1 text-ink-2"}`}>
        <Icon size={13} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[5px]">
        <span className="flex justify-between gap-3">
          <span className="flex gap-[5px] font-sans text-[13px] leading-4">
            <span className="font-medium text-ink">{l.who}</span>
            <span className="text-ink-3">{l.verb}</span>
          </span>
          <span className="font-sans text-[12px] leading-[15px] text-ink-3">{l.when}</span>
        </span>
        <CallQ target={l.target} stop={l.stop} size={17} className="text-ink" />
        <span className={`font-sans text-[12px] leading-[15px] ${l.won ? "text-up-text" : "text-ink-3"}`}>
          <Nums>{l.meta}</Nums>
        </span>
      </span>
    </>
  );
  return (
    <li>
      {l.href ? (
        <Link href={l.href} className="flex gap-3 px-5 py-3 hover:bg-ink-a1/40">
          {body}
        </Link>
      ) : (
        <div className="flex gap-3 px-5 py-3">{body}</div>
      )}
    </li>
  );
}

// ------------------------------------------------------------------------------------ Your marks

const markDay = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "";

/** "Your Marks Card" (JQfm5): marks derived from the wallet's own settled bets (`sample`: the mockup's). */
export function MarksCard({ sample = false }: { sample?: boolean }) {
  const session = useSession();
  const wallet = useMyBets();
  const demoBets = useDemoBets();
  // Demo: the marks the demo bets would earn, labelled as demo (they are not kept with a wallet).
  const demo = !sample && session.kind === "demo";
  const address = demo ? "demo" : wallet.address;
  const bets = demo ? demoBets.bets : wallet.bets;
  const mine = (bets ?? []).filter((b) => !b.isCanary);
  const settled = mine.filter((b) => SETTLED.has(b.status));
  const wins = settled.filter((b) => b.status === "WON");
  const decided = winStats(settled).decided;
  const longShot = wins.filter((b) => b.chanceAtEntry <= 0.3).sort((a, b) => Date.parse(a.settledAt ?? "") - Date.parse(b.settledAt ?? ""))[0];
  const rate = decided ? wins.length / decided : 0;
  const steady = decided >= 50 && rate >= 0.55;
  const s = sample
    ? {
        long: { meta: "Won SUI at 30.0% · +$46.67", tag: "Nov 28", earned: true },
        steady: { meta: "41 of 71 won · 58%", tag: "Dec 2", earned: true, rate: 0.577 },
        fifty: { meta: "41 of 50 wins · 9 to go", tag: "Next", earned: false },
      }
    : {
        long: {
          meta: longShot ? `Won ${longShot.symbol} at ${pct(longShot.chanceAtEntry)} · ${usdSigned(resultOf(longShot) ?? 0)}` : "Win a bet priced at 30% or less",
          tag: longShot ? markDay(longShot.settledAt) : address ? "Open" : "—",
          earned: !!longShot,
        },
        steady: {
          meta: address ? `${wins.length} of ${decided} won · ${pct(rate, 0)}` : "55%+ won over 50 bets",
          tag: steady ? "Earned" : address ? `${Math.min(decided, 50)}/50` : "—",
          earned: steady,
          rate: decided ? rate : 0.577,
        },
        fifty: {
          meta: address ? `${Math.min(wins.length, 50)} of 50 wins · ${Math.max(0, 50 - wins.length)} to go` : "50 bets that touched first",
          tag: wins.length >= 50 ? "Earned" : "Next",
          earned: wins.length >= 50,
        },
      };
  return (
    <section aria-labelledby="marks-title" className="flex flex-col gap-1 rounded-card border border-line bg-card px-5 pb-1.5 pt-4">
      <header className="flex items-end justify-between pb-2">
        <h2 id="marks-title" className="flex items-end gap-1.5 font-display text-[22px] leading-[22px] text-ink">
          Earned <span className="before-word">before</span> luck
        </h2>
        {demo ? <DemoTag label="Demo marks" /> : <span className="t-label">Your marks</span>}
      </header>
      <MarkRow art={<Art name="badge" small className="size-12 rounded-full" />} round title="Long shot" {...s.long} />
      <MarkRow
        art={
          <Grain fill="leaderboard.steadyHandArt" className="size-12" style={posterVars("leaderboard.steadyHandArt")} uniforms={{ u_chance: s.steady.rate }}>
            <span aria-hidden="true" className="absolute inset-0" style={{ background: chanceOverlay(s.steady.rate, 180, "art") }} />
          </Grain>
        }
        title="Steady hand"
        {...s.steady}
      />
      <MarkRow art={<Grain fill="leaderboard.nextMarkArt" className="size-12" style={posterVars("leaderboard.nextMarkArt")} />} title="Fifty touches" {...s.fifty} />
    </section>
  );
}

function MarkRow({ art, title, meta, tag, earned, round = false }: { art: React.ReactNode; title: string; meta: string; tag: string; earned: boolean; round?: boolean }) {
  return (
    <div className="flex items-center gap-3.5 border-t border-line py-2.5">
      <span className={`relative size-12 shrink-0 overflow-hidden ${round ? "rounded-full" : "rounded-md"}`}>{art}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-display text-[17px] leading-[1.2] text-ink">{title}</span>
        <span className="truncate font-sans text-[12px] leading-[15px] text-ink-3">
          <Nums>{meta}</Nums>
        </span>
      </span>
      <span className={`t-label shrink-0 ${earned ? "text-up-text" : ""}`}>{tag}</span>
    </div>
  );
}
