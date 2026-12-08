"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import type { ShareResponse } from "@/lib/api-types";
import { pagesApi } from "@/lib/api/pages-api";
import { ago, level, pct, pctSigned, price, usd, usdSigned } from "@/lib/format";
import { useGeo } from "@/lib/geo/GeoProvider";
import { useMarkets } from "@/lib/hooks/use-markets";
import { useResource } from "@/lib/hooks/use-resource";
import { sendEvent } from "@/lib/support";
import type { BetStatus } from "@/lib/api/types";
import { TugOfWar } from "../bets/TugOfWar";
import { AssetBadge } from "../ui/AssetBadge";
import { ArrowUpRight, Check } from "../ui/icons";
import { Nums } from "../ui/Nums";
import { Question } from "../ui/Question";
import { StatusPill } from "../ui/StatusPill";
import { WhyChanceTrigger } from "../why/WhyChanceTrigger";

const noop = () => () => undefined;

const ticketHref = (symbol: string, upper: number, lower: number, direction: "up" | "down", stake: number) =>
  `/m/${encodeURIComponent(symbol)}?u=${upper}&l=${lower}&d=${direction}&s=${stake}`;

/** Same shape on another market, snapped to its nice step (PLAN §4.3.1). */
function shapeOn(mark: number, step: number, upPct: number, downPct: number) {
  const snap = (x: number) => Math.round(x / step) * step;
  const upper = Number(snap(mark * (1 + upPct)).toFixed(6));
  const lower = Number(snap(mark * (1 - downPct)).toFixed(6));
  return upper > mark && lower < mark && lower > 0 ? { upper, lower } : null;
}

/**
 * /b/{code} (PLAN §5.2 F10/F11): the shared question, chance at entry vs now, live state, both
 * get-back amounts, and "take this bet" with the same levels (or the same shape from today's price
 * once a level has been touched). Polled every 5 s.
 */
