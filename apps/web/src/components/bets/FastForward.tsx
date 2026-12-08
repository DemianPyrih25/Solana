"use client";

/**
 * "Fast-forward (demo)" (user item 8). On an OPEN demo bet, plays ONE simulated price path from the
 * real live price, with the asset's real volatility (realized 1h log returns of the recent Phoenix
 * mark closes, else the quote's σ), until it touches the target or the floor, then settles the demo
 * bet with the engine's amounts (model.settleDemoBySimulation). Labelled "Simulation · demo only".
 * Never shown for real bets; nothing here calls a server route except GET /api/markets (the live
 * price + closes), so a simulated result never reaches the server, /proof or the leaderboard.
 *
 * Replay re-plays the SAME path (re-made from the stored seed): the replay always ends where the
 * recorded result did, so it can never look like a different outcome; it changes nothing.
 *
 * One dialog for the whole app (<FastForwardHost/> in AppProviders): the row or card that opened it
 * can move to "settled" (or unmount) while the dialog stays up to show the result.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api/client";
import { isSettled } from "@/lib/bet-status";
import type { BetStatus } from "@/lib/api/types";
import { level, price, usd, usdSigned } from "@/lib/format";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media";
import { FF_EXPECTED_STEPS, frameIndex, newSeed, outcomeOfHit, playbackMs, realizedSigmaDay, simHoursPerSecond, simulateWalk, storedWalk, type Walk } from "@/lib/demo/fast-forward";
import { applyMark, DemoError, isDemoId, settleDemoBySimulation, type DemoBet, type DemoSimulation } from "@/lib/demo/model";
import { demoStore } from "@/lib/demo/store";
import { useDemoState } from "@/lib/demo/use-demo";
import { useSession } from "@/lib/session/SessionProvider";
import { useRealBetsExist } from "@/lib/hooks/use-real-bets-exist";
import { DemoTag } from "../ui/DemoTag";

// ------------------------------------------------------------------ open / close (module store)

interface Request {
  readonly betId: string;
  readonly mode: "run" | "replay";
  readonly nonce: number;
}
let current: Request | null = null;
let nonce = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Opens the Fast-forward dialog for a demo bet ("run" settles it, "replay" only re-plays). */
export function openFastForward(betId: string, mode: "run" | "replay" = "run"): void {
  if (!isDemoId(betId)) return; // never for real bets
  current = { betId, mode, nonce: ++nonce };
  emit();
}
function closeFastForward() {
  current = null;
  emit();
}

// ------------------------------------------------------------------ triggers

function FastForwardIcon({ size = 14 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className="shrink-0">
      <path d="M1.5 3.2v9.6c0 .4.5.7.8.4L8 8.4a.5.5 0 0 0 0-.8L2.3 2.8c-.3-.3-.8 0-.8.4Zm7 0v9.6c0 .4.5.7.8.4L15 8.4a.5.5 0 0 0 0-.8L9.3 2.8c-.3-.3-.8 0-.8.4Z" />
    </svg>
  );
}

/**
 * "Fast-forward (demo)" on an open demo bet. Renders nothing for real bets, settled bets or outside
 * demo mode. `variant`: "button" (secondary pill) or "link" (a quiet text button for tight cards).
 */
export function FastForwardButton({
  bet,
  variant = "button",
  className = "",
}: {
  bet: { readonly id: string; readonly status: string };
  variant?: "button" | "link";
  className?: string;
}) {
  const session = useSession();
  if (session.kind !== "demo" || !isDemoId(bet.id) || isSettled(bet.status as BetStatus)) return null;
  const label = (
    <>
      <FastForwardIcon size={variant === "link" ? 12 : 13} /> Fast-forward <span className="text-ink-3">(demo)</span>
    </>
  );
  return variant === "link" ? (
    <button
      type="button"
      onClick={() => openFastForward(bet.id, "run")}
      title="Simulate one price path to the first touch (demo only)"
      className={`inline-flex w-fit items-center gap-1.5 rounded-sm text-[13px] font-medium leading-4 text-ink hover:underline hover:underline-offset-4 ${className}`}
    >
      {label}
    </button>
  ) : (
    <button
      type="button"
      onClick={() => openFastForward(bet.id, "run")}
      title="Simulate one price path to the first touch (demo only)"
      className={`btn btn-secondary inline-flex items-center gap-1.5 ${className}`}
    >
      {label}
    </button>
  );
}

