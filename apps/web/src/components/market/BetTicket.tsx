"use client";

import { useId, useState, type CSSProperties, type ReactNode } from "react";
import type { Source } from "@/lib/api/client";
import type { Quote } from "@/lib/api/types";
import { displayDecimals, level, pct, pctSigned, price, usd, usdShort } from "@/lib/format";
import { presetLevels, type Direction, type Levels, type Preset } from "@/lib/levels";
import { useTweenedNumber } from "../charts/use-tween";
import { networkFeeText, TYPICAL_TX_FEE_SOL } from "../bet/network-fee";
import { setupLine, type SetupState } from "@/lib/setup-cost";
import { outcomeCopy } from "@/lib/outcomes";
import { worstCaseLine } from "./ticket-lines";
import { MockBadge } from "../ui/Badges";
import { Grain } from "../ui/Grain";
import { Nums } from "../ui/Nums";
import { ArrowDownRight, ArrowUpRight, Check, Layers } from "../ui/icons";
import { Arrow, ChevronUp } from "../bet/icons";
import { Skel } from "../skeleton/Skeletons";

/**
 * Still of the depth strip (t = 6 s, rendered at 2× from the same shader + uniforms), painted under
 * the canvas until the shader's first frame so "Under the hood" is never an empty box. The fill is
 * below the generated-poster size threshold, so it is wired here rather than in lib/grain-posters.
 */
const DEPTH_POSTER = {
  "--grain-pl": 'url("/art/posters/market.phoenixDepth-light.webp")',
  "--grain-pd": 'url("/art/posters/market.phoenixDepth-dark.webp")',
} as CSSProperties;

export const STAKE_CHIPS = [10, 25, 50, 100] as const;
export const STAKE_MIN = 5;
export const STAKE_MAX = 100;

/** The ticket's quick shapes (05 "Presets"): distance to the target and to the other price. */
export const TICKET_PRESETS: readonly Preset[] = [
  // ±5 % either side (user fix #12): the same width as the "closest to a coin flip" suggestions (market-utils).
  { id: "coin-flip", label: "Coin flip ±5%", toTarget: 0.05, toStop: 0.05 },
  { id: "tight", label: "Tight", toTarget: 0.06, toStop: 0.03 },
  { id: "wide", label: "Wide", toTarget: 0.13, toStop: 0.06 },
];

export function matchTicketPreset(mark: number, levels: Levels, direction: Direction, step: number): Preset | undefined {
  return TICKET_PRESETS.find((p) => {
    const l = presetLevels(mark, p, direction, step);
    return Math.abs(l.upper - levels.upper) <= step / 2 && Math.abs(l.lower - levels.lower) <= step / 2;
  });
}

/** Name of the non-winning price: below for "up first", above for "down first". */
export function stopName(direction: Direction): "Floor" | "Ceiling" {
  return direction === "up" ? "Floor" : "Ceiling";
}

/** The quote only describes the levels it was asked for; trust it while they still match. */
export function freshQuote(quote: Quote | undefined, symbol: string, direction: Direction, levels: Levels, stake: number): Quote | undefined {
  return quote && quote.symbol === symbol && quote.direction === direction && quote.upper === levels.upper && quote.lower === levels.lower && quote.stake === stake ? quote : undefined;
}

/** "3.83 ÷ (8.17 + 3.83)": the chance as the gap to the other price over the whole range. */
export function chanceFormula(mark: number, target: number, stop: number, tick: number): string {
  const d = Math.min(displayDecimals(tick), 2);
  const f = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return `${f(Math.abs(mark - stop))} ÷ (${f(Math.abs(target - mark))} + ${f(Math.abs(mark - stop))})`;
}

