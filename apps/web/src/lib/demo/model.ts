/**
 * Demo mode engine (user fix #5): a $100 practice balance that bets on LIVE Phoenix prices with
 * the REAL engine numbers, and never touches a server route that writes bets, a wallet or the chain.
 *
 *  - placeDemoBet() takes the real POST /api/quote result (levels snapped by the server, stake,
 *    size, fees, funding, get-back amounts) and records it with a simulated "demo-…" signature.
 *  - Settlement is first touch, like the real exits: a live mark at or past a level (applyMark), or
 *    a candle whose high/low reached it while the page was closed (applyCandles, honest catch-up).
 *  - The amount returned uses the same §4.5 math as the quote (packages/core): exit at the level
 *    with the display slippage, fees on both sides, and funding for the time the bet was ACTUALLY
 *    open (spot φ at entry). So a fast win returns a little more than the quoted "~$X", a slow one
 *    a little less, exactly as a real bet would. Loss is capped at the stake.
 *  - Cash-out uses core cashOut() (§4.7) on the demo's isolated collateral (stake − open fee −
 *    funding so far) at the live mark ∓ exit slippage; "if you hold" uses core holdValue().
 *
 * Pure functions, no React, no storage: ./store.ts persists, ./use-demo.ts wires it to the UI.
 * Gaps: a real stop can fill worse than the floor when the price jumps past it (the ticket's
 * "Worst case: −stake"). The demo always exits at the floor: it can't see the order book.
 */
import { cashOut, DEFAULT_CONFIG, estimatedExitVwap, holdValue, liveChance, type Direction } from "@before/core";
import type { MarketSymbol, MyBetView, QuoteResponse } from "../api-types";
import { winRateOf } from "../win-rate";

export const DEMO_START_BALANCE = 100;
/** Prefix of every demo bet id and signature: never a real transaction. */
export const DEMO_PREFIX = "demo-";
export const DEMO_VERSION = 1 as const;

export type DemoBetStatus = "OPEN" | "WON" | "LOST_STOP" | "CASHED_OUT";

export interface DemoBet {
  /** "demo-…": also the bet id in URLs (/bets/demo-…). */
  readonly id: string;
  /** Short share-style code (local only; /b/{code} does not know it). */
  readonly code: string;
  /** Simulated signature ("demo-…"). Never link it to Solscan. */
  readonly signature: string;
  readonly symbol: MarketSymbol;
  readonly direction: Direction;
  readonly upper: number;
  readonly lower: number;
  readonly target: number;
  readonly stop: number;
  readonly stake: number;
  /** Expected fill = the quote's mark (the real flow fills at the book). */
  readonly entryPrice: number;
  readonly chanceAtEntry: number;
  /** Position size q (base units), fee per side f, spot funding φ/day and σ/day from the quote. */
  readonly size: number;
  readonly fee: number;
  readonly fundingPerDay: number;
  readonly sigmaDay: number;
  readonly tick: number;
  /** What the ticket showed (quote outcomes). */
  readonly quoted: {
    readonly getBackIfTarget: number;
    readonly getBackIfTargetAtLeast: number;
    readonly getBackIfStop: number;
    readonly feesAndFunding: number;
    readonly medianDays: number;
  };
  readonly openedAt: number;
  readonly status: DemoBetStatus;
  readonly settledAt: number | null;
  readonly returned: number | null;
  /** Price the bet left at (level ∓ slippage, or the cash-out exit). */
  readonly exitPrice: number | null;
  /** How it settled: a live mark, the candle catch-up, the user's cash-out, or a "Fast-forward (demo)" simulation. */
  readonly settledBy: "live" | "candles" | "cashout" | "simulation" | null;
  /** Set when a Fast-forward simulation settled it: enough to re-draw the same path ("Replay"). */
  readonly simulation?: DemoSimulation;
  /** True when one candle reached both levels and the order had to be inferred (closest to the candle open). */
  readonly ambiguous?: boolean;
  /** Last moment (ms) a price for this bet's market was checked; the catch-up starts here. */
  readonly checkedAt: number;
}

/** What a Fast-forward run recorded (demo only, this device only). The path is re-made from the seed. */
export interface DemoSimulation {
  readonly seed: number;
  /** Live mark the path started from. */
  readonly start: number;
  /** σ per √day used (realized 1h volatility, or the quote's). */
  readonly sigmaDay: number;
  /** Where the σ came from. */
  readonly sigmaSource: "realized-1h" | "quote";
  readonly hit: "upper" | "lower";
  /** Simulated days to the touch (funding is charged for real time open + these). */
  readonly simDays: number;
  /**
   * The walk's own parameters, stored so the settled page re-makes exactly the path that was shown:
   * steps of an average path, and the number of steps the shown path took (a check on the re-made one).
   * Optional only for bets stored before they were recorded.
   */
  readonly expectedSteps?: number;
  readonly steps?: number;
}

