"use client";

import Link from "next/link";
import type { BetSubmitResponse, MyBetView } from "@/lib/api-types";
import { adaptQuote } from "@/lib/api/adapt";
import type { BuiltBet } from "@/lib/bet-flow/flow";
import { shareText } from "@/lib/bet-flow/copy";
import { level, pct, pctSigned, price, shortAddress, usd, usdShort } from "@/lib/format";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { useResolvedTheme } from "@/lib/hooks/use-theme";
import { isDemoBuilt } from "@/lib/demo/flow";
import { isDemoSignature, liveDemoView } from "@/lib/demo/model";
import { useDemoMarks, useDemoState } from "@/lib/demo/use-demo";
import { chance as chanceOf } from "@/lib/levels";
import { useSession } from "@/lib/session/SessionProvider";
import { useBetAlerts } from "../bets/use-bet-alerts";
import { Art } from "../ui/Art";
import { Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { RangeTrack } from "../ui/BetCard";
import { chanceFormula } from "../market/BetTicket";
import { Bell, Check, Close, Send, Ticket, Twitter } from "../ui/icons";
import { Arrow, CopyIcon, ExternalArrow, LinkIcon, ShareIcon } from "./icons";
import { WhyLink } from "./WhyLink";
import { FastForwardButton, ReplaySimulationButton } from "../bets/FastForward";
import { BlinkPreview, BlinkStrip, Levels2, LinkRow, useShareUrl, telegramShare, useCopy, xIntent } from "./share";

/** What the flow hands over on success. */
export interface PlacedBet {
  readonly built: BuiltBet;
  readonly result: BetSubmitResponse;
  readonly bet: MyBetView | null;
  /** Approve → confirmed, ms (for "confirmed in 1.2s"). */
  readonly confirmedMs: number | null;
  readonly at: number;
}

/** The placed demo bet valued on the mark this screen shows, so "Worth now" follows "close at $<mark> now". */
function useLiveDemoBet(p: PlacedBet, mark: number): MyBetView | null {
  const state = useDemoState();
  const marks = useDemoMarks();
  if (!isDemoBuilt(p.built)) return null;
  return liveDemoView(state, p.built.build.betId, mark, marks);
}

function view(p: PlacedBet, mark: number, liveDemo: MyBetView | null = null) {
  const d = p.built.build.describe;
  const q = adaptQuote(p.built.build.quote);
  const bet = liveDemo ?? p.result.bet ?? p.bet;
  const direction = d.direction === "up_first" ? ("up" as const) : ("down" as const);
  const levels = { upper: Math.max(d.target, d.stop), lower: Math.min(d.target, d.stop) };
  const live = bet?.liveChance ?? chanceOf(mark, levels, direction);
  const sig = p.result.signature ?? bet?.openSig ?? null;
  // Demo bets carry a simulated "demo-…" signature: never a Solscan link (user fix #5).
  const demo = isDemoBuilt(p.built) || isDemoSignature(sig);
  // The bet's own open time (the one My bets, the detail and the receipt show), not when this screen
  // was reached: a demo bet opened at 02:43:59.99 must not read 02:44 here.
  const opened = bet?.openedAt ? Date.parse(bet.openedAt) : Number.NaN;
  return {
    at: Number.isFinite(opened) ? opened : p.at,
    d,
    q,
    bet,
    direction,
    live,
    sig: demo ? null : sig,
    demo,
    solscan: demo ? null : (p.result.solscanUrl ?? bet?.openUrl ?? (sig ? `https://solscan.io/tx/${sig}` : null)),
    entry: bet?.entryPrice ?? q.mark,
    worth: bet?.cashOutValue ?? null,
    code: bet?.code ?? p.built.build.code,
    betId: p.built.build.betId,
  };
}

const utc = (ms: number) =>
  new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }).replace(",", ",") + " UTC";

/** 07 "Bet Placed" (p3r0d6 / f0vHO) and M6 (OoIKe): the bet is live, both exits are attached on Phoenix. */
export function BetPlaced({ placed, mark, tick, onAnother }: { placed: PlacedBet; mark: number; tick: number; onAnother: () => void }) {
  const desktop = useMediaQuery("(min-width: 768px)", true);
  return desktop ? <Desktop placed={placed} mark={mark} tick={tick} onAnother={onAnother} /> : <Phone placed={placed} mark={mark} tick={tick} onAnother={onAnother} />;
}