export interface BetTicketProps {
  readonly symbol: string;
  readonly mark: number;
  readonly tick: number;
  readonly step: number;
  readonly levels: Levels;
  readonly direction: Direction;
  readonly stake: number;
  /** The chance shown: the engine's while its quote matches the ticket, else the instant one from the live mark. */
  readonly liveChance: number;
  /** The price that chance was computed at (the quote's mark), so "3.83 ÷ (8.17 + 3.83)" equals the figure above it. */
  readonly chanceMark?: number;
  readonly quote: Quote | undefined;
  /** A quote for the same prices with the direction flipped (the helper's "$10 → $14.69 back"). */
  readonly flipQuote?: Quote | undefined;
  readonly quoteSource: Source | undefined;
  readonly quoteError: Error | undefined;
  readonly quoteLoading: boolean;
  /** Before balance (USD) of the connected wallet, when known. */
  readonly balance: number | null;
  /** Inline level hints (§4.3) shown before a quote comes back. */
  readonly levelHint?: string | undefined;
  readonly onLevels: (l: Levels) => void;
  readonly onDirection: (d: Direction) => void;
  readonly onStake: (s: number) => void;
  /** The bet button (and anything the flow shows under it). */
  readonly action: ReactNode;
  /** Opens the "Why X%?" explainer. */
  readonly onWhy?: () => void;
  /** SOL in USD, for the network fee in dollars ("≈ $0.001"). */
  readonly solUsd?: number | undefined;
  /** One-time Phoenix setup line (lib/setup-cost): "needed" for a wallet with no Phoenix account, "maybe" before a real wallet is known. */
  readonly setup?: SetupState;
  /** Demo mode: no network fee, no setup cost, nothing signed. */
  readonly demo?: boolean;
  readonly stakeInputId?: string;
  readonly className?: string;
}

/** Labels of the two direction buttons: the upper line and the lower line, named by their role. */
export function directionLabels(direction: Direction): { up: string; down: string } {
  return direction === "up" ? { up: "Target first", down: "Floor first" } : { up: "Ceiling first", down: "Target first" };
}

/**
 * The bet ticket, exactly as design.pen 05 "Bet Ticket" (QMpn0): question → direction switch →
 * your prices (presets + two fields) → chance (+ the "Why X%?" button) → stake → what you get
 * (both outcomes, fees and network on their own lines) → under the hood → Bet. Every amount comes
 * from /api/quote; the get-back amounts are net of fees and expected funding (PLAN §4.5).
 */