export interface DemoState {
  readonly version: typeof DEMO_VERSION;
  /** Demo balance in USD (stakes leave it on placement; returns and cash-outs come back). */
  readonly balance: number;
  /** Newest first. */
  readonly bets: readonly DemoBet[];
  readonly startedAt: number;
}

export type DemoErrorCode = "NOT_BETTABLE" | "INSUFFICIENT_DEMO_BALANCE" | "BAD_QUOTE" | "NOT_FOUND" | "NOT_OPEN" | "NO_PRICE";

export class DemoError extends Error {
  constructor(
    readonly code: DemoErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DemoError";
  }
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const DAY_MS = 86_400_000;

export const isDemoId = (id: string | null | undefined): boolean => typeof id === "string" && id.startsWith(DEMO_PREFIX);
/** Alias for signatures: a demo signature must never become a Solscan link. */
export const isDemoSignature = isDemoId;

export function newDemoState(now: number): DemoState {
  return { version: DEMO_VERSION, balance: DEMO_START_BALANCE, bets: [], startedAt: now };
}

function randomId(random: () => number, len: number): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  for (let i = 0; i < len; i++) s += alphabet[Math.floor(random() * alphabet.length) % alphabet.length];
  return s;
}

/** Tick size from a snapped level (price = ticks × tick). */
function tickOf(q: QuoteResponse): number {
  const l = q.levels.upper;
  return l.ticks > 0 ? Number((l.price / l.ticks).toPrecision(6)) : 0.01;
}

// ------------------------------------------------------------------ placing

/**
 * Records a demo bet from a real /api/quote result. Throws {@link DemoError} when the engine
 * blocked the quote or the demo balance can't cover the stake. Returns the new state and the bet.
 */
export function placeDemoBet(
  state: DemoState,
  q: QuoteResponse,
  opts: { now: number; random?: () => number },
): { state: DemoState; bet: DemoBet } {
  const blocked = q.guards.issues.find((i) => i.severity === "block" && !i.bypassed);
  if (!q.bettable || blocked) throw new DemoError("NOT_BETTABLE", blocked?.message ?? "This bet can't be placed right now.");
  const h = q.underTheHood;
  const stake = q.stake.usd;
  if (!h || !(h.size > 0) || !(h.notional > 0) || !(stake > 0) || !(q.mark > 0)) throw new DemoError("BAD_QUOTE", "The quote is incomplete. Try again in a moment.");
  if (stake > state.balance + 1e-9) {
    throw new DemoError("INSUFFICIENT_DEMO_BALANCE", `Not enough demo balance: ${money(state.balance)} left for a ${money(stake)} stake. Lower the stake or reset the demo.`);
  }
  const random = opts.random ?? Math.random;
  const direction: Direction = q.direction === "up_first" ? "up" : "down";
  const upper = q.levels.upper.price;
  const lower = q.levels.lower.price;
  const id = `${DEMO_PREFIX}${randomId(random, 10)}`;
  const bet: DemoBet = {
    id,
    code: randomId(random, 8),
    signature: `${DEMO_PREFIX}sig-${randomId(random, 16)}`,
    symbol: q.symbol,
    direction,
    upper,
    lower,
    target: direction === "up" ? upper : lower,
    stop: direction === "up" ? lower : upper,
    stake,
    entryPrice: q.mark,
    chanceAtEntry: q.chance,
    size: h.size,
    // f = open fee / notional (taker + builder per side), as the engine sized it.
    fee: h.fees.open / h.notional,
    fundingPerDay: h.fundingPerDay,
    sigmaDay: h.sigmaDay,
    tick: tickOf(q),
    quoted: {
      getBackIfTarget: q.outcomes.getBackIfTarget,
      getBackIfTargetAtLeast: q.outcomes.getBackIfTargetAtLeast,
      getBackIfStop: q.outcomes.getBackIfStop,
      feesAndFunding: q.outcomes.feesAndFunding,
      medianDays: q.timing.medianDays,
    },
    openedAt: opts.now,
    status: "OPEN",
    settledAt: null,
    returned: null,
    exitPrice: null,
    settledBy: null,
    checkedAt: opts.now,
  };
  return { state: { ...state, balance: r2(state.balance - stake), bets: [bet, ...state.bets] }, bet };
}