/** f0vHO "Levels Live Image" (wNHs0): the field shader with the price line drawn up to "now". */
const LEVELS_LIVE_DARK = { u_target: 0.82, u_floor: 0.2, u_now: 0.42, u_start: 0, u_showLine: 1 } as const;
/**
 * The field's price path is a function of time; t = 90.3 s is the frame where it falls from the upper
 * left to the "now" dot about 55 % down, as in f0vHO (the light theme uses the matching still image).
 * Held still so the bet's direction reads the same on every visit.
 */
const LEVELS_LIVE_T = 90.3;

function LevelsLive({ target, stop, getBack, getBackWrong, stake, className = "", small = false }: { target: number; stop: number; getBack: number; getBackWrong: number; stake: number; className?: string; small?: boolean }) {
  const theme = useResolvedTheme();
  return (
    <div className={`relative isolate overflow-hidden rounded-card border border-line ${className}`}>
      {theme === "dark" ? (
        // `layer`: `.grain` is position: relative (unlayered CSS beats Tailwind's `absolute`), so a plain
        // className left the canvas 0 px tall at its 300 × 150 default and the thumbnail empty.
        <Grain layer fill="market.priceChartLevelField" radius={small ? 10 : 14} uniforms={LEVELS_LIVE_DARK} paused stillTime={LEVELS_LIVE_T} />
      ) : (
        <Art name="placed" small className="absolute inset-0 size-full object-cover" />
      )}
      {small ? (
        <>
          <span className="absolute left-2 top-2 text-[12px] font-medium leading-[15px] tracking-[0.12px] text-up-text">
            <span className="num">{level(target)}</span> · Target
          </span>
          <span className="absolute bottom-2 left-2 text-[12px] font-medium leading-[15px] tracking-[0.12px] text-down-text">
            <span className="num">{level(stop)}</span> · Floor
          </span>
        </>
      ) : (
        <>
          <span className="absolute right-[15px] top-11 rounded-full border border-line bg-glass px-2 py-[3px] text-[12px] leading-[15px] text-up-text">
            <span className="num">{level(target)}</span> first <Arrow /> <span className="num">+{usd(Math.max(0, getBack - stake))}</span>
          </span>
          <span className="absolute right-[13px] top-[116px] rounded-full border border-line bg-glass px-2 py-[3px] text-[12px] leading-[15px] text-down-text">
            <span className="num">{level(stop)}</span> first <Arrow /> <span className="num">−{usd(stake - getBackWrong)}</span>
          </span>
        </>
      )}
    </div>
  );
}

