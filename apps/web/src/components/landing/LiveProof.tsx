"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api/client";
import type { BetStatus, MarketSummary, ProofRow } from "@/lib/api/types";
import { isSettled, solscanTx, STATUS_COPY } from "@/lib/bet-status";
import { ago, level, price, shortAddress, usd, usdSigned } from "@/lib/format";
import { useResource } from "@/lib/hooks/use-resource";
import { Grain } from "../ui/Grain";
import { FeedDot, type Feed } from "./feed";
import { ArrowUpRight, Check, CircleDot, X } from "./icons";
import s from "./landing.module.css";
import { RevealSection, Rv } from "./motion";
import { SectionHeader } from "./SectionHeader";

interface FeedLine {
  readonly key: string;
  /** A small team test bet on mainnet: real, but labelled "canary" (never counted as a user bet). */
  readonly canary: boolean;
  readonly symbol: string;
  readonly first: string;
  readonly second: string;
  readonly meta: string;
  readonly stake: string;
  readonly status: {
    readonly label: string;
    readonly tone: "neutral" | "up" | "down";
    readonly icon: "open" | "check" | "x";
  };
  readonly proof: string | null;
}

function statusOf(status: BetStatus, result: number | null): FeedLine["status"] {
  const copy = STATUS_COPY[status];
  if (!isSettled(status)) return { label: "Opened", tone: "neutral", icon: "open" };
  const r = result !== null ? `  ${usdSigned(result)}` : "";
  if (status === "WON") return { label: `Won${r}`, tone: "up", icon: "check" };
  if (status === "LOST_STOP" || status === "LOST_LIQUIDATED") return { label: `Lost${r}`, tone: "down", icon: "x" };
  if (status === "CASHED_OUT")
    return {
      label: `Cashed out${r}`,
      tone: result !== null && result < 0 ? "down" : "up",
      icon: "check",
    };
  return { label: copy.label, tone: "neutral", icon: "open" };
}

function lineOf(r: ProofRow, now: number): FeedLine {
  const first = r.direction === "up" ? r.upper : r.lower;
  const second = r.direction === "up" ? r.lower : r.upper;
  return {
    key: r.id,
    canary: r.isCanary,
    symbol: r.symbol,
    first: level(first),
    second: level(second),
    meta: `${shortAddress(r.wallet, 3, 4)} · ${ago(r.settledAt ?? r.openedAt, now)}`,
    stake: r.stakeLabel ?? usd(r.stake),
    status: statusOf(r.status, r.result),
    proof: r.closeSig ?? r.openSig,
  };
}

/** Seconds since `iso`, ticking once a second. */
function useSecondsSince(iso: string | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.round((now - t) / 1000));
}

/** Real mainnet rows only: from the live API (never the mock fallback), never a local demo row. */
export function realRows(rows: readonly ProofRow[] | undefined, source: string | undefined): ProofRow[] {
  return source === "api" && rows ? rows.filter((r) => !r.isDemo) : [];
}

/**
 * 01 Home — Live Proof (WDNud / dark z16xD): header with the pulse mark, then the live bets feed
 * (polled every 10 s, real mainnet bets from /api/feed + /api/proof) beside the on-chain totals on
 * night. No example rows, ever: until the first real bet is on chain the whole section stays hidden.
 */