// ------------------------------------------------------------------ money math

/** Funding paid so far (positive = cost): longs pay φ·N per day, shorts receive it. */
export function fundingSoFar(bet: DemoBet, now: number): number {
  const days = Math.max(0, now - bet.openedAt) / DAY_MS;
  const n = bet.size * bet.entryPrice;
  return (bet.direction === "up" ? 1 : -1) * bet.fundingPerDay * n * days;
}

/** What a bet returns when it exits at `exitPrice` now (§4.5 with realised funding), in [0, …]. */
export function returnAt(bet: DemoBet, exitPrice: number, now: number): number {
  const q = bet.size;
  const pf = bet.entryPrice;
  const gross = bet.direction === "up" ? q * (exitPrice - pf) : q * (pf - exitPrice);
  const pnl = gross - bet.fee * q * pf - bet.fee * q * exitPrice - fundingSoFar(bet, now);
  return r2(Math.max(0, bet.stake + Math.max(-bet.stake, pnl)));
}

/** Exit price when a level is touched: the level with the engine's display slippage. */
export function levelExit(bet: DemoBet, which: "target" | "stop"): number {
  const long = bet.direction === "up";
  if (which === "target") return long ? bet.target * (1 - DEFAULT_CONFIG.tpSlippage) : bet.target * (1 + DEFAULT_CONFIG.tpSlippage);
  return long ? bet.stop * (1 - DEFAULT_CONFIG.slSlippage) : bet.stop * (1 + DEFAULT_CONFIG.slSlippage);
}

export interface DemoValuation {
  readonly mark: number;
  readonly liveChance: number;
  /** 0 at the lower level, 1 at the upper level. */
  readonly progress: number;
  /** Cash out now (§4.7 V). */
  readonly cashOutValue: number;
  /** Expected if you hold (§4.7 Hold); null when the engine can't compute it. */
  readonly holdValue: number | null;
  readonly fundingSoFar: number;
}

/** Live numbers for an open demo bet at `mark`. */
export function demoValuation(bet: DemoBet, mark: number, now: number): DemoValuation {
  const funding = fundingSoFar(bet, now);
  const collateral = bet.stake - bet.fee * bet.size * bet.entryPrice - funding;
  const V = cashOut({
    direction: bet.direction,
    collateral,
    unsettledFunding: 0,
    size: bet.size,
    fillPrice: bet.entryPrice,
    exitVwap: estimatedExitVwap(bet.direction, mark),
    fee: bet.fee,
  });
  let hold: number | null = null;
  try {
    hold = holdValue({
      direction: bet.direction,
      mark,
      upper: bet.upper,
      lower: bet.lower,
      stake: bet.stake,
      size: bet.size,
      fillPrice: bet.entryPrice,
      fee: bet.fee,
      fundingPerDay: bet.fundingPerDay,
      sigma: bet.sigmaDay,
      fundingSoFar: funding,
    }).value;
  } catch {
    hold = null;
  }
  return {
    mark,
    liveChance: r4(liveChance(mark, bet.upper, bet.lower, bet.direction)),
    progress: r4(Math.min(1, Math.max(0, (mark - bet.lower) / (bet.upper - bet.lower)))),
    cashOutValue: r2(Math.max(0, V)),
    holdValue: hold === null || !Number.isFinite(hold) ? null : r2(Math.max(0, hold)),
    fundingSoFar: r2(funding),
  };
}

// ------------------------------------------------------------------ settlement

function settle(bet: DemoBet, which: "target" | "stop", at: number, by: "live" | "candles", ambiguous = false): DemoBet {
  const exit = levelExit(bet, which);
  return {
    ...bet,
    status: which === "target" ? "WON" : "LOST_STOP",
    settledAt: at,
    returned: returnAt(bet, exit, at),
    exitPrice: exit,
    settledBy: by,
    checkedAt: at,
    ...(ambiguous ? { ambiguous: true } : {}),
  };
}

/** Which level a price range [low, high] reached, if any. */
export function touched(bet: Pick<DemoBet, "upper" | "lower" | "target">, high: number, low: number): "target" | "stop" | "both" | null {
  const up = high >= bet.upper;
  const down = low <= bet.lower;
  if (up && down) return "both";
  if (!up && !down) return null;
  const hitUpper = up;
  return (bet.target === bet.upper) === hitUpper ? "target" : "stop";
}