function Desktop({ placed, mark, tick, onAnother }: { placed: PlacedBet; mark: number; tick: number; onAnother: () => void }) {
  const v = view(placed, mark, useLiveDemoBet(placed, mark));
  const { d, q, direction } = v;
  const url = useShareUrl(v.code);
  const text = shareText(d);
  const [copied, copy] = useCopy();
  const alerts = useBetAlerts([]);
  const armed = alerts.isArmed(v.betId);
  const floor = Math.min(d.target, d.stop);
  const top = Math.max(d.target, d.stop);
  const profit = d.getBackIfTarget - d.stakeUsd;
  const loss = d.stakeUsd - d.getBackIfStop;
  const side = direction === "up" ? "long" : "short";
  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-14 px-8 py-10 xl:flex-row xl:px-[72px]">
      <div className="flex min-w-0 flex-1 flex-col gap-8">
        {/* Header */}
        <header className="flex flex-wrap items-start gap-9">
          <div className="flex min-w-[320px] flex-1 flex-col gap-4 pt-[3px]">
            <p className="flex items-center gap-2.5 text-[12px] leading-[15px] text-ink-2 tabular-nums">
              <span className="flex size-6 items-center justify-center rounded-full bg-up text-on-ink">
                <Check size={13} />
              </span>
              <span>
                {v.demo ? "Demo bet placed" : "Bet placed"} · {utc(v.at)}
                <Nums>{v.demo ? " · simulated signature" : placed.confirmedMs ? ` · confirmed in ${(placed.confirmedMs / 1000).toFixed(1)}s` : ""}</Nums>
              </span>
            </p>
            <h1 className="font-display text-[64px] leading-none tracking-[-2px] text-ink">You&apos;re in.</h1>
            <p className="max-w-[460px] text-[17px] leading-[1.55] text-ink-2">
              {v.demo ? "Your demo bet" : "Your bet"} settles the moment {d.symbol} touches <span className="num">{level(d.target)}</span> or{" "}
              <span className="num">{level(d.stop)}</span> on the Phoenix mark price. Until then, you can cash out at its live value whenever you like.
              {v.demo ? " Demo money only: nothing was sent on-chain." : ""}
            </p>
          </div>
          <figure className="flex w-[300px] flex-col gap-2.5">
            <LevelsLive target={d.target} stop={d.stop} getBack={d.getBackIfTarget} getBackWrong={d.getBackIfStop} stake={d.stakeUsd} className="h-[178px] rounded-btn" />
            <figcaption className="flex items-center gap-2 text-[12px] leading-[15px] text-ink-2">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-up" />
              Your levels are live · open, not settled
            </figcaption>
          </figure>
        </header>

        {/* Live card */}
        <section aria-label="Your live bet" className="rounded-card border border-line bg-card">
          <div className="flex h-[55px] items-center justify-between border-b border-line px-6">
            <p className="flex items-center gap-[9px]">
              <span aria-hidden="true" className="flex size-[22px] items-center justify-center rounded-full bg-ink font-display text-[12px] text-on-ink">
                {d.symbol.charAt(0)}
              </span>
              <span className="text-[14px] font-semibold text-ink">{d.symbol}</span>
              <span className="num text-[14px] text-ink-2">{price(mark, tick)}</span>
            </p>
            <p className="flex items-center gap-[7px] rounded-full bg-up-soft px-2.5 py-1 text-[12px] font-medium leading-[15px] text-up-text">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-up" /> Live price
            </p>
          </div>
          <div className="flex flex-col gap-6 px-6 pb-[22px] pt-6">
            <h2 className="font-display text-[40px] leading-none tracking-[-1.2px] text-ink">
              Will {d.symbol} hit <Levels2 target={d.target} stop={d.stop} />
            </h2>
            <RangeTrack
              floor={direction === "up" ? floor : top}
              target={direction === "up" ? top : floor}
              now={mark}
              floorLabel={`${level(d.stop)}  ${pctSigned(d.stop / mark - 1)}`}
              nowLabel={`now ${price(mark, tick)}`}
              targetLabel={`${pctSigned(d.target / mark - 1)}  ${level(d.target)}`}
            />
            <dl className="grid grid-cols-2 gap-y-4 border-y border-line py-4 md:grid-cols-4">
              <Big k="If wrong" v={`−${usd(loss)}`} sub={`get back ${usd(Math.max(0, d.getBackIfStop))} at ${level(d.stop)}`} tone="down" />
              <Big
                k="Chance"
                extra={<WhyLink symbol={d.symbol} direction={direction} upper={top} lower={floor} stake={d.stakeUsd} chance={v.live} outcomes={{ getBackIfTarget: d.getBackIfTarget, getBackIfStop: d.getBackIfStop }} ctaLabel="Back to my bet" />}
                v={pct(v.live)}
                sub={chanceFormula(mark, d.target, d.stop, tick)}
                mono
              />
              <Big k="If right" v={`+${usd(profit)}`} sub={`get back ${usd(d.getBackIfTarget)} at ${level(d.target)}`} tone="up" />
              {/* 07 shows how the figure is made under it (mono). The engine's cash-out value is the position closed at the live mark, net of fees — so that is the caption, not a chance × payout product it doesn't compute. */}
              <Big k="Worth now" v={v.worth !== null ? usd(v.worth) : "—"} sub={v.worth !== null ? `close at ${price(mark, tick)} now` : "updating…"} mono />
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {v.demo ? (
                <p className="flex items-center gap-2 text-[13px] leading-4 text-ink-2">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-down" />
                  Demo · simulated signature · not on-chain
                </p>
              ) : (
              <p className="flex items-center gap-2.5 text-[13px] leading-4">
                <span className="text-ink-3">Transaction</span>
                {v.sig ? <span className="font-mono text-[12px] text-ink">{shortAddress(v.sig)}</span> : null}
                {v.solscan ? (
                  <a href={v.solscan} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium text-ink hover:underline">
                    View on Solscan <ExternalArrow size={12} />
                  </a>
                ) : null}
              </p>
              )}
              <p className="text-[12px] leading-[15px] text-ink-3">
                Fees + funding <span className="num">{usd(q.outcomes.cost)}</span> · from your stake
              </p>
              <Link href="/bets" className="text-[13px] leading-4 text-ink-2 hover:text-ink">
                <Nums>{`Cash out${v.worth !== null ? ` ${usd(v.worth)}` : ""}`}</Nums>
              </Link>
            </div>
          </div>
        </section>

        {/* What happens next */}
        <section aria-labelledby="next-title" className="flex flex-col gap-5 border-t border-line pt-6">
          <div className="flex items-end justify-between">
            <h2 id="next-title" className="font-display text-[24px] leading-none tracking-[-0.5px] text-ink">
              What happens next
            </h2>
            <p className="text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-3">No expiry · First touch settles</p>
          </div>
          <ol className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <NextStep state="done" title="Open" tag="Done">
              <Nums>
              {v.demo
                ? `Entered at ${price(v.entry, tick)} · ${utc(v.at).replace(" UTC", "")} UTC. Demo: ${level(d.target)} and ${level(d.stop)} are watched on this device against the live Phoenix price.`
                : `Filled at ${price(v.entry, tick)} · ${utc(v.at).replace(" UTC", "")} UTC. Take-profit ${level(d.target)} and stop-loss ${level(d.stop)} are set on Phoenix.`}
              </Nums>
            </NextStep>
            <NextStep state="now" title="Watching" tag="Now">
              <Nums>
                We follow the Phoenix mark price around the clock. Cash out any time at live value{v.worth !== null ? ` — now ${usd(v.worth)}` : ""}.
              </Nums>
            </NextStep>
            <NextStep state="later" title="Settles on first touch" tag="Later" last>
              <span className="flex flex-col gap-1.5 pb-1.5">
                <span className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-up" />
                  <span className="text-[13px] leading-4 text-ink-2">
                    <span className="num">{level(d.target)}</span> first
                  </span>{" "}
                  <span className="text-[12px] leading-[15px] text-up-text">
                    <Arrow /> <Nums>{`+${usd(profit)} · get back ${usd(d.getBackIfTarget)}`}</Nums>
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-down" />
                  <span className="text-[13px] leading-4 text-ink-2">
                    <span className="num">{level(d.stop)}</span> first
                  </span>{" "}
                  <span className="text-[12px] leading-[15px] text-down-text">
                    <Arrow /> <Nums>{`−${usd(loss)} · get back ${usd(Math.max(0, d.getBackIfStop))}`}</Nums>
                  </span>
                </span>
              </span>
              Closes on its own — nothing to claim.
            </NextStep>
          </ol>
        </section>

        {/* Notify */}
        <div className="flex flex-wrap items-center gap-4 rounded-btn border border-line bg-card px-5 py-4">
          <span className="flex size-9 items-center justify-center rounded-full bg-ink-a1 text-ink">
            <Bell size={16} />
          </span>
          <div className="min-w-[220px] flex-1">
            <p className="text-[14px] font-semibold leading-[17px] text-ink">Tell me when it settles</p>
            <p className="mt-[3px] text-[13px] leading-4 text-ink-3">
              And when {d.symbol} comes within <span className="num">2%</span> of a level. Push alerts come from this browser while Before is open.
            </p>
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label="Where to tell you">
            {/* Push is real (browser notifications) and toggles with the switch; Email and Telegram aren't built yet, so they stay unselected. */}
            <button
              type="button"
              aria-pressed={armed}
              onClick={() => alerts.toggle(v.betId)}
              className={`flex h-[25px] items-center gap-[5px] rounded-full px-2.5 text-[12px] font-medium transition-colors ${armed ? "bg-raised text-ink shadow-[inset_0_0_0_1px_var(--c-ink)]" : "text-ink-2 shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:text-ink"}`}
            >
              {armed ? <Check size={11} /> : null} Push
            </button>
            <span title="Email alerts are coming soon" aria-disabled="true" className="flex h-[25px] items-center gap-1 rounded-full px-2.5 text-[12px] text-ink-3 shadow-[inset_0_0_0_1px_var(--c-line-2)]">
              Email <span className="opacity-80">· soon</span>
            </span>
            <span title="Telegram alerts are coming soon" aria-disabled="true" className="flex h-[25px] items-center gap-1 rounded-full px-2.5 text-[12px] text-ink-3 shadow-[inset_0_0_0_1px_var(--c-line-2)]">
              Telegram <span className="opacity-80">· soon</span>
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={armed}
            aria-label="Browser notifications for this bet"
            onClick={() => alerts.toggle(v.betId)}
            className={`relative h-[22px] w-[38px] rounded-full transition-colors ${armed ? "bg-ink" : "bg-line-2"}`}
          >
            <span className={`absolute top-0.5 size-[18px] rounded-full transition-[left] ${armed ? "left-[18px] bg-on-ink" : "left-0.5 bg-card"}`} />
          </button>
        </div>

        <div className="flex gap-2.5">
          <Link href="/bets" className="btn btn-primary h-[46px] px-6 py-0 text-[15px]">
            View my bets
          </Link>
          <button type="button" onClick={onAnother} className="btn btn-secondary h-[46px] px-6 py-0 text-[15px]">
            Place another
          </button>
        </div>
      </div>

      {/* Side column */}
      <aside className="flex w-full flex-col gap-6 xl:w-[460px] xl:shrink-0">
        {v.demo ? (
          <DemoCard betId={v.betId} />
        ) : (
        <section aria-labelledby="share-title" className="flex flex-col gap-[22px] rounded-float border border-transparent bg-night p-7 dark:border-night-line">
          <div className="flex flex-col gap-2">
            <p className="text-[12px] font-medium leading-[15px] tracking-[0.12px] text-on-night-2">Share your call</p>
            <h2 id="share-title" className="font-display text-[28px] leading-[1.15] tracking-[-0.8px] text-on-night">
              Let friends join from their feed.
            </h2>
          </div>
          <BlinkPreview symbol={d.symbol} mark={price(mark, tick)} target={d.target} stop={d.stop} chance={d.chance} stake={d.stakeUsd} back={d.getBackIfTarget} backWrong={d.getBackIfStop} url={url} />
          <LinkRow url={url} />
          <div className="flex gap-2">
            <a href={xIntent(text, url)} target="_blank" rel="noreferrer" className="btn h-[38px] flex-1 gap-2 bg-on-night px-3 py-0 text-[13px] text-night hover:bg-white">
              <Twitter size={14} /> Share on X
            </a>
            <button type="button" onClick={() => copy(url)} className="flex h-[38px] flex-1 items-center justify-center gap-2 rounded-full border border-night-line text-[13px] text-on-night hover:bg-night-2">
              <CopyIcon size={14} /> {copied ? "Copied" : "Copy link"}
            </button>
            <a href={telegramShare(text, url)} target="_blank" rel="noreferrer" className="flex h-[38px] flex-1 items-center justify-center gap-2 rounded-full border border-night-line text-[13px] text-on-night hover:bg-night-2">
              <Send size={14} /> Telegram
            </a>
          </div>
        </section>
        )}

        <section aria-labelledby="receipt-title" className="flex flex-col gap-5 rounded-float border border-line bg-card px-7 py-6">
          <div className="flex items-center justify-between">
            <h2 id="receipt-title" className="font-display text-[22px] leading-none text-ink">
              Receipt
            </h2>
            {v.demo ? (
              <span className="flex items-center gap-1.5 rounded-full bg-ink-a1 px-2 py-[3px] text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-2">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-down" /> Demo
              </span>
            ) : (
              <span className="flex items-center gap-1 rounded-full bg-up-soft px-2 py-[3px] text-[12px] font-medium leading-[15px] tracking-[0.12px] text-up-text">
                <Check size={11} /> Confirmed
              </span>
            )}
          </div>
          <Group title="Your bet">
            <RRow k="Stake" v={usd(d.stakeUsd)} />
            <RRow k={`If ${d.symbol} hits ${level(d.target)} first`} v={`+${usd(profit)} · get back ${usd(d.getBackIfTarget)}`} tone="up" />
            <RRow k={`If ${d.symbol} hits ${level(d.stop)} first`} v={`−${usd(loss)} · get back ${usd(Math.max(0, d.getBackIfStop))}`} tone="down" />
          </Group>
          <Group title={v.demo ? "Simulated on Phoenix prices" : "On Phoenix"}>
            <RRow k="Position" v={`Isolated ${side} · ${d.symbol}-PERP`} />
            <RRow k="Margin · notional" v={`${usd(d.stakeUsd)} · ${usd(q.outcomes.notional)}  ≈${q.outcomes.leverage.toFixed(1)}×`} />
            <RRow k="Entry · TP · SL" v={`${price(v.entry, tick)} · ${price(d.target, tick)} · ${price(d.stop, tick)}`} />
            <RRow k="Fees + funding, from stake" v={usd(q.outcomes.cost)} />
          </Group>
          <div className="flex items-center justify-between rounded-field bg-ink-a1 px-4 py-3">
            <p className="flex items-center gap-3 font-mono text-[12px]">
              <span className="font-sans text-[12px] font-medium tracking-[0.12px] text-ink-3">Tx</span>
              <span className="text-ink">{v.demo ? "demo · not on-chain" : v.sig ? shortAddress(v.sig) : "pending"}</span>
            </p>
            {v.solscan ? (
              <a href={v.solscan} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[13px] font-medium text-ink hover:underline">
                View on Solscan <ExternalArrow size={12} />
              </a>
            ) : null}
          </div>
        </section>
      </aside>
    </div>
  );
}