export function LiveProof({ sol, feed: live = "live" }: { sol: MarketSummary | undefined; feed?: Feed }) {
  const feed = useResource("feed", (signal) => api.feed({ signal, mode: "off" }), {
    refreshMs: 10_000,
  });
  const since = useSecondsSince(feed.data?.asOf);
  const [now] = useState(() => Date.now());
  const real = realRows(feed.data?.rows, feed.source).slice(0, 5);
  const counts = feed.data?.counts;
  const mark = sol?.mark;
  if (real.length === 0 || !counts) return null;
  const lines = real.map((r) => lineOf(r, now));
  const userBets = Math.max(0, counts.bets - counts.canary);
  const totals: [string, string][] = [
    ["Bets on mainnet", userBets.toLocaleString("en-US")],
    ["Wallets", counts.wallets.toLocaleString("en-US")],
    ["Settled", counts.settled.toLocaleString("en-US")],
    ...(counts.canary > 0 ? ([["Canary (team tests)", counts.canary.toLocaleString("en-US")]] as [string, string][]) : []),
  ];

  return (
    <RevealSection aria-labelledby="proof-title">
      <div className="page flex flex-col gap-12 py-[72px] md:gap-14 md:py-[128px]">
        <SectionHeader
          id="proof-title"
          eyebrow="Proof, not promises"
          title={
            <>
              Real bets, settling
              <br />
              on mainnet right now.
            </>
          }
          under="Every bet is an on-chain Phoenix position anyone can verify on Solana. Watch them open and settle; each one links to its transactions on the proof page."
          aside={
            <PulseImage>
              <span className="num absolute bottom-4 left-4 inline-flex h-8 items-center gap-2 rounded-[16px] border border-line bg-glass px-3 text-[11px] font-semibold leading-[14px] tracking-[0.08em] text-ink">
                <FeedDot feed={live} className="size-[7px]" />
                {mark ? `${live === "stale" ? "Last" : "Live"} · SOL ${price(mark, sol?.tick)}` : live === "offline" ? "SOL · retrying" : "SOL · connecting"}
              </span>
            </PulseImage>
          }
        />

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
            <Rv i={3} className="min-w-0 flex-1 overflow-hidden rounded-[14px] border border-line bg-card">
              <div className="flex items-center justify-between gap-3 border-b border-line px-6 py-[18px]">
                <span className="flex items-center gap-2.5">
                  <span aria-hidden="true" className={`size-1.5 rounded-full bg-up ${s.breathe}`} />
                  <span className="text-[14px] font-semibold leading-[17px] text-ink">Live bets</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-up-soft px-2.5 py-1 text-[12px] leading-[15px] text-up-text">
                    <span aria-hidden="true" className={`size-1.5 rounded-full bg-up ${s.breathe}`} />
                    {since === null ? "connecting…" : `updated ${since}s ago`}
                  </span>
                </span>
                <Link href="/proof" className="inline-flex items-center gap-1 text-[12px] text-ink-2 hover:text-ink">
                  All bets <ArrowUpRight size={13} />
                </Link>
              </div>
              <ul className="sm:hidden">
                {lines.map((l) => (
                  <li key={l.key} className="flex flex-col gap-2 border-b border-line px-5 py-4 last:border-b-0">
                    <span className="flex items-end gap-[7px]">
                      <span className="text-[14px] font-semibold leading-[17px] text-ink">{l.symbol}</span>
                      <span className="font-serif text-[18px] leading-[18px] text-ink">{l.first}</span>
                      <span className="before-word-ui text-[18px] leading-[18px]">before</span>
                      <span className="font-serif text-[18px] leading-[18px] text-ink">{l.second}</span>
                      {l.canary ? <CanaryTag /> : null}
                    </span>
                    <span className="num text-[12px] leading-[15px] text-ink-3">
                      {l.meta} · {l.stake}
                    </span>
                    <span className="flex items-center justify-between gap-3">
                      <StatusPill status={l.status} />
                      <ProofLink proof={l.proof} />
                    </span>
                  </li>
                ))}
              </ul>
              <div className="overflow-x-auto max-sm:hidden">
                <table className="w-full min-w-[620px] border-collapse text-left">
                  <caption className="sr-only">Latest bets on Solana mainnet</caption>
                  <thead>
                    <tr className="border-b border-line bg-ink-a1 text-[11px] uppercase leading-[14px] tracking-[0.08em] text-ink-3">
                      <th scope="col" className="py-2.5 pl-6 pr-4 font-semibold">
                        BET · WALLET · LAST UPDATE
                      </th>
                      <th scope="col" className="w-[96px] px-0 py-2.5 font-semibold">
                        STAKE
                      </th>
                      <th scope="col" className="w-[186px] px-0 py-2.5 font-semibold">
                        STATUS
                      </th>
                      <th scope="col" className="w-[104px] py-2.5 pr-6 font-semibold">
                        PROOF
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.key} className="border-b border-line last:border-b-0">
                        <td className="py-4 pl-6 pr-4">
                          <span className="flex items-end gap-[7px]">
                            <span className="text-[14px] font-semibold leading-[17px] text-ink">{l.symbol}</span>
                            <span className="font-serif text-[18px] leading-[18px] text-ink">{l.first}</span>
                            <span className="before-word-ui text-[18px] leading-[18px]">before</span>
                            <span className="font-serif text-[18px] leading-[18px] text-ink">{l.second}</span>
                            {l.canary ? <CanaryTag /> : null}
                          </span>
                          <span className="num mt-1 block text-[12px] leading-[15px] text-ink-3">{l.meta}</span>
                        </td>
                        <td className="num py-4 text-[14px] leading-[17px] text-ink">{l.stake}</td>
                        <td className="py-4">
                          <StatusPill status={l.status} />
                        </td>
                        <td className="py-4 pr-6">
                          <ProofLink proof={l.proof} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Rv>

            <Rv i={4} className={`w-full overflow-hidden rounded-[14px] bg-night lg:w-[380px] lg:shrink-0 ${s.darkOutline}`}>
              <div className="flex items-center justify-between border-b border-night-line px-6 py-[18px]">
                <span className="text-[14px] font-semibold leading-[17px] text-on-night">On chain so far</span>
                <span className="text-[12px] leading-[15px] text-on-night-2">Solana mainnet</span>
              </div>
              <dl>
                {totals.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-4 border-b border-night-line px-6 py-[15px]">
                    <dt className="text-[14px] leading-[17px] text-on-night-2">{k}</dt>
                    <dd className="num text-[14px] leading-[17px] text-on-night">{v}</dd>
                  </div>
                ))}
              </dl>
              <Link href="/proof" className="flex items-center justify-between gap-3 px-6 py-[15px] text-[14px] leading-[17px] text-on-night hover:bg-night-line">
                Every bet, with its transactions <ArrowUpRight size={14} />
              </Link>
            </Rv>
          </div>
        </div>
      </div>
    </RevealSection>
  );
}