/** The Fast-forward record of a demo bet on this device, or null (real bets, live-settled demo bets). */
export function useDemoSimulation(betId: string): DemoSimulation | null {
  const state = useDemoState();
  return (isDemoId(betId) ? state?.bets.find((b) => b.id === betId)?.simulation : null) ?? null;
}

/** "Replay simulation" on a demo bet that a Fast-forward settled (same path, result unchanged). */
export function ReplaySimulationButton({ betId, className = "" }: { betId: string; className?: string }) {
  const session = useSession();
  const state = useDemoState();
  const bet = state?.bets.find((b) => b.id === betId);
  if (session.kind !== "demo" || !bet?.simulation) return null;
  return (
    <button
      type="button"
      onClick={() => openFastForward(betId, "replay")}
      className={`inline-flex w-fit items-center gap-1.5 rounded-sm text-[13px] font-medium leading-4 text-ink hover:underline hover:underline-offset-4 ${className}`}
    >
      <FastForwardIcon size={12} /> Replay simulation <span className="text-ink-3">(demo)</span>
    </button>
  );
}

/** Mount once (AppProviders): the dialog, while a request is open and the session is the demo. */
export function FastForwardHost() {
  const req = useSyncExternalStore(subscribe, () => current, () => null);
  const session = useSession();
  if (!req || session.kind !== "demo") return null;
  return <FastForwardDialog key={req.nonce} req={req} onClose={closeFastForward} />;
}

// ------------------------------------------------------------------ dialog

type Phase = { kind: "prep" } | { kind: "run" } | { kind: "done" } | { kind: "error"; message: string };

interface Prepared {
  readonly walk: Walk;
  readonly sim: DemoSimulation;
}

