import Link from "next/link";
import type { ReactNode } from "react";
import { CallQ } from "@/components/proof/CallQ";
import { ArrowDown, ArrowUp } from "@/components/proof/icons";
import { Grain } from "@/components/ui/Grain";
import { ArrowRight } from "@/components/ui/icons";
import type { GrainFillName } from "@/lib/grain-fills";
import { pct, usdSigned } from "@/lib/format";
import { Nums } from "@/components/ui/Nums";
import { posterVars } from "./posters";
import type { Caller } from "../board";

/**
 * Columns of design.pen "Ranked Table" (b2A82): # 44 · move 48 · caller fill · bets 56 · win 108 ·
 * P&L 110 · best 200, gap 24 — the Player column takes the slack, so at 976 px the Bets column
 * starts at x 406 and Best bet at 752, as in the mockup.
 */
export const ROW_GRID =
  "grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-4 lg:grid-cols-[44px_48px_minmax(0,1fr)_56px_108px_110px_200px] lg:gap-x-6";

/** The mockup cycles these grain avatars down the table (Row 4 … Row 10). */
const AVATARS: readonly GrainFillName[] = [
  "leaderboard.avatarGrain1",
  "leaderboard.avatarGrain2",
  "leaderboard.avatarGrain3",
  "leaderboard.avatarGrain4",
  "leaderboard.avatarGrain5",
  "leaderboard.avatarGrain12",
  "leaderboard.avatarGrain22",
];

/** Poster stills (posters.ts): Grain 12 / 22 are the same art as 1 / 2. */
const AVATAR_POSTER = [
  "leaderboard.avatarGrain1",
  "leaderboard.avatarGrain2",
  "leaderboard.avatarGrain3",
  "leaderboard.avatarGrain4",
  "leaderboard.avatarGrain5",
  "leaderboard.avatarGrain1",
  "leaderboard.avatarGrain2",
] as const;

export const initials = (wallet: string) => wallet.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase();

export function GrainAvatar({ wallet, index, label }: { wallet: string; index: number; label?: string | null | undefined }) {
  return (
    <Grain fill={AVATARS[index % AVATARS.length]!} style={posterVars(AVATAR_POSTER[index % AVATARS.length]!)} className="flex size-[30px] shrink-0 items-center justify-center border border-ink-a1">
      <span aria-hidden="true" className="font-sans text-[12px] font-medium leading-none text-ink">
        {label ?? initials(wallet)}
      </span>
    </Grain>
  );
}

export function Move({ move, night = false }: { move: Caller["move"]; night?: boolean }) {
  if (move === "new")
    return <span className="rounded-xs bg-ink-a1 px-[5px] py-0.5 font-sans text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-2">New</span>;
  if (move === null || move === 0) return <span className={`font-sans text-[12px] leading-[15px] ${night ? "text-on-night-2" : "text-ink-3"}`}>—</span>;
  const up = move > 0;
  const icon = up ? (night ? "text-up-night" : "text-up") : night ? "text-down-night" : "text-down";
  const text = up ? (night ? "text-up-night" : "text-up-text") : night ? "text-down-night" : "text-down-text";
  return (
    <span className={`inline-flex items-center gap-[3px] ${text}`}>
      <span className={icon}>{up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}</span>
      <span className="num text-[12px] leading-[15px]">{Math.abs(move)}</span>
      <span className="sr-only">{up ? "places up" : "places down"}</span>
    </span>
  );
}

export function WinBar({ rate, night = false }: { rate: number | null; night?: boolean }) {
  return (
    <span aria-hidden="true" className={`relative h-[3px] w-12 overflow-hidden rounded-[2px] ${night ? "bg-on-night/15" : "bg-line"}`}>
      <span className={`absolute inset-y-0 left-0 rounded-[2px] ${night ? "bg-up-night" : "bg-up"}`} style={{ width: `${(rate ?? 0) * 100}%` }} />
    </span>
  );
}

