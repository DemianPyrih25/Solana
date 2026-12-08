"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { ConnectOrDemo } from "@/components/session/ConnectOrDemo";
import { Shimmer } from "@/components/skeleton/Skeletons";
import { DemoTag } from "@/components/ui/DemoTag";
import { Download, FileText, KeyRound, Plug, ShieldCheck, Smartphone, SunMedium } from "@/components/proof/icons";

import { RealBetsOnly } from "@/components/chrome/RealBetsOnly";
import { LIVE_STATUSES, resultOf, SETTLED_STATUSES, stopOf, targetOf, useMyBets } from "@/components/proof/use-my-bets";
import { Art } from "@/components/ui/Art";
import { Nums } from "@/components/ui/Nums";
import { Grain } from "@/components/ui/Grain";
import { ArrowRight, ArrowUpRight } from "@/components/ui/icons";
import { Copy } from "@/components/wallet/wallet-icons";
import type { BetView } from "@/lib/api/types";
import { level, pct, price, shortAddress, usd, usdSigned } from "@/lib/format";
import { useMarkets } from "@/lib/hooks/use-markets";
import { DEMO_START_BALANCE, type DemoSummary } from "@/lib/demo/model";
import { useDemoBets } from "@/lib/demo/use-demo";
import { useSession } from "@/lib/session/SessionProvider";
import { REAL_BETS } from "@/lib/session/real-bets";
import { useRealBetsExist } from "@/lib/hooks/use-real-bets-exist";
import { useBalance } from "@/lib/wallet/use-balance";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { PnlChart, type PnlPoint } from "./PnlChart";
import { winStats, winStatsLine } from "@/lib/win-rate";
import { sampleBets } from "./sample";

const DAY = 86_400_000;
const noop = () => () => undefined;
const PL_PERIODS = [
  { id: "7d", label: "7d", days: 7, title: "last 7 days" },
  { id: "30d", label: "30d", days: 30, title: "last 30 days" },
  { id: "90d", label: "90d", days: 90, title: "last 90 days" },
  { id: "all", label: "All", days: null, title: "all time" },
] as const;

const fmtDay = (iso: string | number) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  return `${fmtDay(iso)} · ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};
const shortSig = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;
const solscanTx = (s: string) => `https://solscan.io/tx/${encodeURIComponent(s)}`;