const hoursText = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h < 10 ? h.toFixed(1) : Math.round(h)} h` : `${(h / 24).toFixed(1)} days`);

function FastForwardDialog({ req, onClose }: { req: Request; onClose: () => void }) {
  const realBets = useRealBetsExist();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pathname = usePathname();
  const reduced = usePrefersReducedMotion();
  const state = useDemoState();
  const bet = state?.bets.find((b) => b.id === req.betId) ?? null;
  const [phase, setPhase] = useState<Phase>({ kind: "prep" });
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [idx, setIdx] = useState(0);
  const [run, setRun] = useState(0);
  /** Set once this dialog settled the bet (or must not: replay mode / already settled). */
  const settled = useRef(req.mode === "replay");
  /** The live price reached a level first (the bet settled on live data, not on this path). */
  const [liveFirst, setLiveFirst] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  // 1. Live price + volatility → the path (or the stored path for a replay).
  useEffect(() => {
    let off = false;
    const fail = (message: string) => !off && setPhase({ kind: "error", message });
    void (async () => {
      const b0 = demoStore.get()?.bets.find((b) => b.id === req.betId);
      if (!b0) return fail("This demo bet isn't on this device anymore.");
      if (req.mode === "replay") {
        const s = b0.simulation;
        if (!s) return fail("This bet wasn't settled by a simulation, so there is no path to replay.");
        const walk = storedWalk(b0, s);
        if (!walk) return fail("This simulated path can't be re-made on this device, so there is nothing to replay.");
        if (!off) {
          setPrep({ walk, sim: s });
          setPhase({ kind: "run" });
        }
        return;
      }
      if (b0.status !== "OPEN") {
        settled.current = true;
        if (!off) setPhase({ kind: "done" });
        return;
      }
      let mark = 0;
      let closes: readonly number[] = [];
      try {
        const r = await api.markets();
        const m = r.source === "api" ? r.data.markets.find((x) => x.symbol === b0.symbol) : undefined;
        if (m && m.mark > 0) {
          mark = m.mark;
          closes = m.closes;
        }
      } catch {
        /* falls back to the settler's last live mark below */
      }
      if (off) return;
      const now = Date.now();
      if (!(mark > 0)) {
        const last = demoStore.marks().get(b0.symbol);
        if (last && now - last.at < 60_000) mark = last.mark;
      }
      if (!(mark > 0)) return fail("The live price is unavailable right now, and the simulation starts from it. Try again in a moment.");
      // A real touch comes first: the live price settles the bet if it already reached a level.
      demoStore.setMark(b0.symbol, mark, now);
      demoStore.update((s) => applyMark(s, b0.symbol, mark, now));
      const b1 = demoStore.get()?.bets.find((b) => b.id === req.betId);
      if (!b1 || b1.status !== "OPEN") {
        settled.current = true;
        setLiveFirst(true);
        setPhase({ kind: "done" });
        return;
      }
      const realized = realizedSigmaDay(closes);
      const sigmaDay = realized ?? b1.sigmaDay;
      if (!(sigmaDay > 0)) return fail("No volatility estimate for this market right now. Try again in a moment.");
      const walk = simulateWalk({ start: mark, upper: b1.upper, lower: b1.lower, sigmaDay, seed: newSeed(), expectedSteps: FF_EXPECTED_STEPS });
      const sim: DemoSimulation = {
        seed: walk.seed,
        start: mark,
        sigmaDay,
        sigmaSource: realized ? "realized-1h" : "quote",
        hit: walk.hit,
        simDays: walk.simDays,
        // Stored with the bet so the settled page re-makes exactly this path (fast-forward storedWalk).
        expectedSteps: FF_EXPECTED_STEPS,
        steps: walk.prices.length - 1,
      };
      setPrep({ walk, sim });
      setPhase({ kind: "run" });
    })();
    return () => {
      off = true;
    };
  }, [req]);

  // 2. Settle (run mode, once): the engine's amounts at the touched level.
  const finish = useCallback(() => {
    if (prep && !settled.current) {
      settled.current = true;
      try {
        demoStore.update((s) => settleDemoBySimulation(s, req.betId, prep.sim, Date.now()).state);
      } catch (e) {
        if (e instanceof DemoError && e.code === "NOT_OPEN") setLiveFirst(true);
      }
    }
    if (prep) setIdx(prep.walk.prices.length - 1);
    setPhase({ kind: "done" });
  }, [prep, req.betId]);

  // 3. Animate (reduced motion: straight to the result).
  const total = prep ? playbackMs(prep.walk) : 0;
  useEffect(() => {
    if (phase.kind !== "run" || !prep) return;
    // prefers-reduced-motion: a zero-length playback, i.e. the full path and the result on the first frame.
    const ms = reduced ? 0 : total;
    const t0 = performance.now();
    const last = prep.walk.prices.length - 1;
    let raf = 0;
    const tick = (t: number) => {
      const i = frameIndex(prep.walk, t - t0, ms);
      setIdx(i);
      if (i >= last) finish();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase.kind, prep, reduced, total, finish, run]);

  const close = () => {
    // Closing mid-run settles with this path's result: the path is already decided.
    if (phase.kind === "run") finish();
    ref.current?.close();
    onClose();
  };
  const replay = () => {
    setIdx(0);
    setRun((n) => n + 1);
    setPhase({ kind: "run" });
  };

  const walk = prep?.walk ?? null;
  const speed = walk ? simHoursPerSecond(walk, total) : 0;
  const simHoursNow = walk ? idx * walk.dtDays * 24 : 0;
  const detailHref = `/bets/${req.betId}`;
  const onDetail = pathname === detailHref;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="mx-auto mb-auto mt-[max(16px,min(8dvh,80px))] max-h-[calc(100dvh-32px)] w-[min(94vw,600px)] overflow-y-auto rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-[#16161566] backdrop:backdrop-blur-sm"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="flex flex-col gap-4 px-5 pb-5 pt-5 sm:px-6">
        <header className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <DemoTag label="Simulation · demo only" />
            <h2 id={titleId} className="font-serif text-[24px] leading-[1.1] tracking-[-0.5px] text-ink">
              {req.mode === "replay" ? "Replay" : "Fast-forward"}
              {bet ? (
                <span className="text-ink-2">
                  {" "}
                  · {bet.symbol} {level(bet.target)} <span className="before-word-ui text-[0.8em]">before</span> {level(bet.stop)}
                </span>
              ) : null}
            </h2>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="-mr-1 flex size-8 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-ink-a1">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M3 3l8 8M11 3l-8 8" />
            </svg>
          </button>
        </header>

        {phase.kind === "error" ? (
          <p role="alert" className="rounded-field bg-down-soft px-3 py-2.5 text-[13px] leading-[1.45] text-ink">
            {phase.message}
          </p>
        ) : null}

        {bet && walk ? (
          <>
            <PathChart walk={walk} idx={idx} bet={bet} />
            <p className="num flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12px] leading-[15px] text-ink-3">
              <span>
                Simulated time <span className="text-ink">+{hoursText(simHoursNow)}</span> · price <span className="text-ink">{price(walk.prices[idx] ?? walk.start, bet.tick)}</span>
              </span>
              <span>
                1 s ≈ {hoursText(speed)} · σ {(walk.sigmaDay * 100).toFixed(1)}%/day{" "}
                {prep?.sim.sigmaSource === "realized-1h" ? "(realized, 1h returns)" : "(quote)"}
              </span>
            </p>
          </>
        ) : phase.kind === "prep" ? (
          <div role="status" aria-label="Getting the live price" className="h-[220px] animate-pulse rounded-[10px] bg-ink-a1" />
        ) : null}

        {phase.kind === "done" && bet ? <Result bet={bet} walk={walk} liveFirst={liveFirst} replayed={req.mode === "replay" || run > 0} balance={state?.balance ?? null} /> : null}

        <p className="text-[12px] leading-[1.45] text-ink-3">
          {req.mode === "replay" || run > 0
            ? "Replay shows the same simulated path again. The result doesn't change."
            : `One random path from the live price with the asset's real volatility, sped up. Not a forecast. Demo only: never sent to a server${realBets ? ", the proof page or the leaderboard" : ""}.`}
          {phase.kind === "run" && req.mode === "run" && run === 0 ? " Closing now settles it with this path's result." : ""}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {phase.kind === "run" ? (
            <button type="button" onClick={finish} className="btn btn-secondary h-10 px-4 text-[14px]">
              Skip to result
            </button>
          ) : null}
          {phase.kind === "done" && walk ? (
            <button type="button" onClick={replay} className="btn btn-secondary h-10 gap-1.5 px-4 text-[14px]">
              <FastForwardIcon size={12} /> Replay
            </button>
          ) : null}
          {phase.kind === "done" && !onDetail ? (
            <Link href={detailHref} onClick={close} className="btn btn-secondary h-10 px-4 text-[14px]">
              View bet
            </Link>
          ) : null}
          <button type="button" onClick={close} className="btn btn-primary ml-auto h-10 px-5 text-[14px]">
            {phase.kind === "done" || phase.kind === "error" ? "Done" : "Close"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function Result({ bet, walk, liveFirst, replayed, balance }: { bet: DemoBet; walk: Walk | null; liveFirst: boolean; replayed: boolean; balance: number | null }) {
  if (bet.status === "OPEN") return null;
  const won = bet.status === "WON";
  const stopped = bet.status === "LOST_STOP";
  const r = (bet.returned ?? 0) - bet.stake;
  const lvl = won ? bet.target : bet.stop;
  const pathSide = walk ? outcomeOfHit(bet, walk.hit) : null;
  return (
    <section aria-live="polite" className="flex flex-col gap-2 rounded-[12px] border border-line bg-canvas px-4 py-3.5">
      <p className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium leading-[15px] ${won ? "bg-up-soft text-up-text" : stopped ? "bg-down-soft text-down-text" : "bg-ink-a1 text-ink-2"}`}
        >
          <span aria-hidden="true" className={`size-[5px] rounded-full ${won ? "bg-up" : stopped ? "bg-down" : "bg-ink-3"}`} />
          {won ? "Won" : stopped ? "Stopped" : "Cashed out"}
        </span>
        <span className="text-[13px] leading-4 text-ink-2">
          {won || stopped ? `${level(lvl)} came first` : "Closed before a level"}
          {bet.settledBy === "simulation" && bet.simulation ? ` after ~${hoursText(bet.simulation.simDays * 24)} simulated` : bet.settledBy === "simulation" ? "" : " on the live price"}
        </span>
      </p>
      <p className="num flex flex-wrap items-end gap-x-3 gap-y-1">
        <span className="text-[26px] font-medium leading-none tracking-[-0.01em] text-ink">{usd(bet.returned ?? 0)}</span>
        <span className={`text-[13px] leading-4 ${r >= 0 ? "text-up-text" : "text-down-text"}`}>{usdSigned(r)}</span>
        <span className="text-[12px] leading-[15px] text-ink-3">
          back on a {usd(bet.stake).replace(/\.00$/, "")} stake · quoted {usd(won ? bet.quoted.getBackIfTarget : bet.quoted.getBackIfStop)} at {won ? "target" : "floor"}
        </span>
      </p>
      {balance !== null ? <p className="num text-[12px] leading-[15px] text-ink-3">Demo balance now {usd(balance)}{replayed ? "" : " (credited)"}</p> : null}
      {liveFirst ? (
        <p className="text-[12px] leading-[1.45] text-ink-2">
          The live price settled this bet first{pathSide && walk ? `; the simulated path is shown for illustration only` : ""}.
        </p>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------ chart

const W = 560;
const H = 220;
const PAD_R = 92;

function PathChart({ walk, idx, bet }: { walk: Walk; idx: number; bet: DemoBet }) {
  const span = walk.upper - walk.lower;
  const lo = walk.lower - span * 0.14;
  const hi = walk.upper + span * 0.14;
  const plotW = W - PAD_R;
  const y = (p: number) => ((hi - p) / (hi - lo)) * H;
  // The x axis grows with the path (no spoiler of when it ends): 1.5 × an average path, then more.
  const xMax = Math.max(FF_EXPECTED_STEPS * 1.5, idx * 1.04);
  const x = (i: number) => (i / xMax) * plotW;
  const d = useMemo(() => {
    const stride = Math.max(1, Math.ceil(idx / 600));
    let s = `M${x(0).toFixed(1)} ${y(walk.prices[0]!).toFixed(1)}`;
    for (let i = stride; i < idx; i += stride) s += ` L${x(i).toFixed(1)} ${y(walk.prices[i]!).toFixed(1)}`;
    if (idx > 0) s += ` L${x(idx).toFixed(1)} ${y(walk.prices[idx]!).toFixed(1)}`;
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walk, idx, xMax]);
  const head = walk.prices[idx] ?? walk.start;
  const done = idx >= walk.prices.length - 1;
  const targetY = y(bet.target);
  const floorY = y(bet.stop);
  const headColor = done ? (outcomeOfHit(bet, walk.hit) === "target" ? "var(--c-up)" : "var(--c-down)") : "var(--c-ink)";
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block h-auto w-full overflow-visible rounded-[10px] bg-canvas"
      role="img"
      aria-label={`Simulated ${bet.symbol} path from ${price(walk.start, bet.tick)}: ${done ? `touched ${outcomeOfHit(bet, walk.hit) === "target" ? "the target" : "the floor"} ${level(walk.hit === "upper" ? walk.upper : walk.lower)}` : "running"}`}
    >
      <line x1={0} x2={plotW} y1={targetY} y2={targetY} stroke="var(--c-up)" strokeWidth={1} strokeDasharray="4 4" />
      <line x1={0} x2={plotW} y1={floorY} y2={floorY} stroke="var(--c-down)" strokeWidth={1} strokeDasharray="4 4" />
      <line x1={0} x2={plotW} y1={y(walk.start)} y2={y(walk.start)} stroke="var(--c-line-2)" strokeWidth={1} />
      <text x={plotW + 8} y={targetY + 4} fontSize={12} fill="var(--c-up)" className="num">
        Target {level(bet.target)}
      </text>
      <text x={plotW + 8} y={floorY + 4} fontSize={12} fill="var(--c-down)" className="num">
        Floor {level(bet.stop)}
      </text>
      <text x={plotW + 8} y={y(walk.start) + 4} fontSize={11} fill="var(--c-ink-3)" className="num">
        Live {price(walk.start, bet.tick)}
      </text>
      <path d={d} fill="none" stroke="var(--c-ink)" strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(0)} cy={y(walk.start)} r={3} fill="var(--c-ink-3)" />
      <circle cx={x(idx)} cy={y(head)} r={done ? 5 : 3.5} fill={headColor} />
    </svg>
  );
}