export function BetTicket(props: BetTicketProps) {
  const { symbol, mark, tick, step, levels, direction, stake, liveChance, quote, quoteSource, quoteError, levelHint } = props;
  const baseId = useId();
  const ids = { stake: props.stakeInputId ?? `${baseId}-stake`, upper: `${baseId}-upper`, lower: `${baseId}-lower`, dir: `${baseId}-dir`, prices: `${baseId}-prices` };
  const shownChance = useTweenedNumber(liveChance, 380);
  const [hoodOpen, setHoodOpen] = useState(true);

  const fresh = freshQuote(quote, symbol, direction, levels, stake);
  const shown = fresh ?? quote;
  const stale = !fresh;
  const { target, stop } = direction === "up" ? { target: levels.upper, stop: levels.lower } : { target: levels.lower, stop: levels.upper };
  const preset = matchTicketPreset(mark, levels, direction, step);
  const chanceText = Number.isFinite(shownChance) ? pct(shownChance) : "—";
  const other = stopName(direction);
  const labels = directionLabels(direction);
  const flipped = 1 - liveChance;
  const flipQ = props.flipQuote && props.flipQuote.symbol === symbol && props.flipQuote.direction !== direction && props.flipQuote.upper === levels.upper && props.flipQuote.lower === levels.lower && props.flipQuote.stake === stake ? props.flipQuote : undefined;
  const o = shown?.outcomes;
  const oc = o ? outcomeCopy(stake, o) : null;
  const maxStake = props.balance !== null ? Math.max(STAKE_MIN, Math.min(STAKE_MAX, Math.floor(props.balance * 100) / 100)) : STAKE_MAX;
  const selectedLabel = direction === "up" ? labels.up : labels.down;
  const otherLabel = direction === "up" ? labels.down : labels.up;
  const worst = worstCaseLine(direction, stake);
  const solUsd = props.solUsd ?? (symbol === "SOL" ? mark : undefined);
  const setup = setupLine(props.setup ?? "none", solUsd, shown?.network.txFeeSol ?? TYPICAL_TX_FEE_SOL);

  return (
    <section aria-labelledby="ticket-title" className={`flex flex-col gap-3 rounded-card border border-line bg-card p-6 ${props.className ?? ""}`}>
      {/* Question (display 32 / 1.12, −1 px: Inter in the app, prices mono) */}
      <header className="flex items-start justify-between gap-3">
        <h2 id="ticket-title" className="font-display text-[32px] leading-[1.12] tracking-[-1px] text-ink">
          Will {symbol} hit <span className="num text-up">{level(target)}</span>
          <br />
          <span className="before-word">before</span>{" "}
          <span className="text-down">
            <span className="num">{level(stop)}</span>?
          </span>
        </h2>
        <MockBadge source={quoteSource} className="mt-1 shrink-0" />
      </header>

      {/* Direction switch (38 px, canvas track, raised selected tile) */}
      <div role="radiogroup" aria-labelledby={ids.dir} className="flex h-[38px] gap-[3px] rounded-field bg-canvas p-[3px]">
        <span id={ids.dir} className="sr-only">
          Which price must come first
        </span>
        {(["up", "down"] as const).map((d) => {
          const on = direction === d;
          return (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => props.onDirection(d)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md text-[13px] leading-4 transition-[background-color,color,box-shadow] duration-150 ${
                on ? "bg-raised font-medium text-ink shadow-[inset_0_0_0_1px_var(--c-line)]" : "text-ink-2 hover:text-ink"
              }`}
            >
              {d === "up" ? <ArrowUpRight size={14} className={on ? "text-up" : "text-ink-3"} /> : <ArrowDownRight size={14} className={on ? (direction === "down" ? "text-up" : "text-down") : "text-ink-3"} />}
              {d === "up" ? labels.up : labels.down}
            </button>
          );
        })}
      </div>
      <p className="text-[12px] leading-[1.45] text-ink-3">
        <Nums>
        {selectedLabel} wins if {symbol} trades {level(target)} before {level(stop)}. {otherLabel} flips the bet: {Number.isFinite(flipped) ? pct(flipped) : "—"} chance
        {flipQ ? (
          <Nums>
            , if right {outcomeCopy(stake, flipQ.outcomes).right} (get back {usd(flipQ.outcomes.getBackIfTarget)}).
          </Nums>
        ) : (
          "."
        )}
        </Nums>
      </p>

      {/* Your prices */}
      <div className="flex flex-col gap-2.5" role="group" aria-labelledby={ids.prices}>
        <div className="flex items-center justify-between">
          <h3 id={ids.prices} className="text-[13px] leading-4 text-ink-2">
            Your prices
          </h3>
          <span className="text-[12px] leading-[15px] text-ink-3">chance moves as you drag</span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick picks">
          {TICKET_PRESETS.map((p) => (
            <PresetChip key={p.id} on={preset?.id === p.id} onClick={() => props.onLevels(presetLevels(mark, p, direction, step))} title={`Target ${Math.round(p.toTarget * 100)}% away, ${other.toLowerCase()} ${Math.round(p.toStop * 100)}% away`}>
              <span>
                <Nums>{p.label}</Nums>
              </span>
            </PresetChip>
          ))}
          <PresetChip on={!preset} onClick={() => document.getElementById(direction === "up" ? ids.upper : ids.lower)?.focus()}>
            Custom
          </PresetChip>
        </div>
        <div className="flex gap-2">
          <LevelField id={ids.upper} label={direction === "up" ? "Target" : "Ceiling"} tone={direction === "up" ? "up" : "down"} value={levels.upper} mark={mark} tick={tick} onCommit={(v) => props.onLevels({ ...levels, upper: v })} />
          <LevelField id={ids.lower} label={direction === "up" ? "Floor" : "Target"} tone={direction === "up" ? "down" : "up"} value={levels.lower} mark={mark} tick={tick} onCommit={(v) => props.onLevels({ ...levels, lower: v })} />
        </div>
        {levelHint ? (
          <p role="alert" className="text-[12px] leading-4 text-down-text">
            {levelHint}
          </p>
        ) : null}
      </div>

      {/* Chance (05 "Chance Block": figure left, the Why button right) */}
      <div className="flex items-end justify-between gap-3 border-t border-line pt-4">
        <div className="flex min-w-0 shrink-0 flex-col gap-0.5">
          <p className="text-[12px] leading-[15px] text-ink-3">Chance</p>
          {/* Mono is wider than the old serif: tracked in so the figure + the 196 px Why button still share the row. */}
          <p className="num text-[56px] leading-none tracking-[-0.09em] text-ink" aria-live="polite" aria-atomic="true">
            {chanceText}
          </p>
          <ChanceFormula text={chanceFormula(props.chanceMark ?? mark, target, stop, tick)} />
        </div>
        <WhyTicketButton chance={liveChance} label={`Why ${chanceText}?`} onClick={props.onWhy} />
      </div>

      {/* Stake */}
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <label htmlFor={ids.stake} className="text-[13px] leading-4 text-ink-2">
            Stake
          </label>
          <span className="text-[12px] leading-[15px] text-ink-3">
            <Nums>{props.balance !== null ? `Balance ${usd(props.balance)}` : `${usdShort(STAKE_MIN)} to ${usdShort(STAKE_MAX)}`}</Nums>
          </span>
        </div>
        <StakeInput id={ids.stake} value={stake} onCommit={props.onStake} onMax={() => props.onStake(maxStake)} />
        <div className="flex gap-1.5" role="group" aria-label="Stake presets">
          {STAKE_CHIPS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={stake === c}
              onClick={() => props.onStake(c)}
              className={`num h-[27px] flex-1 rounded-full text-[12px] leading-[15px] transition-colors ${stake === c ? "bg-ink text-on-ink" : "text-ink-2 shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1 hover:text-ink"}`}
            >
              ${c}
            </button>
          ))}
        </div>
      </div>

      {/* What you get */}
      <div aria-busy={props.quoteLoading || stale} aria-live="polite" className="flex flex-col">
        <div className="flex items-center justify-between pb-1.5">
          <h3 className="text-[13px] font-medium leading-4 text-ink">What you get</h3>
          <span className="text-[12px] leading-[15px] text-ink-3">
            <Nums>{stale && !quoteError ? "updating…" : `on a ${usdShort(stake)} stake`}</Nums>
          </span>
        </div>
        {quoteError && !shown ? (
          <p role="alert" className="rounded-md bg-down-soft px-3 py-2.5 text-[12px] leading-4 text-ink">
            {quoteError.message}
          </p>
        ) : (
          <dl className={`flex flex-col transition-opacity duration-200 ${stale ? "opacity-60" : ""}`}>
            {/* One outcome format site-wide (user fix #11): profit / loss big, "get back $X" under it. */}
            <WygRow strong label="If right" sub={`${symbol} touches ${level(target)} first`} value={oc ? oc.right : null} valueSub={oc ? `get back ${oc.backRight}` : null} tone="up" />
            <WygRow strong label="If wrong" sub={`${symbol} touches ${level(stop)} first`} value={oc ? oc.wrong : null} valueSub={oc ? `get back ${oc.backWrong}` : null} tone="down" />
            <WygRow label={worst.label} sub={worst.sub} value={worst.value} valueSub="your whole stake, never more" tone="down" />
            <WygRow label="Fees + funding" sub="Phoenix taker + builder, open to close" value={o ? usd(o.cost) : null} valueSub="from your stake" first />
            {/* Demo: nothing is signed or paid in SOL, so no network / setup lines (user fix #5). */}
            {/* A wallet new to Phoenix sees one setup line in place of "Network" (its fee folded in, item 14). */}
            {props.demo || setup?.replacesNetwork ? null : <WygRow label="Network" sub="Solana transaction" value={networkValue(shown, solUsd)} valueSub="paid in SOL" />}
            {setup && !props.demo ? <WygRow label={setup.label} sub={setup.sub} value={setup.value} valueSub={setup.valueSub} /> : null}
            <div className="flex items-center justify-between border-t border-ink pt-[9px]">
              <dt className="text-[13px] font-medium leading-4 text-ink">
                {props.demo ? "Demo stake" : "You sign for"} <span className="font-normal text-ink-3">· {props.demo ? "from your demo balance" : "fees included"}</span>
              </dt>
              <dd className="num text-[14px] leading-[17px] text-ink">{usd(stake)}</dd>
            </div>
          </dl>
        )}
        {shown?.guard.message ? (
          <p role="status" className={`mt-3 rounded-md px-3 py-2 text-[12px] leading-4 ${shown.guard.level === "block" ? "bg-down-soft text-ink" : "bg-ink-a1 text-ink-2"}`}>
            <Nums>{shown.guard.message}</Nums>
          </p>
        ) : null}
      </div>

      {/* Under the hood */}
      <div className="flex flex-col gap-2 rounded-field bg-canvas px-3.5 py-[11px]">
        <button type="button" aria-expanded={hoodOpen} onClick={() => setHoodOpen((v) => !v)} className="flex items-center gap-2 text-left">
          <span className="flex flex-1 items-center gap-[7px]">
            <Layers size={13} className="text-ink-2" />
            <span className="text-[13px] font-medium leading-4 text-ink">Under the hood</span>
          </span>
          <span className="text-[12px] leading-[15px] text-ink-3">Phoenix {symbol} liquidity</span>
          <ChevronUp size={14} className={`text-ink-3 transition-transform duration-200 ${hoodOpen ? "" : "rotate-180"}`} />
        </button>
        {hoodOpen ? (
          <>
            <Grain fill="market.phoenixDepth" className="h-14 w-full" radius={6} style={DEPTH_POSTER}>
              <span className="absolute left-[5px] top-[5px] rounded-[3px] bg-glass px-[5px] py-0.5 font-mono text-[11px] leading-[14px] text-up-text">bids</span>
              <span className="absolute left-1/2 top-[5px] ml-[2px] rounded-[3px] bg-glass px-[5px] py-0.5 font-mono text-[11px] leading-[14px] text-ink">mid {price(mark, tick)}</span>
              <span className="absolute left-1/2 top-0 h-full w-px bg-ink" aria-hidden="true" />
              <span className="absolute left-1/2 top-[3px] size-[7px] -translate-x-[3px] rounded-full bg-ink" aria-hidden="true" />
              <span className="absolute right-[5px] top-[5px] rounded-[3px] bg-glass px-[5px] py-0.5 font-mono text-[11px] leading-[14px] text-down-text">asks</span>
            </Grain>
            <p className="text-[12px] leading-[1.5] text-ink-2">
              {shown ? (
                <Nums>
                  isolated {direction === "up" ? "long" : "short"} · {usdShort(stake)} margin · {usd(shown.outcomes.notional)} notional
                  <br />
                  {shown.outcomes.leverage.toFixed(1)}× · TP {level(target)} +{usd(shown.outcomes.win)} · SL {level(stop)} −{usd(shown.outcomes.loss)}
                  <br />
                  fees + funding {usd(shown.outcomes.cost)} · from your stake, not in odds
                </Nums>
              ) : (
                "Quoting…"
              )}
            </p>
          </>
        ) : null}
      </div>

      {/* Bet button at the bottom of the ticket (05), after everything it signs for: not sticky, so it never covers Fees / You sign for. */}
      <div className="min-h-6 flex-1" />
      <div className="flex flex-col gap-3 pt-3">
        {props.action}
        <p className="text-center text-[12px] leading-[1.5] text-ink-3">Settles on first touch. Never lose more than your stake.</p>
      </div>
    </section>
  );
}

/**
 * The ticket's "Why 31.9%?" button (05 "Why Chance Button (ticket)", LVYmY): 196 × 88 card, line-2 hairline,
 * r12, padding 6, gap 4 — a 184 × 48 path-fan (before-paths, live chance) over "Why 31.9%? →" (Inter 13/500).
 * Opens the explainer.
 */
function WhyTicketButton({ chance, label, onClick }: { chance: number; label: string; onClick: (() => void) | undefined }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onClick}
      className="group flex w-[196px] shrink-0 flex-col gap-1 rounded-btn border border-line-2 bg-card p-1.5 text-left transition-colors duration-150 hover:border-ink hover:bg-raised"
    >
      <Grain fill="market.whyChancePaths" uniforms={{ u_chance: Number.isFinite(chance) ? chance : 0.5 }} className="h-12 w-full border border-line" radius={8} />
      <span className="flex h-6 items-center justify-between px-1.5">
        <span className="text-[13px] font-medium leading-4 text-ink">
          <Nums>{label}</Nums>
        </span>
        <span aria-hidden="true" className="text-[13px] font-medium leading-4 text-ink-2 transition-transform duration-150 group-hover:translate-x-0.5">
          <Arrow spoken="" />
        </span>
      </span>
    </button>
  );
}

function PresetChip({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={`flex h-[25px] items-center gap-[5px] rounded-full px-[11px] text-[12px] leading-[15px] transition-colors ${
        on ? "bg-raised font-medium text-ink shadow-[inset_0_0_0_1px_var(--c-ink)]" : "text-ink-2 shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:text-ink"
      }`}
    >
      {on ? <Check size={12} /> : null}
      {children}
    </button>
  );
}

/**
 * "3.83 ÷ (8.17 + 3.83)" under the chance, always on one line (05). Longer prices (BTC
 * "2,627 ÷ (6,373 + 2,627)") drop the spaces around "+" and step down to 11 px so they still fit the
 * ~140 px beside the Why button instead of wrapping into an uneven block.
 */
function ChanceFormula({ text }: { text: string }) {
  const long = text.length > 20;
  const shown = long ? text.replace(" + ", "+") : text;
  return (
    <p className={`overflow-visible whitespace-nowrap font-mono leading-4 tracking-[-0.03em] text-ink-2 ${long ? "text-[11px]" : "text-[12px]"}`} title={text}>
      {shown}
    </p>
  );
}

function WygRow({ label, sub, value, valueSub, tone, strong = false, first = false }: { label: string; sub: string; value: string | null; valueSub: string | null; tone?: "up" | "down"; strong?: boolean; first?: boolean }) {
  const color = tone === "up" ? "text-up" : tone === "down" ? "text-down-text" : "text-ink";
  const subColor = tone === "up" ? "text-up-text" : "text-ink-3";
  return (
    <div className={`flex items-center justify-between gap-3 border-t ${first ? "border-line-2 pb-[9px] pt-[13px]" : "border-line py-[9px]"}`}>
      <dt className="flex flex-col gap-0.5">
        <span className={strong ? "text-[14px] font-medium leading-[17px] text-ink" : "text-[13px] leading-4 text-ink-2"}>{label}</span>
        <span className="text-[12px] leading-[15px] text-ink-3">
          <Nums>{sub}</Nums>
        </span>
      </dt>
      <dd className="flex flex-col items-end gap-0.5 text-right">
        {value === null ? (
          <Skel w={strong ? 72 : 56} h={16} className="block" style={{ marginBlock: 1 }} />
        ) : strong ? (
          <span className={`text-[16px] font-semibold leading-4 ${color}`}>
            <Nums>{value}</Nums>
          </span>
        ) : (
          <span className={`text-[13px] leading-4 ${tone ? color : "text-ink"}`}>
            <Nums>{value}</Nums>
          </span>
        )}
        {valueSub ? (
          <span className={`text-[12px] leading-[15px] ${subColor}`}>
            <Nums>{valueSub}</Nums>
          </span>
        ) : null}
      </dd>
    </div>
  );
}

/** A price input that commits on blur / Enter (typing "7" shouldn't move the line to $7). */
function LevelField({ id, label, tone, value, mark, tick, onCommit }: { id: string; label: string; tone: "up" | "down"; value: number; mark: number; tick: number; onCommit: (v: number) => void }) {
  const decimals = displayDecimals(tick);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft.replace(/[$,\s]/g, ""));
    setDraft(null);
    if (Number.isFinite(v) && v > 0) onCommit(Math.round(v / tick) * tick);
  };
  const display = value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-field bg-raised px-3 py-[9px] shadow-[inset_0_0_0_1px_var(--c-line-2)] focus-within:shadow-[inset_0_0_0_1px_var(--c-ink)]">
      <label htmlFor={id} className="flex items-center gap-1.5 text-[12px] leading-[15px] text-ink-3">
        <span className={`h-0.5 w-2 ${tone === "up" ? "bg-up" : "bg-down"}`} aria-hidden="true" />
        {label}
      </label>
      <span className="flex items-center justify-between gap-2">
        <span className="num flex min-w-0 items-baseline text-[15px] leading-[18px] text-ink">
          $
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            className="w-full min-w-0 bg-transparent outline-none"
            value={draft ?? display}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setDraft(null);
            }}
          />
        </span>
        <span className={`num shrink-0 text-[12px] leading-[15px] ${tone === "up" ? "text-up-text" : "text-down-text"}`}>{pctSigned(value / mark - 1)}</span>
      </span>
    </div>
  );
}

function StakeInput({ id, value, onCommit, onMax }: { id: string; value: number; onCommit: (v: number) => void; onMax: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft.replace(/[$,\s]/g, ""));
    setDraft(null);
    if (Number.isFinite(v)) onCommit(Math.min(STAKE_MAX, Math.max(STAKE_MIN, Math.round(v * 100) / 100)));
  };
  return (
    <div className="flex h-[46px] items-center gap-2 rounded-field bg-raised px-3.5 shadow-[inset_0_0_0_1px_var(--c-ink)]">
      <span className="num text-[22px] leading-none text-ink-3" aria-hidden="true">
        $
      </span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        aria-describedby={`${id}-hint`}
        className="num w-full min-w-0 bg-transparent text-[16px] font-semibold leading-[19px] text-ink outline-none"
        value={draft ?? value.toFixed(2)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
      />
      <button type="button" onClick={onMax} className="rounded-sm bg-ink-a1 px-2 py-1 text-[12px] leading-[15px] text-ink-2 hover:text-ink">
        MAX
      </button>
      <span id={`${id}-hint`} className="text-[12px] leading-[15px] text-ink-3">
        USDC
      </span>
    </div>
  );
}

/** The ticket's Network row: the quote's fee when the server has measured it, else a typical Solana fee (the built transaction shows its own). */
function networkValue(q: Quote | undefined, solUsd: number | undefined): string | null {
  if (!q) return null;
  if (q.network.txFeeUsd != null) return `≈ ${usd(q.network.txFeeUsd)}`;
  return `≈ ${networkFeeText(q.network.txFeeSol ?? TYPICAL_TX_FEE_SOL, solUsd)}`;
}