/** design.pen 11 Profile & Wallet (vqvKC / dark d7awaA), wired to the wallet's real account and bets. */
export function ProfileScreen({ sample = false }: { sample?: boolean }) {
  const wallet = useWallet();
  const session = useSession();
  const my = useMyBets();
  const demoBets = useDemoBets();
  // Demo mode (user fix #5): the same profile on the device's demo bets and demo balance.
  const demo = !sample && session.kind === "demo";
  const [now] = useState(() => Date.now());
  const address = sample ? "7xKpSampLeWa11etAddre55xxxxxxxxxxxx3fA9" : demo ? null : my.address;
  const balance = useBalance(sample || demo ? null : my.address);
  const bets = useMemo<readonly BetView[]>(() => (sample ? sampleBets(now) : demo ? demoBets.bets : (my.bets ?? [])), [sample, demo, now, my.bets, demoBets.bets]);
  const walletName = sample ? "Solflare" : (wallet.connector?.name ?? "Wallet");
  const mounted = useSyncExternalStore(noop, () => true, () => false);

  if (sample && !mounted) return null;
  if (!sample && !session.ready) return <ProfileSkeleton />;
  if (!address && !demo) {
    return <SignedOut />;
  }

  const open = bets.filter((b) => LIVE_STATUSES.has(b.status));
  const settled = bets.filter((b) => SETTLED_STATUSES.has(b.status));
  const won = settled.filter((b) => b.status === "WON");
  const first = bets.reduce<string | null>((a, b) => (!a || b.openedAt < a ? b.openedAt : a), null);
  const longShot = won.filter((b) => b.chanceAtEntry <= 0.3).sort((a, b) => (a.settledAt ?? "").localeCompare(b.settledAt ?? ""))[0];
  // Steady hand: 55 %+ won over 50 bets settled at a level (cash-outs aren't losses, lib/win-rate).
  const decided = winStats(settled).decided;
  const marks = [longShot, decided >= 50 && won.length / decided >= 0.55, won.length >= 50].filter(Boolean).length;
  const bal = sample ? 248.6 : demo ? demoBets.balance : (balance.data?.balance ?? my.balance ?? null);
  const startedAt = session.demo?.startedAt ?? null;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-6 pb-4 lg:flex-row lg:items-end">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 t-page text-ink">
            Profile {demo ? <DemoTag label="Demo account" /> : null}
          </h1>
          {demo || !address ? (
            <p className="t-body text-ink-2">
              Demo on this device{startedAt ? ` · started ${fmtDay(startedAt)}` : ""} · {bets.length} bet{bets.length === 1 ? "" : "s"}, {open.length} open · demo money on live
              Phoenix prices
            </p>
          ) : (
          <p className="t-body text-ink-2">
            {walletName} · {shortAddress(address)} ·{" "}
            {first ? `member since ${new Date(first).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} · ` : "no bets yet · "}
            {bets.length} bet{bets.length === 1 ? "" : "s"}, {open.length} open · settled in USDC on Solana
          </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-4 self-start rounded-[48px] border border-line bg-card py-2.5 pl-2.5 pr-6 lg:self-auto">
          <span className={`block size-[76px] shrink-0 overflow-hidden rounded-full ${longShot ? "" : "opacity-40"}`}>
            <Art name="badge" small className="size-full" />
          </span>
          <span className="flex flex-col gap-1">
            <span className={`t-label ${longShot ? "text-up-text" : ""}`}>
              Profile mark · {longShot ? "Long shot" : "None yet"}
            </span>
            <span className="font-display text-[20px] leading-[1.2] text-ink">
              <Nums>{longShot ? `Won at ${pct(longShot.chanceAtEntry)} on ${longShot.symbol}` : "Win a bet priced ≤30%"}</Nums>
            </span>
            <span className="font-sans text-[12px] leading-[15px] text-ink-3">
              {marks} of 3 marks earned
            </span>
          </span>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[440px_minmax(0,1fr)]">
        {demo || !address ? (
          <DemoWalletCard balance={bal ?? DEMO_START_BALANCE} summary={demoBets.summary} open={open} />
        ) : (
        <WalletCard
          address={address}
          name={walletName}
          balance={bal}
          withdrawable={sample ? 248.6 : (balance.data?.withdrawable ?? null)}
          idle={sample ? 0 : (balance.data?.idleTotal ?? 0)}
          open={open}
          withdrawFee={balance.data?.withdrawFeeUsd ?? 0.5}
        />
        )}
        <PnlCard bets={settled} now={now} />
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        <WinRateCard settled={settled} />
        <BetsByAssetCard bets={bets} />
        <StyleCard bets={bets} settled={settled} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex min-w-0 flex-col gap-6">
          <ActivityCard bets={bets} walletName={walletName} demo={demo} />
          {demo || !address ? null : <InviteCard address={address} />}
        </div>
        <div className="flex flex-col gap-6">
          <AlertsCard open={open} />
          {demo || !address ? (
            <DemoModeCard />
          ) : (
            <>
              <SecurityCard address={address} name={walletName} icon={sample ? undefined : wallet.connector?.icon} since={first} sample={sample} onDisconnect={() => void wallet.disconnect()} />
              <ExportCard bets={bets} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

/** No wallet and no demo (user fix #4): both ways in, and what this page will show. */
function SignedOut() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5 pb-4">
        <h1 className="t-page text-ink">Profile</h1>
        <p className="t-body text-ink-2">Your balance, bets and P&amp;L live with your wallet, or with the demo on this device.</p>
      </header>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[440px_minmax(0,1fr)]">
        <ConnectOrDemo
          title="Not signed in"
          body="Connect a Solana wallet for real bets (Before never holds your funds), or try the demo with $100 of demo money on live prices."
          className="justify-end lg:min-h-[356px]"
        />
        <section aria-labelledby="preview-title" className="flex flex-col gap-[18px] rounded-card border border-line bg-card px-7 pb-[22px] pt-6">
          <h2 id="preview-title" className="font-display text-[22px] leading-none tracking-[-0.4px] text-ink">
            What you&apos;ll see here
          </h2>
          <ul className="flex flex-col">
            {[
              ["Available to bet", "Your USDC on Phoenix, what's in open bets and what they're worth now."],
              ["P&L", "Realized profit by day, week or all time, with your best bet marked."],
              ["Win rate by asset", "Which markets go your way: bets settled at the target or the floor. Cash-outs are shown apart, never as losses."],
              ["Activity", "Every bet, win and cash-out; real ones linked to their Solana transaction."],
              ["Marks", "Long shot, Steady hand and the weekly podium, tied to your wallet."],
            ].map(([t, d]) => (
              <li key={t} className="flex flex-col gap-[3px] border-t border-line py-3 sm:flex-row sm:items-baseline sm:gap-6">
                <span className="w-44 shrink-0 font-sans text-[14px] font-medium leading-[17px] text-ink">{t}</span>
                <span className="font-sans text-[13px] leading-[1.45] text-ink-2">{d}</span>
              </li>
            ))}
          </ul>
          <div className="mt-auto flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-4">
            <Link href="/markets" className="flex items-center gap-1.5 font-sans text-[14px] font-medium leading-[17px] text-ink hover:underline">
              See today&apos;s markets <ArrowRight size={14} />
            </Link>
            <RealBetsOnly>
              <Link href="/leaderboard" className="flex items-center gap-1.5 font-sans text-[14px] leading-[17px] text-ink-2 hover:text-ink">
                Who&apos;s on top this week <ArrowRight size={14} />
              </Link>
            </RealBetsOnly>
          </div>
        </section>
      </div>
    </div>
  );
}

function CardHead({ title, sub }: { title: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 className="font-display text-[22px] leading-none tracking-[-0.4px] text-ink">{title}</h2>
      {sub ? (
        <span className="t-label">
          <Nums>{sub}</Nums>
        </span>
      ) : null}
    </div>
  );
}

function WalletCard({
  address,
  name,
  balance,
  withdrawable,
  idle,
  open,
  withdrawFee,
}: {
  address: string;
  name: string;
  balance: number | null;
  withdrawable: number | null;
  idle: number;
  open: readonly BetView[];
  withdrawFee: number;
}) {
  const [copied, setCopied] = useState(false);
  const staked = open.reduce((s, b) => s + b.stake, 0);
  const now = open.reduce((s, b) => s + (b.cashOutValue ?? b.stake), 0);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <Grain fill="profile.walletCard" className="flex min-h-[356px] flex-col justify-between gap-3.5 rounded-card border border-line px-7 pb-7 pt-[22px]">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 rounded-full border border-ink-a1 bg-glass py-[5px] pl-2.5 pr-1.5">
          <span className="size-1.5 rounded-full bg-up" aria-hidden="true" />
          <span className="font-sans text-[12px] leading-[15px] text-ink">
            {name} · {shortAddress(address)}
          </span>
          <button
            type="button"
            onClick={() => void copy()}
            className="flex size-6 items-center justify-center rounded-full bg-card text-ink-2 hover:text-ink"
            aria-label={copied ? "Address copied" : "Copy wallet address"}
          >
            <Copy size={12} />
          </button>
        </span>
        <a
          href={`https://solscan.io/account/${encodeURIComponent(address)}`}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-[5px] font-sans text-[12px] leading-[15px] text-ink-2 hover:text-ink"
        >
          Solscan <ArrowUpRight size={12} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-sans text-[13px] leading-4 text-ink-2">Available to bet</span>
          <span className="font-sans text-[12px] leading-[15px] text-ink-2">USDC</span>
        </div>
        <p className="num text-[60px] leading-none tracking-[-2px] text-ink">{balance !== null ? usd(balance) : "—"}</p>
      </div>
      <div className="flex flex-col border-t border-ink-a2">
        <Holding k="USDC" mono sub="available to bet" v={balance !== null ? balance.toFixed(2) : "—"} />
        {withdrawable !== null && balance !== null && Math.abs(withdrawable - balance) >= 0.005 ? (
          <Holding k="Withdraw" sub={`withdrawable now · fee ${usd(withdrawFee)}`} v={withdrawable.toFixed(2)} />
        ) : (
          // All of it is withdrawable: show the fee instead of repeating the balance.
          <Holding k="Fee" sub="per withdrawal" title="Charged by Phoenix per withdrawal; Phoenix may queue large withdrawals." v={usd(withdrawFee)} />
        )}
        {idle > 0 ? (
          <Holding k="Idle" sub="in closed bet accounts" v={idle.toFixed(2)} />
        ) : (
          <Holding
            k="In bets"
            sub={open.length ? `${usdSigned(now - staked)} now` : "no open bets"}
            subTone={now - staked > 0 ? "up" : now - staked < 0 ? "down" : undefined}
            v={open.length ? `${usd(staked)} → ${usd(now)}` : "$0.00"}
          />
        )}
      </div>
      <div className="flex gap-2.5">
        <Link href="/start?step=fund" className="btn btn-primary h-11 flex-1 rounded-full text-[15px] font-medium">
          Deposit
        </Link>
        <a href="https://www.phoenix.trade" target="_blank" rel="noreferrer" className="btn h-11 flex-1 rounded-full border border-line bg-glass-2 text-[15px] font-medium text-ink hover:bg-card">
          Withdraw
          <span className="sr-only">on Phoenix (opens in a new tab)</span>
        </a>
      </div>
    </Grain>
  );
}

function Holding({ k, sub, v, subTone, mono = false, title }: { k: string; sub: string; v: string; subTone?: "up" | "down" | undefined; mono?: boolean; title?: string }) {
  return (
    <div className="flex items-center gap-2.5 border-b border-ink-a1 py-[7px] last:border-b-0" title={title}>
      <span className={`w-16 shrink-0 text-[12px] font-medium leading-4 text-ink ${mono ? "font-mono" : "font-sans"}`}>{k}</span>
      <span className={`min-w-0 flex-1 truncate font-sans text-[12px] leading-[15px] ${subTone === "up" ? "text-up-text" : subTone === "down" ? "text-down-text" : "text-ink-2"}`}>
        <Nums>{sub}</Nums>
      </span>
      <span className="num whitespace-nowrap text-[14px] font-normal leading-[17px] tracking-[-0.04em] text-ink">{v}</span>
    </div>
  );
}

function PnlCard({ bets, now }: { bets: readonly BetView[]; now: number }) {
  const [period, setPeriod] = useState<(typeof PL_PERIODS)[number]["id"]>("30d");
  const p = PL_PERIODS.find((x) => x.id === period)!;
  const sorted = [...bets].filter((b) => b.settledAt).sort((a, b) => a.settledAt!.localeCompare(b.settledAt!));
  const allTime = sorted.reduce((s, b) => s + (resultOf(b) ?? 0), 0);
  const firstT = sorted.length ? Date.parse(sorted[0]!.settledAt!) : now - 30 * DAY;
  const from = p.days === null ? Math.min(firstT - DAY, now - 7 * DAY) : now - p.days * DAY;
  const inWin = sorted.filter((b) => Date.parse(b.settledAt!) > from);
  const points: PnlPoint[] = [];
  for (const b of inWin) points.push({ t: Date.parse(b.settledAt!), v: (points.at(-1)?.v ?? 0) + (resultOf(b) ?? 0) });
  const cum = points.at(-1)?.v ?? 0;
  const bestBet = inWin.reduce<BetView | null>((a, b) => ((resultOf(b) ?? -Infinity) > (a ? (resultOf(a) ?? -Infinity) : 0) ? b : a), null);
  const best = bestBet ? { t: Date.parse(bestBet.settledAt!), label: `Best bet · ${fmtDay(bestBet.settledAt!)} · ${bestBet.symbol} ${usdSigned(resultOf(bestBet) ?? 0)}` } : null;
  return (
    <section aria-labelledby="pnl-title" className="flex min-w-0 flex-col gap-[18px] rounded-card border border-line bg-card px-7 pb-[22px] pt-6">
      <div className="flex flex-wrap justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h2 id="pnl-title" className="font-sans text-[13px] leading-4 text-ink-3">
            P&amp;L · {p.title}
          </h2>
          <p className="flex flex-wrap items-end gap-3">
            <span className={`num text-[40px] leading-none tracking-[-1px] ${cum < 0 ? "text-down" : "text-up"}`}>{usdSigned(cum)}</span>
            <span className="pb-[5px] font-sans text-[13px] leading-4 text-ink-2">
              realized · all-time <span className="num">{usdSigned(allTime)}</span>
            </span>
          </p>
        </div>
        <div role="group" aria-label="P&L period" className="flex h-fit gap-0.5 rounded-full bg-ink-a1 p-[3px]">
          {PL_PERIODS.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={x.id === period}
              onClick={() => setPeriod(x.id)}
              className={`rounded-full border px-3 py-[5px] font-sans text-[12px] leading-[15px] ${x.id === period ? "border-line bg-card font-medium text-ink" : "border-transparent text-ink-3 hover:text-ink"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>
      <PnlChart points={points} from={from} to={now} best={best} />
    </section>
  );
}

function bySymbol(bets: readonly BetView[]) {
  const m = new Map<string, BetView[]>();
  for (const b of bets) m.set(b.symbol, [...(m.get(b.symbol) ?? []), b]);
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="t-body-sm text-ink-3">{children}</p>;
}

function WinRateCard({ settled }: { settled: readonly BetView[] }) {
  const rows = bySymbol(settled).slice(0, 5);
  // Only bets settled at the target or the floor count; cash-outs are listed apart (lib/win-rate).
  const all = winStats(settled);
  return (
    <section className="flex flex-col gap-5 rounded-card border border-line bg-card px-6 pb-6 pt-[22px] md:min-h-[262px]">
      <CardHead title="Win rate by asset" sub={winStatsLine(all)} />
      {rows.length === 0 ? (
        <Empty>Settle a bet to see how each asset goes for you.</Empty>
      ) : (
        <ul className="flex flex-col gap-3.5">
          {rows.map(([sym, list]) => {
            const ws = winStats(list);
            return (
              <li key={sym} className="flex items-center gap-3.5">
                <span className="w-9 shrink-0 font-sans text-[12px] leading-[15px] text-ink-2">{sym}</span>
                <span className="relative h-2 flex-1 overflow-hidden rounded-[4px] bg-line">
                  <span className="absolute inset-y-0 left-0 rounded-[4px] bg-up" style={{ width: `${(ws.rate ?? 0) * 100}%` }} />
                </span>
                <span className="flex w-24 shrink-0 items-end justify-end gap-2">
                  <span className="num text-[12px] leading-[15px] text-ink">{ws.rate !== null ? pct(ws.rate, 0) : "—"}</span>
                  <span className="font-sans text-[12px] leading-[15px] text-ink-3" title={ws.cashedOut ? `${ws.cashedOut} cashed out, not counted` : undefined}>
                    {ws.won} of {ws.decided}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const SWATCH = ["bg-ink", "bg-ink-2", "bg-ink-3", "bg-line-2", "bg-line"];

function BetsByAssetCard({ bets }: { bets: readonly BetView[] }) {
  const rows = bySymbol(bets);
  const top = rows.slice(0, 4);
  const rest = rows.slice(4).flatMap(([, l]) => l);
  const shown: [string, readonly BetView[]][] = rest.length ? [...top, [rows.length === 5 ? rows[4]![0] : "Other", rest]] : top;
  return (
    <section className="flex flex-col gap-5 rounded-card border border-line bg-card px-6 pb-6 pt-[22px] md:min-h-[262px]">
      <CardHead title="Bets by asset" sub={`${bets.length} Total`} />
      {bets.length === 0 ? (
        <Empty>Your first bet shows up here.</Empty>
      ) : (
        <>
          <div className="flex h-2.5 gap-[3px]" aria-hidden="true">
            {shown.map(([sym, list], i) => (
              <span key={sym} className={`rounded-[3px] ${SWATCH[i]}`} style={{ flexGrow: list.length, flexBasis: 0 }} />
            ))}
          </div>
          <ul className="flex flex-col">
            {shown.map(([sym, list], i) => (
              <li key={sym} className="flex items-center gap-2.5 border-b border-line py-[6.5px]">
                <span className={`size-2 shrink-0 rounded-[2px] ${SWATCH[i]}`} />
                <span className="flex-1 font-sans text-[12px] leading-[15px] text-ink-2">{sym}</span>
                <span className="num text-[12px] leading-[15px] text-ink">{list.length}</span>
                <span className="num w-10 text-right text-[12px] leading-[15px] text-ink-3">{pct(list.length / bets.length, 0)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function StyleCard({ bets, settled }: { bets: readonly BetView[]; settled: readonly BetView[] }) {
  const avgStake = bets.length ? bets.reduce((s, b) => s + b.stake, 0) / bets.length : null;
  const holds = settled.filter((b) => b.settledAt).map((b) => Date.parse(b.settledAt!) - Date.parse(b.openedAt));
  const avgHold = holds.length ? holds.reduce((a, b) => a + b, 0) / holds.length : null;
  const hold = avgHold === null ? "—" : avgHold < 3_600_000 ? `${Math.max(1, Math.round(avgHold / 60_000))}m` : avgHold < 2 * DAY ? `${Math.round(avgHold / 3_600_000)}h` : `${Math.round(avgHold / DAY)}d`;
  const best = settled.reduce<BetView | null>((a, b) => ((resultOf(b) ?? -Infinity) > (a ? (resultOf(a) ?? -Infinity) : -Infinity) ? b : a), null);
  // Longest run of wins, in settlement order.
  const chrono = [...settled].filter((b) => b.settledAt).sort((a, b) => a.settledAt!.localeCompare(b.settledAt!));
  let run: BetView[] = [];
  let longest: BetView[] = [];
  for (const b of chrono) {
    run = b.status === "WON" ? [...run, b] : [];
    if (run.length > longest.length) longest = run;
  }
  return (
    <section className="flex flex-col gap-5 rounded-card border border-line bg-card px-6 pb-[3px] pt-[22px] md:col-span-2 md:min-h-[262px] xl:col-span-1">
      <CardHead title="Your stats" sub="All time" />
      <div className="grid grid-cols-2 border-t border-line">
        <Habit label="Avg. stake" value={avgStake !== null ? usd(avgStake) : "—"} sub="per bet" />
        <Habit label="Avg. hold" value={hold} sub="open to close" right />
        <Habit
          label="Best bet"
          value={best ? usdSigned(resultOf(best) ?? 0) : "—"}
          tone={best && (resultOf(best) ?? 0) > 0 ? "up" : undefined}
          sub={
            best ? (
              <>
                {best.symbol} <span className="num">{level(targetOf(best))}</span> <span className="before-word-ui">before</span>{" "}
                <span className="num">{level(stopOf(best))}</span>
              </>
            ) : (
              "no settled bets"
            )
          }
          bottom
        />
        <Habit
          label="Longest streak"
          value={longest.length ? `${longest.length} win${longest.length === 1 ? "" : "s"}` : "—"}
          sub={longest.length ? `${fmtDay(longest[0]!.settledAt!)} – ${fmtDay(longest[longest.length - 1]!.settledAt!)}` : "wins in a row"}
          right
          bottom
        />
      </div>
    </section>
  );
}

function Habit({ label, value, sub, right = false, bottom = false, tone }: { label: string; value: string; sub: ReactNode; right?: boolean; bottom?: boolean; tone?: "up" | undefined }) {
  return (
    <div className={`flex flex-col gap-1.5 py-[15px] ${right ? "border-l border-line pl-[18px]" : ""} ${bottom ? "border-t border-line" : ""}`}>
      <span className="t-stat-label">{label}</span>
      <span className={`text-[24px] font-medium leading-none tracking-[-0.24px] ${/[$%]/.test(value) ? "num" : "font-sans"} ${tone === "up" ? "text-up" : "text-ink"}`}>{value}</span>
      <span className="font-sans text-[12px] leading-[15px] text-ink-3">
        <Nums>{sub}</Nums>
      </span>
    </div>
  );
}

// ------------------------------------------------------------------------------------ Activity

interface Act {
  readonly at: string;
  readonly kind: "open" | "won" | "lost" | "cashed";
  readonly bet: BetView;
  readonly amount: number;
  readonly sig: string | null;
}

function activityOf(bets: readonly BetView[]): Act[] {
  const out: Act[] = [];
  for (const b of bets) {
    out.push({ at: b.openedAt, kind: "open", bet: b, amount: -b.stake, sig: b.openSig });
    if (SETTLED_STATUSES.has(b.status) && b.settledAt) {
      const kind = b.status === "WON" ? "won" : b.status === "CASHED_OUT" ? "cashed" : "lost";
      out.push({ at: b.settledAt, kind, bet: b, amount: b.returned ?? 0, sig: b.closeSig });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

const KIND: Record<Act["kind"], { label: string; tone: string; dot: string }> = {
  open: { label: "Bet opened", tone: "text-ink", dot: "bg-ink-3" },
  won: { label: "Won", tone: "text-up-text", dot: "bg-up" },
  lost: { label: "Stopped", tone: "text-down-text", dot: "bg-down" },
  cashed: { label: "Cashed out", tone: "text-ink", dot: "bg-ink-3" },
};

// Mockup columns (120 · 120 · Detail · 100 · 90) from 1440 px; 1280–1439 windows squeeze the fixed columns
// so "SOL $66 before $57?  $20 at 27.8%" still fits in Detail.
const ACT_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-5 min-[768px]:grid-cols-[120px_120px_minmax(0,1fr)_100px_90px] min-[1280px]:grid-cols-[100px_104px_minmax(0,1fr)_84px_90px] min-[1280px]:gap-x-4 min-[1440px]:grid-cols-[120px_120px_minmax(0,1fr)_100px_90px] min-[1440px]:gap-x-5";

function ActivityCard({ bets, walletName, demo = false }: { bets: readonly BetView[]; walletName: string; demo?: boolean }) {
  const [filter, setFilter] = useState<"all" | "bets" | "transfers">("all");
  const [all, setAll] = useState(false);
  const acts = activityOf(bets);
  const shown = filter === "transfers" ? [] : acts;
  const rows = all ? shown : shown.slice(0, 10);
  return (
    <section aria-labelledby="act-title" className="overflow-hidden rounded-card border border-line bg-card">
      <header className="flex items-center justify-between gap-3 border-b border-line px-6 py-5">
        <h2 id="act-title" className="font-display text-[22px] leading-[22px] tracking-[-0.4px] text-ink">
          Activity
        </h2>
        <div role="group" aria-label="Filter activity" className="flex gap-1.5">
          {(["all", "bets", "transfers"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`rounded-full border px-3 py-[5px] font-sans text-[12px] capitalize leading-[15px] ${filter === f ? "border-ink bg-ink text-on-ink" : "border-line-2 text-ink-2 hover:text-ink"}`}
            >
              {f}
            </button>
          ))}
        </div>
      </header>
      <div className={`${ACT_GRID} hidden border-b border-line px-6 py-3 md:grid`} aria-hidden="true">
        {["Date", "Type", "Detail", "Amount", "Tx"].map((h, i) => (
          <span key={h} className={`t-label ${i >= 3 ? "text-right" : ""}`}>
            {h}
          </span>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="t-body-sm border-b border-line px-6 py-8 text-ink-2">
          {filter === "transfers"
            ? demo
              ? "The demo has no deposits or withdrawals: it starts at $100 of demo money."
              : `Deposits and withdrawals happen in ${walletName} and on Phoenix; they show on Solscan, not here yet.`
            : "No activity yet. Your bets, wins and cash-outs list here with their Solana transactions."}
        </p>
      ) : (
        <ul>
          {rows.map((a, i) => {
            const k = KIND[a.kind];
            const b = a.bet;
            return (
              <li key={`${b.id}-${a.kind}-${i}`} className={`${ACT_GRID} items-center border-b border-line px-6 py-[13px]`}>
                <span className="order-3 font-sans text-[12px] leading-[15px] text-ink-3 md:order-none">{fmtWhen(a.at)}</span>
                <span className={`order-1 flex items-center gap-[7px] font-sans text-[13px] font-medium leading-4 md:order-none ${k.tone}`}>
                  <span className={`size-[5px] shrink-0 rounded-full ${k.dot}`} aria-hidden="true" />
                  {k.label}
                </span>
                <span className="order-4 col-span-2 flex min-w-0 items-center gap-2.5 md:order-none md:col-span-1">
                  <span className="flex items-center gap-1 whitespace-nowrap font-sans text-[13px] leading-4 text-ink-2">
                    <span>
                      {b.symbol} <span className="num">{level(targetOf(b))}</span>
                    </span>{" "}
                    <span className="before-word-ui">before</span>{" "}
                    <span>
                      <span className="num">{level(stopOf(b))}</span>?
                    </span>
                  </span>
                  <span className="truncate font-sans text-[12px] leading-[15px] text-ink-3">
                    <Nums>{a.kind === "cashed" ? `${usd(b.stake).replace(".00", "")} · cashed out` : `${usd(b.stake).replace(".00", "")} at ${pct(b.chanceAtEntry)}`}</Nums>
                  </span>
                </span>
                <span
                  className={`num order-2 text-right text-[14px] leading-4 md:order-none ${
                    a.amount > 0 ? "text-up-text" : "text-ink"
                  }`}
                >
                  {a.amount > 0 ? `+${usd(a.amount)}` : a.amount < 0 ? `−${usd(-a.amount)}` : usd(0)}
                </span>
                <span className="order-3 flex justify-end md:order-none">
                  {a.sig ? (
                    <a href={solscanTx(a.sig)} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-mono text-[12px] leading-4 text-ink-3 hover:text-ink">
                      {shortSig(a.sig)} <ArrowUpRight size={11} />
                      <span className="sr-only">(Solscan, opens in a new tab)</span>
                    </a>
                  ) : (
                    <span className="font-mono text-[11px] text-ink-3">{demo ? "demo" : "—"}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <footer className="flex items-center justify-between gap-3 px-6 py-4">
        <span className="font-sans text-[12px] leading-[15px] text-ink-3">
          Showing {rows.length} of {shown.length}
        </span>
        {shown.length > 10 ? (
          <button type="button" onClick={() => setAll((v) => !v)} className="flex items-center gap-1.5 font-sans text-[13px] leading-4 text-ink-2 hover:text-ink">
            {all ? "Show fewer" : "View all activity"} <ArrowRight size={14} />
          </button>
        ) : (
          <Link href="/bets" className="flex items-center gap-1.5 font-sans text-[13px] leading-4 text-ink-2 hover:text-ink">
            My bets <ArrowRight size={14} />
          </Link>
        )}
      </footer>
    </section>
  );
}

function InviteCard({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const link = `${origin.replace(/^https?:\/\//, "")}/?ref=${address.slice(0, 4).toLowerCase()}`;
  const full = `${origin}/?ref=${address.slice(0, 4).toLowerCase()}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* blocked */
    }
  };
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Before", text: "Which price comes first? Bet on it, on Phoenix.", url: full });
        return;
      } catch {
        /* dismissed */
      }
    }
    await copy();
  };
  return (
    <section aria-labelledby="invite-title" className="flex flex-col overflow-hidden rounded-card border border-line bg-card md:min-h-[330px] md:flex-row">
      <Grain fill="profile.inviteImage" className="h-[200px] w-full shrink-0 md:h-auto min-[768px]:w-[340px] min-[1280px]:w-[260px] min-[1440px]:w-[340px]" />
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-3.5 px-6 py-7 md:px-8">
        <p className="t-label">Invite · Share the link</p>
        <h2 id="invite-title" className="font-display text-[28px] leading-[28px] tracking-[-0.5px] text-ink">
          Bring a friend in <span className="before-word">before</span> the move.
        </h2>
        <p className="max-w-[480px] font-sans text-[14px] leading-[1.5] text-ink-2">
          Send them the question, not a pitch. They see the live chance and both payouts before they sign, same as you.
        </p>
        <div className="flex max-w-[528px] flex-wrap items-center gap-2.5">
          <span className="flex min-w-0 flex-[1_1_100%] items-center gap-2.5 rounded-full border border-line bg-canvas py-1.5 pl-4 pr-1.5 sm:flex-1 sm:max-w-[395px]">
            <span className="min-w-0 flex-1 truncate font-mono text-[13px] leading-[17px] text-ink">{link}</span>
            <button type="button" onClick={() => void copy()} className="flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 font-sans text-[12px] font-medium leading-[15px] text-ink" aria-live="polite">
              <Copy size={12} /> {copied ? "Copied" : "Copy"}
            </button>
          </span>
          <button type="button" onClick={() => void share()} className="btn btn-primary w-full rounded-full sm:w-auto">
            Share invite
          </button>
        </div>
        {/* The mockup's stats row (Invited · Rebates earned · note). Invites aren't tracked yet, so dashes, not zeros. */}
        <p className="flex flex-wrap items-baseline gap-x-6 gap-y-1 font-sans text-[12px] leading-[15px] text-ink-3">
          <span>
            Invited <span className="num ml-1.5 text-ink">—</span>
          </span>
          <span>
            Rebates earned <span className="num ml-1.5 text-ink">—</span>
          </span>
          <span>Invite tracking and fee rebates aren&apos;t live yet.</span>
        </p>
      </div>
    </section>
  );
}

function Toggle({ on, label }: { on: boolean; label: string }) {
  return (
    // Alerts aren't sent yet ("Soon"): the switches show the defaults they'll start with, greyed and inert, never the live green "on".
    <span role="switch" aria-checked={on} aria-disabled="true" aria-label={`${label} (not available yet)`} className={`relative inline-block h-[18px] w-[30px] shrink-0 cursor-not-allowed rounded-[9px] ${on ? "bg-ink-3 opacity-45" : "bg-line-2 opacity-70"}`}>
      <span className="absolute top-0.5 size-3.5 rounded-full bg-card shadow-tab" style={{ left: on ? 14 : 2 }} />
    </span>
  );
}

function AlertsCard({ open }: { open: readonly BetView[] }) {
  const markets = useMarkets();
  const sol = markets.data?.markets.find((m) => m.symbol === "SOL");
  const at = markets.data?.asOf ? new Date(markets.data.asOf) : null;
  const time = at ? `${String(at.getUTCHours()).padStart(2, "0")}:${String(at.getUTCMinutes()).padStart(2, "0")} UTC` : "";
  return (
    <section aria-labelledby="alerts-title" className="overflow-hidden rounded-card border border-line bg-card pb-3.5">
      <Grain fill="profile.horizonBand" className="h-[92px]">
        <p className="t-label absolute left-6 top-4 text-ink-2">
          <Nums>{sol ? `${sol.symbol} ${price(sol.mark, sol.tick)} · live price${time ? ` · ${time}` : ""}` : "Live price"}</Nums>
        </p>
      </Grain>
      <div className="flex flex-col gap-1.5 px-6 pt-[18px]">
        <h2 id="alerts-title" className="flex items-center gap-2 font-display text-[22px] leading-[1.2] tracking-[-0.4px] text-ink">
          Notifications <span className="rounded-xs bg-ink-a1 px-1.5 py-0.5 font-sans text-[12px] font-medium leading-[15px] text-ink-2" title="Alerts aren't sent yet. Until they are, My bets shows every level live.">
            Soon
          </span>
        </h2>
        <div className="flex flex-col gap-2 pb-3 pt-1">
          {/* One line, as in the mockup: the honest "not sent yet" folds into the caption so the card keeps its height. */}
          <p className="font-sans text-[13px] leading-4 text-ink-3">
            {open.length ? `Not sent yet · will follow your ${open.length} open bet${open.length === 1 ? "" : "s"}` : "Not sent yet · My bets shows every level live"}
          </p>
          {open.length ? (
            <div className="flex flex-wrap gap-1.5 sm:grid sm:grid-cols-3">
              {open.slice(0, 3).map((b) => (
                <span key={b.id} className="flex min-w-0 items-center justify-center gap-[3px] whitespace-nowrap rounded-sm border border-line px-1 py-1.5 font-sans text-[12px] leading-[15px] text-ink-3">
                  {b.symbol} <span className="num tracking-[-0.04em] text-up-text">{level(targetOf(b))}</span> <span className="num tracking-[-0.04em] text-down-text">{level(stopOf(b))}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <Setting title="Near a level" desc="Notify me at 2% from a level" on />
        <Setting title="Settlements" desc="When a bet hits its target or floor" on />
        <Setting title="Daily digest" desc="Open bets and cash-out values at 9:00" on={false} />
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="flex-1 whitespace-nowrap font-sans text-[13px] leading-4 text-ink-3">Send to</span>
          <Channel icon={<Smartphone size={12} />} label="Push" on />
        </div>
      </div>
    </section>
  );
}

function Setting({ title, desc, on }: { title: string; desc: string; on: boolean }) {
  return (
    <div className="flex items-center gap-4 border-t border-line py-3">
      <span className="flex flex-1 flex-col gap-[3px]">
        <span className="font-sans text-[14px] font-medium leading-[17px] text-ink">{title}</span>
        <span className="font-sans text-[13px] leading-4 text-ink-3">
          <Nums>{desc}</Nums>
        </span>
      </span>
      <Toggle on={on} label={title} />
    </div>
  );
}

function Channel({ icon, label, on }: { icon: ReactNode; label: string; on: boolean }) {
  return (
    <span aria-disabled="true" className={`flex items-center gap-1.5 rounded-full px-2.5 py-[5px] font-sans text-[12px] leading-[15px] ${on ? "border border-line-2 bg-ink-a1 text-ink-2" : "border border-line-2 text-ink-3"}`}>
      <span className={on ? "" : "text-ink-3"}>{icon}</span>
      {label}
    </span>
  );
}

function SecurityCard({
  address,
  name,
  icon,
  since,
  sample,
  onDisconnect,
}: {
  address: string;
  name: string;
  icon: string | undefined;
  since: string | null;
  sample: boolean;
  onDisconnect: () => void;
}) {
  return (
    <section aria-labelledby="sec-title" className="flex flex-col gap-1.5 rounded-card border border-line bg-card px-6 pb-3.5 pt-5">
      <h2 id="sec-title" className="font-display text-[22px] leading-[1.2] tracking-[-0.4px] text-ink">
        Security
      </h2>
      <SecRow
        badge={
          // eslint-disable-next-line @next/next/no-img-element -- wallet-standard data: URL icon
          icon ? <img src={icon} alt="" width={16} height={16} className="size-4" /> : <SunMedium size={16} />
        }
        night
        title={name}
        sub={`${shortAddress(address)}${since ? ` · since ${fmtDay(since)}` : ""}`}
        action={
          <button type="button" onClick={onDisconnect} disabled={sample} className="rounded-full border border-line-2 px-3 py-1.5 font-sans text-[12px] leading-[15px] text-ink-2 hover:text-ink">
            Disconnect
          </button>
        }
      />
      <SecRow badge={<KeyRound size={16} />} title="Signatures" sub="You sign every bet · no session key" action={<Pill>Per bet</Pill>} />
      <SecRow
        badge={<Plug size={16} />}
        title="Phoenix perps"
        sub="Your account · isolated positions only"
        action={
          <a href="https://www.phoenix.trade" target="_blank" rel="noreferrer" className="rounded-full border border-line-2 px-3 py-1.5 font-sans text-[12px] leading-[15px] text-ink-2 hover:text-ink">
            Open ↗<span className="sr-only"> Phoenix (opens in a new tab)</span>
          </a>
        }
      />
      <p className="flex items-center gap-[7px] border-t border-line pb-0.5 pt-2.5 font-sans text-[12px] leading-[15px] text-ink-3">
        <ShieldCheck size={13} className="shrink-0 text-up" />
        Before never holds your funds or keys.
      </p>
    </section>
  );
}

function Pill({ children }: { children: ReactNode }) {
  return <span className="rounded-full border border-line-2 px-3 py-1.5 font-sans text-[12px] leading-[15px] text-ink-2">{children}</span>;
}

function SecRow({ badge, title, sub, action, night = false }: { badge: ReactNode; title: string; sub: string; action: ReactNode; night?: boolean }) {
  return (
    <div className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-field ${night ? "bg-night text-on-night" : "bg-ink-a1 text-ink"}`}>{badge}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="font-sans text-[14px] font-medium leading-[17px] text-ink">{title}</span>
        <span className="truncate font-sans text-[12px] leading-[15px] text-ink-3">
          <Nums>{sub}</Nums>
        </span>
      </span>
      {action}
    </div>
  );
}

function ExportCard({ bets }: { bets: readonly BetView[] }) {
  const acts = activityOf(bets);
  const year = new Date().getUTCFullYear();
  // Realized results of bets settled this calendar year (UTC), summed per month.
  const yearRows = bets.filter((b) => SETTLED_STATUSES.has(b.status) && b.settledAt && new Date(b.settledAt).getUTCFullYear() === year);
  const download = (name: string, text: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const el = document.createElement("a");
    el.href = url;
    el.download = name;
    el.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const taxes = () => {
    const months = new Map<string, { n: number; staked: number; returned: number }>();
    for (const b of yearRows) {
      const m = b.settledAt!.slice(0, 7);
      const r = months.get(m) ?? { n: 0, staked: 0, returned: 0 };
      months.set(m, { n: r.n + 1, staked: r.staked + b.stake, returned: r.returned + (b.returned ?? 0) });
    }
    const lines = [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([m, r]) => [m, r.n, r.staked.toFixed(2), r.returned.toFixed(2), (r.returned - r.staked).toFixed(2)].join(","));
    download(`before-${year}-by-month.csv`, [["month_utc", "settled_bets", "staked_usd", "returned_usd", "realized_pnl_usd"].join(","), ...lines].join("\n"));
  };
  const csv = () => {
    const head = ["date_utc", "type", "symbol", "target", "stop", "stake_usd", "chance_at_entry", "amount_usd", "tx"];
    const lines = acts.map((a) =>
      [a.at, KIND[a.kind].label, a.bet.symbol, targetOf(a.bet), stopOf(a.bet), a.bet.stake.toFixed(2), a.bet.chanceAtEntry.toFixed(4), a.amount.toFixed(2), a.sig ?? ""].join(","),
    );
    download(`before-activity-${new Date().toISOString().slice(0, 10)}.csv`, [head.join(","), ...lines].join("\n"));
  };
  return (
    <section aria-labelledby="export-title" className="flex flex-col gap-3 rounded-card border border-line bg-card px-6 pb-3.5 pt-5">
      <h2 id="export-title" className="font-display text-[22px] leading-[1.2] tracking-[-0.4px] text-ink">
        Export
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button type="button" onClick={csv} disabled={acts.length === 0} className="flex items-center gap-3 rounded-field border border-line p-3 text-left disabled:opacity-50">
          <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <span className="font-sans text-[14px] font-medium leading-[17px] text-ink">Activity history</span>
            <span className="font-sans text-[12px] leading-[15px] text-ink-3">CSV · {acts.length} rows</span>
          </span>
          <span className="flex size-8 items-center justify-center rounded-full border border-line-2 text-ink">
            <Download size={14} />
          </span>
        </button>
        <button type="button" onClick={taxes} disabled={yearRows.length === 0} className="flex items-center gap-3 rounded-field border border-line p-3 text-left disabled:opacity-50">
          <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <span className="font-sans text-[14px] font-medium leading-[17px] text-ink">{year} taxes</span>
            <span className="font-sans text-[12px] leading-[15px] text-ink-3">CSV · by month</span>
          </span>
          <span className="flex size-8 items-center justify-center rounded-full border border-line-2 text-ink">
            <FileText size={14} />
          </span>
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------- Demo

function ProfileSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading your profile">
      <header className="flex flex-col gap-2.5 pb-4">
        <h1 className="t-page text-ink">Profile</h1>
        <Shimmer className="h-5 w-full max-w-[520px] rounded-[6px]" />
      </header>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[440px_minmax(0,1fr)]">
        <Shimmer className="h-[356px] rounded-card" />
        <Shimmer className="h-[356px] rounded-card" />
      </div>
    </div>
  );
}

/**
 * The wallet card in demo mode (user fix #5): the demo balance ($100 ± results), what is in open
 * bets, the settled result, and the two ways out: real bets (connect) or start over (reset).
 */
function DemoWalletCard({ balance, summary, open }: { balance: number; summary: DemoSummary | null; open: readonly BetView[] }) {
  const session = useSession();
  const [confirmReset, setConfirmReset] = useState(false);
  const staked = open.reduce((s, b) => s + b.stake, 0);
  const worth = open.reduce((s, b) => s + (b.cashOutValue ?? b.stake), 0);
  const pnl = summary?.pnl ?? 0;
  const start = summary?.startBalance ?? DEMO_START_BALANCE;
  return (
    <Grain fill="profile.walletCard" className="flex min-h-[356px] flex-col justify-between gap-3.5 rounded-card border border-line px-7 pb-7 pt-[22px]">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 rounded-full border border-ink-a1 bg-glass py-[5px] pl-2.5 pr-3">
          <span className="size-1.5 rounded-full bg-down" aria-hidden="true" />
          <span className="font-sans text-[12px] leading-[15px] text-ink">Demo · this device</span>
        </span>
        <button type="button" onClick={() => session.endDemo()} className="font-sans text-[12px] leading-[15px] text-ink-2 hover:text-ink">
          Exit demo
        </button>
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-sans text-[13px] leading-4 text-ink-2">Demo balance</span>
          <span className="font-sans text-[12px] leading-[15px] text-ink-2">demo USD · not real</span>
        </div>
        <p className="num text-[60px] leading-none tracking-[-2px] text-ink">{usd(balance)}</p>
      </div>
      <div className="flex flex-col border-t border-ink-a2">
        <Holding k="Start" sub="demo money to begin with" v={usd(start)} />
        <Holding
          k="Result"
          sub={summary && summary.settled ? winStatsLine({ won: summary.won, stopped: summary.lost, cashedOut: summary.cashedOut }) : "nothing settled yet"}
          subTone={pnl > 0 ? "up" : pnl < 0 ? "down" : undefined}
          v={usdSigned(pnl)}
        />
        <Holding
          k="In bets"
          sub={open.length ? `${usdSigned(worth - staked)} now` : "no open bets"}
          subTone={worth - staked > 0 ? "up" : worth - staked < 0 ? "down" : undefined}
          v={open.length ? `${usd(staked)} → ${usd(worth)}` : "$0.00"}
        />
      </div>
      <div className="flex gap-2.5">
        {session.realAvailable ? (
          <button type="button" onClick={() => void session.connectWallet()} className="btn btn-primary h-11 flex-1 rounded-full text-[15px] font-medium">
            {REAL_BETS ? "Connect wallet" : "Real bets coming soon"}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            if (!confirmReset) {
              setConfirmReset(true);
              window.setTimeout(() => setConfirmReset(false), 4000);
              return;
            }
            setConfirmReset(false);
            session.resetDemo();
          }}
          aria-live="polite"
          className="btn h-11 flex-1 rounded-full border border-line bg-glass-2 text-[15px] font-medium text-ink hover:bg-card"
        >
          <span>
            <Nums>{confirmReset ? "Tap again to reset" : `Reset to ${usd(DEMO_START_BALANCE).replace(/\.00$/, "")}`}</Nums>
          </span>
        </button>
      </div>
    </Grain>
  );
}

/** In place of Security / Export in demo mode: what the demo is, plainly, and how to leave it. */
function DemoModeCard() {
  const session = useSession();
  const realBets = useRealBetsExist();
  return (
    <section aria-labelledby="demo-mode-title" className="flex flex-col gap-1.5 rounded-card border border-line bg-card px-6 pb-3.5 pt-5">
      <h2 id="demo-mode-title" className="flex items-center gap-2.5 font-display text-[22px] leading-[1.2] tracking-[-0.4px] text-ink">
        Demo mode <DemoTag label="No real money" />
      </h2>
      <SecRow badge={<SunMedium size={16} />} night title="Live prices" sub="Phoenix mark price · the same engine as real bets" action={<Pill>Live</Pill>} />
      <SecRow badge={<KeyRound size={16} />} title="Simulated signatures" sub="No wallet · nothing is signed or sent on-chain" action={<Pill>Demo</Pill>} />
      <SecRow badge={<ShieldCheck size={16} />} title="Stored on this device" sub={realBets ? "Never on the proof page; not ranked on the leaderboard" : "Never sent to a server or on-chain"} action={<Pill>Local</Pill>} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pb-0.5 pt-3">
        <p className="font-sans text-[12px] leading-[15px] text-ink-3">Exit keeps your demo bets for next time.</p>
        <button type="button" onClick={() => session.endDemo()} className="rounded-full border border-line-2 px-3 py-1.5 font-sans text-[12px] leading-[15px] text-ink-2 hover:text-ink">
          Exit demo
        </button>
      </div>
    </section>
  );
}