/**
 * The "Live · SOL" mark image (nBrlV). Its clock holds on the mockup's frame (sage halo rings just
 * fired around the disc) until the image scrolls into view, then the 12 s pulse loop runs from there,
 * so the first look always matches the design instead of a random point of the loop.
 */
function PulseImage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) setSeen(true);
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return (
    <div ref={ref} className="w-full md:w-auto">
      <Grain
        fill="home.pulseImage"
        stillTime={0}
        paused={!seen}
        className="h-[220px] w-full rounded-[16px] outline outline-1 -outline-offset-1 outline-line md:h-[260px] md:w-[440px] lg:w-[560px]"
      >
        {children}
      </Grain>
    </div>
  );
}

function StatusPill({ status }: { status: FeedLine["status"] }) {
  const tone = status.tone === "up" ? "bg-up-soft text-up-text" : status.tone === "down" ? "bg-down-soft text-down-text" : "bg-ink-a1 text-ink-2";
  const icon: ReactNode = status.icon === "check" ? <Check size={12} /> : status.icon === "x" ? <X size={12} /> : <CircleDot size={12} />;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-pre rounded-full px-2.5 py-[5px] text-[12px] leading-[15px] num ${tone}`}>
      {icon}
      {status.label}
    </span>
  );
}

/** Feed rows carry no transaction (privacy delay); the proof page has every Solscan link. */
function ProofLink({ proof }: { proof: string | null }) {
  const cls = "inline-flex items-center gap-1 text-[12px] leading-[15px] text-ink-2 hover:text-ink";
  return proof ? (
    <a href={solscanTx(proof)} target="_blank" rel="noreferrer" className={cls}>
      Solscan <ArrowUpRight size={13} />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : (
    <Link href="/proof" className={cls}>
      Proof <ArrowUpRight size={13} />
    </Link>
  );
}

function CanaryTag() {
  return (
    <span className="mb-px rounded-full border border-dashed border-line-2 px-2 py-0.5 text-[11px] leading-[13px] text-ink-3" title="A small team test bet on mainnet">
      canary
    </span>
  );
}