function Big({ k, v, sub, tone, mono = false, extra }: { k: string; v: string; sub: string; tone?: "up" | "down"; mono?: boolean; extra?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-[5px]">
      <dt className="flex items-center gap-1.5 text-[12px] leading-[15px] text-ink-3">
        {k}
        {extra}
      </dt>
      <dd className="flex flex-col gap-[5px]">
        <span className={`num text-[24px] font-medium leading-6 tracking-[-0.24px] ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{v}</span>
        <span className={`${mono ? "font-mono" : ""} text-[12px] leading-[15px] ${tone === "up" ? "text-up-text" : "text-ink-3"}`}>{mono ? sub : <Nums>{sub}</Nums>}</span>
      </dd>
    </div>
  );
}

function NextStep({ state, title, tag, last = false, children }: { state: "done" | "now" | "later"; title: string; tag: string; last?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-2.5" aria-current={state === "now" ? "step" : undefined}>
      <div className="flex items-center gap-2">
        {state === "done" ? (
          <span className="flex size-[18px] items-center justify-center rounded-full bg-ink text-on-ink">
            <Check size={10} />
          </span>
        ) : state === "now" ? (
          <span className="flex size-[18px] items-center justify-center rounded-full border border-ink bg-card">
            <span className="size-1.5 rounded-full bg-up" />
          </span>
        ) : (
          <span className="size-[18px] rounded-full border border-line-2 bg-card" />
        )}
        {!last ? <span className={`h-0.5 flex-1 ${state === "done" ? "bg-ink" : "bg-line-2"}`} /> : null}
      </div>
      <p className="flex items-baseline gap-2">
        <span className={`text-[14px] font-semibold leading-[17px] ${state === "later" ? "text-ink-2" : "text-ink"}`}>{title}</span>
        <span className={`text-[12px] font-medium leading-[15px] tracking-[0.12px] ${state === "now" ? "text-up-text" : "text-ink-3"}`}>{tag}</span>
      </p>
      <div className="text-[13px] leading-[1.5] text-ink-3">{children}</div>
    </li>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line pb-4">
      <p className="text-[12px] font-medium leading-[15px] tracking-[0.12px] text-ink-3">{title}</p>
      <dl className="flex flex-col gap-1.5">{children}</dl>
    </div>
  );
}

function RRow({ k, v, tone }: { k: string; v: string; tone?: "up" | "down" }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-[13px] leading-4 text-ink-2">
        <Nums>{k}</Nums>
      </dt>
      <dd className={`whitespace-pre text-[12px] leading-[15px] ${tone === "up" ? "text-up-text" : tone === "down" ? "text-down-text" : "text-ink"}`}>
        <Nums>{v}</Nums>
      </dd>
    </div>
  );
}

// ------------------------------------------------------------------------------- phone (M6)

function Phone({ placed, mark, tick, onAnother }: { placed: PlacedBet; mark: number; tick: number; onAnother: () => void }) {
  const v = view(placed, mark, useLiveDemoBet(placed, mark));
  const { d, direction } = v;
  const url = useShareUrl(v.code);
  const text = shareText(d);
  const [copied, copy] = useCopy();
  const floor = Math.min(d.target, d.stop);
  const top = Math.max(d.target, d.stop);
  const loss = d.stakeUsd - d.getBackIfStop;
  const share = () => {
    if (typeof navigator.share === "function") void navigator.share({ title: d.question, text, url }).catch(() => undefined);
    else copy(url);
  };
  return (
    <div className="flex min-h-[100dvh] flex-col pb-[30px]">
      <div className="flex flex-col gap-[30px] px-5 pt-[max(4px,env(safe-area-inset-top))]">
        <div className="flex h-10 items-center justify-between">
          <p className="text-[12px] leading-[15px] text-ink-3 tabular-nums">
            {v.demo ? "Demo · simulated signature" : placed.confirmedMs ? <Nums>{`Confirmed in ${(placed.confirmedMs / 1000).toFixed(1)}s`}</Nums> : "Confirmed"}
            {v.sig ? ` · ${shortAddress(v.sig)}` : ""}
          </p>
          <button type="button" aria-label="Close" onClick={onAnother} className="flex size-10 items-center justify-center rounded-full border border-line-2 text-ink">
            <Close size={18} />
          </button>
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-1">
            <div className="flex flex-col gap-3">
              <span className="flex size-11 items-center justify-center rounded-full bg-up-soft text-up">
                <Check size={22} />
              </span>
              <h1 className="whitespace-nowrap font-display text-[44px] leading-[1.05] tracking-[-1.4px] text-ink">You&apos;re in.</h1>
            </div>
            <LevelsLive small target={d.target} stop={d.stop} getBack={d.getBackIfTarget} getBackWrong={d.getBackIfStop} stake={d.stakeUsd} className="h-[120px] w-[180px] shrink-0 rounded-btn" />
          </div>
          <p className="text-[15px] leading-[1.55] text-ink-2">
            <Nums>
            If {d.symbol} touches {level(d.target)} first, your {usdShort(d.stakeUsd)} comes back as {usd(d.getBackIfTarget)}. If {level(d.stop)} comes first,{" "}
            {d.getBackIfStop > 0.004 ? `${usd(d.getBackIfStop)} comes back` : `you lose the ${usdShort(d.stakeUsd)}`}. No need to watch the chart.
            </Nums>
          </p>
        </div>
        <section aria-label="Your live bet" className="flex flex-col gap-4 rounded-card border border-line bg-card p-[18px]">
          <div className="flex items-center justify-between gap-2">
            <p className="font-display text-[22px] leading-none tracking-[-0.4px] text-ink">
              {d.symbol} <Levels2 target={d.target} stop={d.stop} q={false} />
            </p>
            <span className="flex h-[25px] items-center gap-1.5 rounded-full bg-up-soft px-2.5 text-[12px] font-medium leading-[15px] text-up-text">
              <span className="size-1.5 rounded-full bg-up" />{" "}
              <span>
                <span className="num">{price(mark, tick)}</span> · live
              </span>
            </span>
          </div>
          <RangeTrack
            floor={direction === "up" ? floor : top}
            target={direction === "up" ? top : floor}
            now={mark}
            floorLabel={level(d.stop)}
            nowLabel={`now ${price(mark, tick)} · ${pct(v.live)}`}
            targetLabel={level(d.target)}
          />
          <dl className="grid grid-cols-3 border-t border-line pt-3.5">
            <PStat k="If wrong" v={`−${usd(loss)}`} sub={`get back ${usd(Math.max(0, d.getBackIfStop))}`} tone="down" />
            <PStat k="Worth now" v={v.worth !== null ? usd(v.worth) : "—"} sub={v.worth !== null ? `at ${price(mark, tick)}` : "updating…"} />
            <PStat k="If right" v={`+${usd(Math.max(0, d.getBackIfTarget - d.stakeUsd))}`} sub={`get back ${usd(d.getBackIfTarget)}`} tone="up" />
          </dl>
        </section>
        {v.demo ? (
          <DemoCard compact betId={v.betId} />
        ) : (
          <BlinkStrip title={<>Will {d.symbol} hit <span className="num">{level(d.target)}</span> <span className="before-word-ui">before</span> <span className="num">{level(d.stop)}</span>?</>} body="Friends take the same bet from the link" url={url} />
        )}
      </div>
      <div className="mt-auto flex flex-col gap-2.5 px-5 pt-3">
        {v.demo ? (
          <>
            <Link href="/bets" className="btn btn-primary btn-xl h-[58px] w-full gap-2.5 py-0 text-[17px]">
              <Ticket size={18} /> View my bets
            </Link>
            <button type="button" onClick={onAnother} className="btn btn-secondary h-[50px] w-full py-0 text-[15px]">
              Place another
            </button>
          </>
        ) : (
          <>
        <button type="button" onClick={share} className="btn btn-primary btn-xl h-[58px] w-full gap-2.5 py-0 text-[17px]">
          <ShareIcon size={18} /> Share link
        </button>
        <div className="flex gap-2.5">
          <button type="button" onClick={() => copy(url)} className="btn btn-secondary h-[50px] flex-1 gap-2 py-0 text-[15px]">
            <LinkIcon size={16} /> {copied ? "Copied" : "Copy link"}
          </button>
          <Link href="/bets" className="btn btn-secondary h-[50px] flex-1 gap-2 py-0 text-[15px]">
            <Ticket size={16} /> View my bets
          </Link>
        </div>
          </>
        )}
      </div>
    </div>
  );
}

function PStat({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[12px] leading-[15px] text-ink-3">{k}</dt>
      <dd className={`num text-[24px] font-medium leading-6 tracking-[-0.24px] ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{v}</dd>
      {sub ? (
        <dd className="text-[12px] leading-[15px] text-ink-3">
          <Nums>{sub}</Nums>
        </dd>
      ) : null}
    </div>
  );
}

/** Demo mode in place of the share card: what this bet is (and isn't), and the way to real bets. */
function DemoCard({ compact = false, betId }: { compact?: boolean; betId: string }) {
  const session = useSession();
  const demoBet = useDemoState()?.bets.find((b) => b.id === betId);
  return (
    <section aria-labelledby="demo-card-title" className={`flex flex-col gap-3 rounded-float border border-line bg-card ${compact ? "p-[18px]" : "p-7"}`}>
      <p className="flex items-center gap-2 t-label">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-down" /> Demo mode
      </p>
      <h2 id="demo-card-title" className={`font-display leading-[1.15] tracking-[-0.6px] text-ink ${compact ? "text-[20px]" : "text-[28px]"}`}>
        Demo money, live prices.
      </h2>
      <p className="text-[14px] leading-[1.5] text-ink-2">
        This bet uses the engine&apos;s real numbers on the live Phoenix price, but nothing was signed or sent on-chain. It never shows on the proof page, and on the leaderboard it sits apart as your unranked demo row.
      </p>
      {/* Demo only: one simulated path to the first touch, settled with the engine's amounts. */}
      {demoBet ? <FastForwardButton bet={demoBet} className={`self-start ${compact ? "h-10 px-4 text-[14px]" : "h-[42px] px-5 text-[14px]"}`} /> : null}
      <ReplaySimulationButton betId={betId} />
      {session.realAvailable ? (
        <button type="button" onClick={() => void session.connectWallet()} className={`btn btn-secondary self-start ${compact ? "h-10 px-4 text-[14px]" : "h-[42px] px-5 text-[14px]"}`}>
          Connect wallet for real bets
        </button>
      ) : null}
    </section>
  );
}