export function RankedTable({
  rows,
  moveLabel,
  footer,
  next,
}: {
  rows: readonly Caller[];
  moveLabel: string;
  footer: string;
  next?: { href: string; label: string } | undefined;
}) {
  return (
    // Grows with the side column (Live feed + Marks) on wide screens, so a short or empty table never leaves a dead gap above the band.
    <section aria-labelledby="ranked-title" className="flex flex-col overflow-hidden rounded-card border border-line bg-card min-[1400px]:flex-1">
      <h2 id="ranked-title" className="sr-only">
        Ranked players
      </h2>
      <div role="table" aria-labelledby="ranked-title" className="flex flex-1 flex-col">
        <div role="row" className={`${ROW_GRID} border-b border-line px-6 py-3.5`}>
          <Head>#</Head>
          <Head className="hidden lg:block">{moveLabel}</Head>
          <Head>Player</Head>
          <Head className="hidden text-right lg:block">Bets</Head>
          <Head className="hidden text-right lg:block">Win rate</Head>
          <Head className="text-right">P&amp;L</Head>
          <Head className="hidden lg:block">Best bet</Head>
        </div>
        {rows.length === 0 ? (
          <div role="row" className="flex flex-1 items-center border-b border-line px-6 py-10">
            <div role="cell" className="flex flex-col items-start gap-3">
              <p className="t-body-sm max-w-[520px] text-ink-2">
                No one past the podium yet. Every player with a settled or cashed-out bet in this window is ranked here by profit.
              </p>
              {/* Something to do for a returning visitor while the board is still empty. */}
              <Link href="/markets" className="flex items-center gap-1.5 font-sans text-[14px] font-medium leading-[17px] text-ink hover:underline">
                Place the first bet <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        ) : (
          rows.map((c, i) => (
            <div key={c.wallet} role="row" className={`${ROW_GRID} min-h-[62px] border-b border-line px-6 py-[15px]`}>
              <span role="cell" className="num text-[14px] leading-[17px] text-ink-3">
                {String(c.rank).padStart(2, "0")}
              </span>
              <span role="cell" className="hidden lg:block">
                <Move move={c.move} />
              </span>
              <span role="cell" className="flex min-w-0 items-center gap-3">
                <GrainAvatar wallet={c.wallet} index={i} label={c.initials} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate font-sans text-[15px] font-medium leading-[18px] text-ink">{c.handle ?? c.wallet}</span>
                  {/* Phones drop the Bets / Win rate / Best bet columns: keep their gist under the name. */}
                  <span className="truncate font-sans text-[12px] leading-[15px] text-ink-3 lg:hidden">
                    {c.bets} bet{c.bets === 1 ? "" : "s"}
                    <Nums>{c.winRate !== null ? ` · ${pct(c.winRate, 0)}` : ""}</Nums>
                  </span>
                </span>
              </span>
              <span role="cell" className="num hidden text-right text-[14px] leading-[17px] text-ink-2 lg:block">
                {c.bets}
              </span>
              <span
                role="cell"
                className="hidden items-center justify-end gap-2.5 lg:flex"
                title={`${c.won} of ${c.won + c.stopped} at a level${c.cashedOut ? ` · ${c.cashedOut} cashed out (not counted)` : ""}`}
              >
                <WinBar rate={c.winRate} />
                <span className="num text-[14px] leading-[17px] text-ink">{c.winRate !== null ? pct(c.winRate, 0) : "—"}</span>
              </span>
              <span role="cell" className={`t-figure text-right ${c.pnl < 0 ? "text-down" : "text-up"}`}>
                {usdSigned(c.pnl)}
              </span>
              <span role="cell" className="hidden min-w-0 items-end gap-2 lg:flex">
                {c.best ? (
                  <>
                    <span className="pb-px font-sans text-[12px] leading-[15px] text-ink-3">{c.best.symbol}</span>
                    <CallQ target={c.best.target} stop={c.best.stop} size={16} className="text-ink" />
                  </>
                ) : (
                  <span className="font-sans text-[12px] text-ink-3">—</span>
                )}
              </span>
            </div>
          ))
        )}
      </div>
      <div className="flex items-center justify-between gap-4 px-6 py-3.5">
        <p className="t-caption text-ink-3">{footer}</p>
        {next ? <NextLink href={next.href}>{next.label}</NextLink> : null}
      </div>
    </section>
  );
}

function Head({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span role="columnheader" className={`t-label ${className}`}>
      {children}
    </span>
  );
}

export function NextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 font-sans text-[13px] leading-4 text-ink-2 hover:text-ink">
      {children} <ArrowRight size={13} />
    </Link>
  );
}