export function ShareScreen({ initial }: { initial: ShareResponse }) {
  const geo = useGeo();
  const res = useResource(`share:${initial.code}`, (signal) => pagesApi.share(initial.code, signal), { refreshMs: 5_000 });
  const s = res.data ?? initial;
  const markets = useMarkets(0);
  const [copied, setCopied] = useState(false);
  const [mountedAt] = useState(() => Date.now());
  const now = Date.parse(s.updatedAt) || mountedAt;
  const status = s.status as BetStatus;
  const t = s.take;

  const others =
    t.upPct !== null && t.downPct !== null
      ? (markets.data?.markets ?? [])
          .filter((m) => m.symbol !== s.symbol && m.status === "active")
          .map((m) => ({ m, lv: shapeOn(m.mark, m.niceStep, t.upPct!, t.downPct!) }))
          .filter((x): x is { m: (typeof x)["m"]; lv: { upper: number; lower: number } } => x.lv !== null)
      : [];

  const shareUrl = useSyncExternalStore(
    noop,
    () => `${window.location.origin}/b/${s.code}`,
    () => `/b/${s.code}`,
  );
  const text = `${s.question} ${s.chanceAtEntry !== null ? `${pct(s.chanceAtEntry)} chance when I bet.` : ""} Every bet is a real Phoenix order on Solana.`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      sendEvent("share_created", { code: s.code, via: "copy" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const take = (via: string) => sendEvent("share_taken", { code: s.code, via });

  return (
    <div className="grid grid-cols-1 gap-12 lg:grid-cols-[1.25fr_1fr] lg:gap-16">
      <section aria-labelledby="share-q" className="flex flex-col gap-6">
        <p className="flex flex-wrap items-center gap-2">
          <AssetBadge symbol={s.symbol} size={18} />
          <span className="t-label">Shared bet · {s.symbol}</span>
          {s.isCanary ? <span className="rounded-full border border-line-2 px-2 py-0.5 font-sans text-[12px] text-ink-3">team test</span> : null}
        </p>
        <h1 id="share-q" className="headline text-[44px] leading-[1.02] sm:text-[64px]">
          <span className="block text-[22px] font-sans tracking-normal text-ink-2 sm:text-[24px]">Will {s.symbol} hit</span>
          <Question upper={s.upper} lower={s.lower} direction={s.direction} tinted />
        </h1>
        <p className="text-[16px] leading-relaxed text-ink-2">
          {s.chanceAtEntry !== null ? (
            <>
              Was <strong className="num font-medium text-ink">{pct(s.chanceAtEntry)}</strong> when {s.wallet} bet
            </>
          ) : (
            <>{s.wallet} bet</>
          )}
          {s.openedAt ? ` ${ago(s.openedAt, now)}` : ""}
          {s.live && s.liveChance !== null ? (
            <>
              ; now <strong className="num font-medium text-ink">{pct(s.liveChance)}</strong>.
            </>
          ) : (
            "."
          )}{" "}
          Chance from price distance.
        </p>
        {s.live && s.liveChance !== null ? (
          <WhyChanceTrigger
            symbol={s.symbol}
            direction={s.direction}
            upper={s.upper}
            lower={s.lower}
            stake={t.stake}
            chance={s.liveChance}
            mark={s.mark ?? undefined}
            tick={s.tick}
            label={`Why ${pct(s.liveChance)} now?`}
            ctaHref={ticketHref(s.symbol, s.upper, s.lower, s.direction, t.stake)}
            ctaLabel={`Take it with $${t.stake}`}
          />
        ) : null}

        <div className="card flex flex-col gap-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatusPill status={status} result={s.result} />
            <span className="font-sans text-[12px] text-ink-3">{s.live ? "live · updates every 5s" : s.settledAt ? `settled ${ago(s.settledAt, now)}` : ""}</span>
          </div>
          {s.live || s.mark !== null ? (
            <TugOfWar upper={s.upper} lower={s.lower} mark={s.live ? s.mark : null} direction={s.direction} entry={s.entryMark} tick={s.tick} />
          ) : null}
          <dl className="grid grid-cols-2 gap-4 border-t border-line pt-5 sm:grid-cols-3">
            <Fact label="Stake" value={usd(s.stake)} note="the most they could lose" />
            <Fact label="If right" value={s.getBackIfTarget !== null ? usd(s.getBackIfTarget) : "—"} note={`back if ${level(s.target)} comes first`} tone="up" />
            <Fact label="If wrong" value={s.getBackIfStop !== null ? usd(s.getBackIfStop) : "—"} note={`back if ${level(s.stop)} comes first`} tone="down" />
          </dl>
          {s.settled && s.returned !== null && s.result !== null ? (
            <p className="text-sm text-ink-2">
              Settled: got back <span className="num">{usd(s.returned)}</span> (<span className="num">{usdSigned(s.result)}</span> on the stake).
            </p>
          ) : null}
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {s.openUrl ? <Ext href={s.openUrl}>Open tx on Solscan</Ext> : null}
            {s.closeUrl ? <Ext href={s.closeUrl}>Close tx on Solscan</Ext> : null}
            <Link href="/proof" className="text-ink-2 hover:text-ink hover:underline">
              Every bet on /proof
            </Link>
          </p>
        </div>
      </section>

      <aside aria-labelledby="take-title" className="flex flex-col gap-6 lg:pt-10">
        <div className="card flex flex-col gap-4 p-5 sm:p-6">
          <h2 id="take-title" className="font-display text-[28px] leading-tight tracking-[-0.01em]">
            {t.mode === "same" ? "Take the same bet" : t.mode === "shape" ? "This one's settled." : "Take a bet like this"}
          </h2>
          {t.mode === "same" && t.upper !== null && t.lower !== null ? (
            <>
              <p className="text-sm leading-relaxed text-ink-2">
                Same prices: <span className="num">{level(t.direction === "up" ? t.upper : t.lower)}</span> before{" "}
                <span className="num">{level(t.direction === "up" ? t.lower : t.upper)}</span>. You&apos;ll see the
                live chance and exactly what you get back either way before you sign.
              </p>
              <Link href={ticketHref(s.symbol, t.upper, t.lower, t.direction, t.stake)} className="btn btn-primary h-12" onClick={() => take("same")}>
                <span>
                  Take it with <span className="num">${t.stake}</span>
                </span>
              </Link>
            </>
          ) : null}
          {t.mode === "shape" && t.upper !== null && t.lower !== null && t.upPct !== null && t.downPct !== null ? (
            <>
              <p className="text-sm leading-relaxed text-ink-2">
                Take the same shape from today&apos;s price: <span className="num">{pctSigned(t.upPct)}</span> /{" "}
                <span className="num">{pctSigned(-t.downPct)}</span>, which is <span className="num">{level(t.direction === "up" ? t.upper : t.lower)}</span>{" "}
                before <span className="num">{level(t.direction === "up" ? t.lower : t.upper)}</span> now.
              </p>
              <Link href={ticketHref(s.symbol, t.upper, t.lower, t.direction, t.stake)} className="btn btn-primary h-12" onClick={() => take("shape")}>
                Price this shape on {s.symbol}
              </Link>
            </>
          ) : null}
          {t.mode === "unavailable" ? (
            <>
              <p className="text-sm leading-relaxed text-ink-2">Live prices are unavailable right now, so we can&apos;t prefill the levels. You can still price any bet.</p>
              <Link href={`/m/${s.symbol}`} className="btn btn-primary h-12">
                Open {s.symbol}
              </Link>
            </>
          ) : null}
          {others.length > 0 ? (
            <p className="text-[13px] text-ink-3">
              Already have a {s.symbol} bet? Same shape on{" "}
              {others.map(({ m, lv }, i) => (
                <span key={m.symbol}>
                  {i > 0 ? " or " : ""}
                  <Link href={ticketHref(m.symbol, lv.upper, lv.lower, t.direction, t.stake)} className="underline underline-offset-4 hover:text-ink" onClick={() => take(`other-${m.symbol}`)}>
                    {m.symbol} (<span className="num">{level(t.direction === "up" ? lv.upper : lv.lower)}</span> before{" "}
                    <span className="num">{level(t.direction === "up" ? lv.lower : lv.upper)}</span>)
                  </Link>
                </span>
              ))}
              .
            </p>
          ) : null}
          {geo.simulation ? (
            <p className="rounded-lg bg-ink-a1 px-3 py-2 text-[12px] text-ink-2">Simulation mode in your region: you can price it with live quotes, but not place a real bet.</p>
          ) : null}
          <p className="text-[12px] leading-relaxed text-ink-3">
            Your stake is the most you can lose. If price gaps past the stop, you get back $0. Fees and network costs are shown before you sign.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <p className="t-label">Share</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary h-10" onClick={() => void copy()} aria-live="polite">
              {copied ? (
                <>
                  <Check size={14} /> Copied
                </>
              ) : (
                "Copy link"
              )}
            </button>
            <a
              className="btn btn-secondary h-10"
              href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => sendEvent("share_created", { code: s.code, via: "x" })}
            >
              Post to X
            </a>
            <a
              className="btn btn-secondary h-10"
              href={`https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => sendEvent("share_created", { code: s.code, via: "telegram" })}
            >
              Telegram
            </a>
          </div>
          {s.mark !== null ? <p className="font-sans text-[12px] text-ink-3">
              {s.symbol} live price <span className="num">{price(s.mark, s.tick)}</span> (Phoenix)
            </p> : null}
        </div>
      </aside>
    </div>
  );
}

function Fact({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "up" | "down" }) {
  return (
    <div>
      <dt className="t-stat-label">{label}</dt>
      <dd className={`t-amount mt-1 ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{value}</dd>
      <dd className="mt-1 font-sans text-[12px] leading-[15px] text-ink-3">
        <Nums>{note}</Nums>
      </dd>
    </div>
  );
}

function Ext({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink-2 hover:text-ink hover:underline">
      {children} <ArrowUpRight size={12} />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