function credit(state: DemoState, before: readonly DemoBet[], after: readonly DemoBet[]): DemoState {
  let added = 0;
  for (let i = 0; i < after.length; i++) {
    const a = after[i]!;
    const b = before[i]!;
    if (b.status === "OPEN" && a.status !== "OPEN") added += a.returned ?? 0;
  }
  return { ...state, bets: after, balance: r2(state.balance + added) };
}

/**
 * A live mark for `symbol` at time `at`: open bets whose level it reached settle (first touch).
 * Callers must run {@link applyCandles} first when the last check is older than the poll interval,
 * so a touch that happened in between is not missed.
 */
export function applyMark(state: DemoState, symbol: string, mark: number, at: number): DemoState {
  if (!(mark > 0)) return state;
  let changed = false;
  const bets = state.bets.map((b) => {
    if (b.status !== "OPEN" || b.symbol !== symbol || at < b.openedAt) return b;
    changed = true;
    const t = touched(b, mark, mark);
    if (t === "target" || t === "stop") return settle(b, t, at, "live");
    return { ...b, checkedAt: Math.max(b.checkedAt, at) };
  });
  return changed ? credit(state, state.bets, bets) : state;
}

export interface CandleLike {
  /** Unix seconds, bar open. */
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/**
 * Honest catch-up after the page was closed: walks candles (oldest first) from each open bet's last
 * check; the first candle whose high/low reached a level settles the bet at that level, at that
 * candle's time. The candle that contains the entry counts only for 1-minute candles (a coarser one
 * holds prices from before the bet). When one candle reached BOTH levels the order can't be known:
 * the level closer to that candle's open is taken as first, and the bet is flagged `ambiguous`.
 * Open bets with no touch move their `checkedAt` to the end of the last full candle.
 */
export function applyCandles(state: DemoState, symbol: string, candles: readonly CandleLike[], frameSec: number, now: number): DemoState {
  if (!candles.length) return state;
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  let changed = false;
  const bets = state.bets.map((b) => {
    if (b.status !== "OPEN" || b.symbol !== symbol) return b;
    let checked = b.checkedAt;
    for (const c of sorted) {
      const startMs = c.time * 1000;
      const endMs = startMs + frameSec * 1000;
      if (endMs <= b.checkedAt) continue; // already covered by live checks
      if (startMs < b.openedAt && frameSec > 60) continue; // holds pre-entry prices
      const t = touched(b, c.high, c.low);
      const at = Math.min(now, Math.max(b.openedAt, startMs));
      if (t === "target" || t === "stop") {
        changed = true;
        return settle(b, t, at, "candles");
      }
      if (t === "both") {
        changed = true;
        const first = Math.abs(c.open - b.target) <= Math.abs(c.open - b.stop) ? "target" : "stop";
        return settle(b, first, at, "candles", true);
      }
      if (endMs <= now) checked = Math.max(checked, endMs);
    }
    if (checked !== b.checkedAt) {
      changed = true;
      return { ...b, checkedAt: checked };
    }
    return b;
  });
  return changed ? credit(state, state.bets, bets) : state;
}

/** Candle timeframe and count to cover a gap since `from` (fits the candles API limits). */
export function catchUpWindow(from: number, now: number): { timeframe: "1m" | "5m" | "1h" | "4h" | "1d"; frameSec: number; limit: number } {
  const gapSec = Math.max(0, (now - from) / 1000);
  const pick = (timeframe: "1m" | "5m" | "1h" | "4h" | "1d", frameSec: number, max: number) => ({
    timeframe,
    frameSec,
    limit: Math.min(max, Math.ceil(gapSec / frameSec) + 2),
  });
  if (gapSec <= 4 * 3600) return pick("1m", 60, 240);
  if (gapSec <= 24 * 3600) return pick("5m", 300, 288);
  if (gapSec <= 7 * 86_400) return pick("1h", 3600, 168);
  if (gapSec <= 30 * 86_400) return pick("4h", 14_400, 180);
  return pick("1d", 86_400, 365);
}

/** Cash out an open demo bet at the live mark (§4.7 V). Credits the balance. */
export function cashOutDemoBet(state: DemoState, id: string, mark: number, now: number): { state: DemoState; value: number } {
  const bet = state.bets.find((b) => b.id === id);
  if (!bet) throw new DemoError("NOT_FOUND", "This demo bet doesn't exist anymore.");
  if (bet.status !== "OPEN") throw new DemoError("NOT_OPEN", "This bet has already settled.");
  if (!(mark > 0)) throw new DemoError("NO_PRICE", "Live prices are unavailable right now. Try again shortly.");
  const value = demoValuation(bet, mark, now).cashOutValue;
  const closed: DemoBet = {
    ...bet,
    status: "CASHED_OUT",
    settledAt: now,
    returned: value,
    exitPrice: estimatedExitVwap(bet.direction, mark),
    settledBy: "cashout",
    checkedAt: now,
  };
  return {
    state: { ...state, balance: r2(state.balance + value), bets: state.bets.map((b) => (b.id === id ? closed : b)) },
    value,
  };
}

/**
 * Settles an OPEN demo bet with a Fast-forward simulation (demo only): the touched level with the
 * engine's exit (level ∓ display slippage), §4.5 amount via {@link returnAt} with funding for the
 * real time open plus the simulated time to the touch. Credits the demo balance. Throws
 * {@link DemoError} NOT_OPEN when the bet already settled (e.g. a live touch during the animation).
 */
export function settleDemoBySimulation(state: DemoState, id: string, sim: DemoSimulation, now: number): { state: DemoState; bet: DemoBet } {
  const bet = state.bets.find((b) => b.id === id);
  if (!bet) throw new DemoError("NOT_FOUND", "This demo bet doesn't exist anymore.");
  if (bet.status !== "OPEN") throw new DemoError("NOT_OPEN", "This bet has already settled.");
  const which = (bet.target === bet.upper) === (sim.hit === "upper") ? "target" : "stop";
  const exit = levelExit(bet, which);
  const fundedUntil = now + Math.max(0, sim.simDays) * DAY_MS;
  const closed: DemoBet = {
    ...bet,
    status: which === "target" ? "WON" : "LOST_STOP",
    settledAt: now,
    returned: returnAt(bet, exit, fundedUntil),
    exitPrice: exit,
    settledBy: "simulation",
    simulation: sim,
    checkedAt: now,
  };
  return {
    state: { ...state, balance: r2(state.balance + (closed.returned ?? 0)), bets: state.bets.map((b) => (b.id === id ? closed : b)) },
    bet: closed,
  };
}

// ------------------------------------------------------------------ views

function money(x: number): string {
  return `$${(Math.round(x * 100) / 100).toFixed(2)}`;
}

/** "$70", "$62.03", "$1,436.9" (same as the server copy). */
export function priceText(x: number): string {
  const r = Math.round(x * 1e6) / 1e6;
  return `$${Number.isInteger(r) ? r.toLocaleString("en-US") : r.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
}

function statusLineOf(b: DemoBet): string {
  const sim = b.settledBy === "simulation" ? " (simulated, Fast-forward)" : "";
  switch (b.status) {
    case "OPEN":
      return `Demo · live: ${priceText(b.target)} or ${priceText(b.stop)}, whichever comes first.`;
    case "WON":
      return `Demo · ${priceText(b.target)} came first${sim}. Got back ${money(b.returned ?? 0)}.`;
    case "LOST_STOP":
      return `Demo · ${priceText(b.stop)} came first${sim}. Got back ${money(b.returned ?? 0)}.`;
    case "CASHED_OUT":
      return `Demo · cashed out for ${money(b.returned ?? 0)}.`;
  }
}

/**
 * A demo bet in the GET /api/me/bets shape, so My bets / bet detail / cash-out screens render it
 * unchanged. `mark` (the live price) fills the live fields while open. Links are always null.
 */
export function demoBetView(b: DemoBet, mark: number | undefined, now: number): MyBetView {
  const open = b.status === "OPEN";
  const live = open && mark !== undefined && mark > 0 ? demoValuation(b, mark, now) : null;
  const directionCode = b.direction === "up" ? "up_first" : "down_first";
  return {
    id: b.id,
    code: b.code,
    symbol: b.symbol,
    direction: b.direction,
    directionCode,
    question: `Will ${b.symbol} hit ${priceText(b.target)} before ${priceText(b.stop)}?`,
    upper: b.upper,
    lower: b.lower,
    target: b.target,
    stop: b.stop,
    stake: b.stake,
    entryPrice: b.entryPrice,
    chanceAtEntry: b.chanceAtEntry,
    status: b.status,
    statusLine: statusLineOf(b),
    settled: !open,
    openedAt: new Date(b.openedAt).toISOString(),
    createdAt: new Date(b.openedAt).toISOString(),
    settledAt: b.settledAt === null ? null : new Date(b.settledAt).toISOString(),
    getBackIfTarget: b.quoted.getBackIfTarget,
    getBackIfTargetAtLeast: b.quoted.getBackIfTargetAtLeast,
    getBackIfStop: b.quoted.getBackIfStop,
    summary: `If ${priceText(b.target)} first: get back ${money(b.quoted.getBackIfTarget)} · If ${priceText(b.stop)} first: get back ${money(b.quoted.getBackIfStop)}`,
    ...(live
      ? {
          mark: live.mark,
          liveChance: live.liveChance,
          progress: live.progress,
          cashOutValue: live.cashOutValue,
          ...(live.holdValue !== null ? { holdValue: live.holdValue } : {}),
          fundingSoFar: live.fundingSoFar,
        }
      : {}),
    canCashOut: open && live !== null,
    canCollect: false,
    ...(b.returned !== null ? { returned: b.returned, result: r2(b.returned - b.stake) } : {}),
    whereIsMyMoney: "Demo money: returns go back to your demo balance. Nothing is on-chain.",
    openSig: null,
    closeSig: null,
    openUrl: null,
    closeUrl: null,
    isCanary: false,
  };
}

export interface DemoSummary {
  readonly balance: number;
  readonly startBalance: number;
  /** Stakes currently in open bets. */
  readonly inBets: number;
  readonly open: number;
  readonly settled: number;
  readonly won: number;
  readonly lost: number;
  readonly cashedOut: number;
  /** won / (won + lost): bets settled at the target or the floor only; cash-outs are not losses (lib/win-rate). */
  readonly winRate: number | null;
  /** Net result of settled bets (returned − stake). */
  readonly pnl: number;
  /** Best single settled result, or null. */
  readonly best: number | null;
}

/** Totals for profile / leaderboard rows ("You · demo"). */
export function demoSummary(state: DemoState): DemoSummary {
  let inBets = 0;
  let open = 0;
  let won = 0;
  let lost = 0;
  let cashedOut = 0;
  let pnl = 0;
  let best: number | null = null;
  for (const b of state.bets) {
    if (b.status === "OPEN") {
      open++;
      inBets += b.stake;
      continue;
    }
    const r = (b.returned ?? 0) - b.stake;
    pnl += r;
    best = best === null ? r : Math.max(best, r);
    if (b.status === "WON") won++;
    else if (b.status === "LOST_STOP") lost++;
    else cashedOut++;
  }
  return {
    balance: state.balance,
    startBalance: DEMO_START_BALANCE,
    inBets: r2(inBets),
    open,
    settled: won + lost + cashedOut,
    won,
    lost,
    cashedOut,
    winRate: winRateOf(won, lost),
    pnl: r2(pnl),
    best: best === null ? null : r2(best),
  };
}

// ------------------------------------------------------------------ parsing

/** Validates stored JSON; anything malformed starts a fresh demo rather than crashing a page. */
export function parseDemoState(raw: unknown): DemoState | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<DemoState>;
  if (s.version !== DEMO_VERSION || typeof s.balance !== "number" || !Number.isFinite(s.balance) || !Array.isArray(s.bets)) return null;
  const bets = s.bets.filter(
    (b): b is DemoBet =>
      !!b &&
      typeof b === "object" &&
      isDemoId((b as DemoBet).id) &&
      typeof (b as DemoBet).upper === "number" &&
      typeof (b as DemoBet).lower === "number" &&
      (b as DemoBet).upper > (b as DemoBet).lower &&
      typeof (b as DemoBet).stake === "number" &&
      typeof (b as DemoBet).size === "number" &&
      typeof (b as DemoBet).openedAt === "number",
  );
  return { version: DEMO_VERSION, balance: s.balance, bets, startedAt: typeof s.startedAt === "number" ? s.startedAt : Date.now() };
}

/**
 * One demo bet valued on a given live mark (the "bet placed" screen's own price), not the snapshot
 * taken when it was placed: "Worth now" / "Cash out $X" then move with "close at $<mark> now" and
 * match My bets at that price. Valuation time = the newest price / check time seen (pure, as useDemoBets).
 */
export function liveDemoView(state: DemoState | null, betId: string, mark: number, marks: ReadonlyMap<string, { readonly at: number }>): MyBetView | null {
  const b = state?.bets.find((x) => x.id === betId);
  if (!b || !(mark > 0)) return null;
  const now = Math.max(b.openedAt, b.checkedAt, ...[...marks.values()].map((m) => m.at));
  return demoBetView(b, mark, now);
}
