/**
 * Settlement reconciliation (PLAN §4.9, §7.6, D14): runs on read (GET /api/me/bets, /balance)
 * and from the 1-minute cron. No long-running worker.
 *
 * Pending bets: signature status, then the Before memo (`before:v1:<betId>`) in the wallet's recent
 * signatures (covers Phantom signAndSend when the client never posted the signature), then
 * blockhash expiry → OPEN or FAILED_OPEN. PENDING_UNKNOWN resolves within ~90 s.
 * Live bets: match the Phoenix position, fill entry/q/subaccount, settle closed positions
 * (idempotent: compare-and-set on status + one `settled` event per (bet, close sig)), and compute
 * the watchdog states (NEAR_*, TRIGGER_STUCK, LIQ_RISK, LONG_OPEN, MARKET_HALTED).
 */
import type { PositionSummary, TraderStateSnapshotResponse } from "@before/phoenix";
import type { ServerDeps } from "../deps";
import type { MarketSnapshot } from "../markets";
import { betMemo, closeMemo, findOwnMemo, type SignatureInfo } from "../chain/rpc";
import { isLive, isPreOpen, LIVE, PRE_OPEN, type BetQuoteRecord, type BetRecord, type BetStatus } from "./model";
import type { BetPatch } from "./store";
import {
  fillFromPosition,
  isBeyondLevel,
  livePositionFacts,
  matchPosition,
  settleFromPosition,
  settlementSig,
  unprotectedReason,
  watchdogStatus,
  WATCHDOG,
} from "./settlement";

export const ACTIVE_STATUSES: readonly BetStatus[] = [...PRE_OPEN, ...LIVE];

export type ReconcileDeps = Pick<ServerDeps, "store" | "rpc" | "trading" | "markets" | "now">;

export interface ReconcileChange {
  betId: string;
  from: BetStatus;
  to: BetStatus;
}

export interface ReconcileReport {
  wallet: string;
  checked: number;
  changes: ReconcileChange[];
  errors: string[];
}

/** Lazily loaded, per-run view of one wallet's chain and Phoenix state (shared with the views). */
export class WalletContext {
  private sigs?: Promise<SignatureInfo[]>;
  private pos?: Promise<PositionSummary[]>;
  private state?: Promise<TraderStateSnapshotResponse | null>;
  private height?: Promise<number>;
  private readonly snaps = new Map<string, Promise<MarketSnapshot>>();

  constructor(
    readonly d: ReconcileDeps,
    readonly wallet: string,
  ) {}

  signatures() {
    return (this.sigs ??= this.d.rpc.getSignaturesForAddress(this.wallet, { limit: 100 }));
  }
  positions() {
    return (this.pos ??= this.d.trading.positions(this.wallet));
  }
  traderState() {
    return (this.state ??= this.d.trading.traderState(this.wallet).catch(() => null));
  }
  blockHeight() {
    return (this.height ??= this.d.rpc.getBlockHeight());
  }
  snapshot(symbol: string) {
    let p = this.snaps.get(symbol);
    if (!p) {
      p = this.d.markets.snapshot(symbol);
      this.snaps.set(symbol, p);
    }
    return p;
  }
  /**
   * Signature carrying this memo, if the wallet sent one recently. Only the wallet's OWN tx counts
   * (fee payer = wallet): anyone can land a tx that references the wallet and carries our memo.
   */
  async findMemo(memo: string): Promise<SignatureInfo | null> {
    return findOwnMemo(this.d.rpc, this.wallet, await this.signatures(), memo);
  }
}

/** Build facts stored with the quote at POST /api/bets (see ./build.ts). */
export interface BuildFacts {
  blockhash: string;
  lastValidBlockHeight: number;
  lot: number;
  feePerSide: number;
  p90Days: number;
  /** Values at bet time for display. */
  getBackIfTarget: number;
  getBackIfTargetAtLeast: number;
  getBackIfStop: number;
  feesAndFunding: number;
  chance: number;
}

export function buildFactsOf(q: BetQuoteRecord | null): Partial<BuildFacts> {
  const b = (q?.params as { build?: Partial<BuildFacts> } | undefined)?.build;
  return b ?? {};
}

class Reconciler {
  readonly report: ReconcileReport;

  /**
   * positionId → betId for every bet of the wallet that already owns a Phoenix position: the fuzzy
   * match never hands one bet's position to another (e.g. a quick canary that settled within
   * 2 minutes of the next bet on the same asset).
   */
  constructor(
    readonly ctx: WalletContext,
    private readonly claims: Map<string, string> = new Map(),
  ) {
    this.report = { wallet: ctx.wallet, checked: 0, changes: [], errors: [] };
  }

  private claimedByOthers(bet: BetRecord): Set<string> {
    const out = new Set<string>();
    for (const [pid, owner] of this.claims) if (owner !== bet.id) out.add(pid);
    return out;
  }

  private match(bet: BetRecord, positions: readonly PositionSummary[]): PositionSummary | null {
    const pos = matchPosition(bet, positions, this.claimedByOthers(bet));
    if (pos) this.claims.set(pos.positionId, bet.id);
    return pos;
  }

  private get d() {
    return this.ctx.d;
  }

  private async transition(bet: BetRecord, patch: BetPatch & { status?: BetStatus }, event?: { type: string; sig?: string | null; payload?: Record<string, unknown> }) {
    const updated = await this.d.store.updateBet(bet.id, patch, [bet.status]);
    if (!updated) return null; // someone else moved it first (compare-and-set)
    if (event) await this.d.store.appendEvent({ betId: bet.id, type: event.type, sig: event.sig ?? null, payload: event.payload ?? null });
    if (patch.status && patch.status !== bet.status) this.report.changes.push({ betId: bet.id, from: bet.status, to: patch.status });
    return updated;
  }

  async run(bets: BetRecord[]) {
    for (const bet of bets) {
      this.report.checked++;
      try {
        if (isPreOpen(bet.status)) await this.pending(bet);
        else if (isLive(bet.status)) await this.live(bet);
      } catch (err) {
        this.report.errors.push(`${bet.id}: ${(err as Error).message}`);
      }
    }
  }

  // ------------------------------------------------------------------ pending

  private async pending(bet: BetRecord) {
    const quote = bet.quoteId ? await this.d.store.getQuote(bet.quoteId) : null;
    const facts = buildFactsOf(quote);
    const events = await this.d.store.listEvents(bet.id);
    const submittedAt = events.filter((e) => e.type === "submitted").at(-1)?.at.getTime() ?? null;
    const now = this.d.now();

    let sig = bet.openSig;
    if (!sig) {
      const found = await this.ctx.findMemo(betMemo(bet.id));
      if (found) {
        sig = found.signature;
        const upd = await this.d.store.updateBet(bet.id, { openSig: sig, submitMode: bet.submitMode ?? "wallet" }, [bet.status]);
        if (!upd) return;
        bet = upd;
        await this.d.store.appendEvent({ betId: bet.id, type: "memo_found", sig, payload: { slot: found.slot } });
      }
    }

    if (sig) {
      const [st] = await this.d.rpc.getSignatureStatuses([sig]);
      if (st && st.err) {
        await this.transition(bet, { status: "FAILED_OPEN" }, { type: "open_failed", sig, payload: { err: toJsonSafe(st.err) } });
        return;
      }
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
        await this.confirmed(bet, sig, facts);
        return;
      }
      // Not seen: wait for the blockhash to expire, then give up after the window. A status that
      // exists (even only "processed") means it is in a block: never FAILED_OPEN on expiry then.
      const since = submittedAt ?? bet.createdAt.getTime();
      if (!st && now - since > WATCHDOG.unknownWindowMs && (await this.expired(facts))) {
        await this.transition(bet, { status: "FAILED_OPEN" }, { type: "expired", sig, payload: { reason: "blockhash expired without landing" } });
      }
      return;
    }

    // Built but never reported, and no memo on chain.
    const age = now - bet.createdAt.getTime();
    const expired = await this.expired(facts);
    if ((expired && age > WATCHDOG.unknownWindowMs) || age > WATCHDOG.unsignedGiveUpMs * 10) {
      await this.transition(bet, { status: "FAILED_OPEN" }, { type: "expired_unsigned", payload: { reason: "never signed or never landed" } });
    }
  }

  private async expired(facts: Partial<BuildFacts>): Promise<boolean> {
    if (typeof facts.lastValidBlockHeight !== "number") return false;
    return (await this.ctx.blockHeight()) > facts.lastValidBlockHeight;
  }

  private async confirmed(bet: BetRecord, sig: string, facts: Partial<BuildFacts>) {
    let pos: PositionSummary | null = null;
    try {
      pos = this.match(bet, await this.ctx.positions());
    } catch (err) {
      this.report.errors.push(`${bet.id}: positions unavailable (${(err as Error).message})`);
    }
    const fill = pos ? fillFromPosition(pos, facts.lot ?? 0) : null;
    const patch: BetPatch = {
      status: "OPEN",
      openSig: sig,
      openedAt: fill?.openedAt ?? new Date(this.d.now()),
      ...(fill
        ? {
            entryPrice: fill.entryPrice,
            subaccountIndex: fill.subaccountIndex,
            phoenixPositionId: fill.phoenixPositionId,
            ...(fill.lots !== null && fill.lots > 0 ? { lots: fill.lots } : {}),
            ...(fill.entryPrice !== null && fill.lots ? { notional: fill.entryPrice * fill.lots * (facts.lot ?? 0) } : {}),
          }
        : {}),
    };
    const updated = await this.transition(bet, patch, { type: "confirmed", sig, payload: fill ? { positionId: fill.phoenixPositionId, entryPrice: fill.entryPrice } : {} });
    if (updated && isLive(updated.status)) await this.live(updated);
  }

  // --------------------------------------------------------------------- live

  private async live(bet: BetRecord) {
    const quote = bet.quoteId ? await this.d.store.getQuote(bet.quoteId) : null;
    const facts = buildFactsOf(quote);
    let events = await this.d.store.listEvents(bet.id);

    // Our cash-out tx: confirm a reported close signature, or find it by memo.
    if (!bet.closeSig) {
      const found = await this.ctx.findMemo(closeMemo(bet.id)).catch(() => null);
      if (found && !found.err) {
        const upd = await this.d.store.updateBet(bet.id, { closeSig: found.signature }, [bet.status]);
        if (upd) bet = upd;
      }
    }
    let ourClose = bet.closeSig !== null && events.some((e) => e.type === "close_confirmed" && e.sig === bet.closeSig);
    if (bet.closeSig && !ourClose) {
      const [st] = await this.d.rpc.getSignatureStatuses([bet.closeSig]);
      if (st && st.err) {
        await this.d.store.appendEvent({ betId: bet.id, type: "close_failed", sig: bet.closeSig, payload: { err: toJsonSafe(st.err) } });
        const upd = await this.d.store.updateBet(bet.id, { closeSig: null }, [bet.status]);
        if (upd) bet = upd;
      } else if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
        await this.d.store.appendEvent({ betId: bet.id, type: "close_confirmed", sig: bet.closeSig });
        ourClose = true;
      } else if (!st && (await this.closeExpired(events))) {
        // Our close never landed and its blockhash is gone: free the bet for a new cash-out.
        await this.d.store.appendEvent({ betId: bet.id, type: "close_expired", sig: bet.closeSig });
        const upd = await this.d.store.updateBet(bet.id, { closeSig: null }, [bet.status]);
        if (upd) bet = upd;
      }
    }

    const pos = this.match(bet, await this.ctx.positions());
    if (!pos) return; // positions API can lag a few seconds behind the chain

    if (bet.phoenixPositionId === null || bet.entryPrice === null) {
      const fill = fillFromPosition(pos, facts.lot ?? 0);
      const upd = await this.d.store.updateBet(
        bet.id,
        {
          phoenixPositionId: fill.phoenixPositionId,
          subaccountIndex: fill.subaccountIndex,
          entryPrice: fill.entryPrice,
          ...(fill.lots ? { lots: fill.lots } : {}),
          ...(bet.openedAt ? {} : { openedAt: fill.openedAt }),
        },
        [bet.status],
      );
      if (upd) bet = upd;
    }

    if (pos.status === "closed") {
      const reason = pos.closeReason ?? "unknown";
      // A plain close while our own cash-out is still in flight (signature not confirmed yet, or a
      // freshly built close the wallet may be sending): wait, so it settles as CASHED_OUT rather
      // than a terminal CLOSED_EXTERNALLY.
      if ((reason === "closed" || reason === "unknown") && !ourClose && (bet.closeSig !== null || !(await this.closeExpired(events)))) return;
      const s = settleFromPosition(bet, pos, ourClose);
      const sig = settlementSig(bet, pos);
      const updated = await this.d.store.updateBet(
        bet.id,
        {
          status: s.status,
          closeReason: s.closeReason,
          returnedNative: s.returnedNative,
          netPnl: s.netPnl,
          fees: s.fees,
          funding: s.funding,
          settledAt: pos.closedAt ? new Date(pos.closedAt) : new Date(this.d.now()),
        },
        [bet.status],
      );
      if (!updated) return;
      await this.d.store.appendEvent({
        betId: bet.id,
        type: "settled",
        sig,
        payload: { status: s.status, closeReason: s.closeReason, netPnl: s.netPnl, returnedNative: s.returnedNative.toString() },
      });
      this.report.changes.push({ betId: bet.id, from: bet.status, to: s.status });
      if (s.alert) await this.alert(bet, s.alert, { positionId: pos.positionId, netPnl: s.netPnl });
      return;
    }

    // Still open: watchdog.
    const snap = await this.ctx.snapshot(bet.symbol);
    const mark = snap.mark.price;
    const beyond = isBeyondLevel(bet, mark);
    const lastEdge = events.filter((e) => e.type === "beyond_level" || e.type === "inside_level").at(-1);
    if (beyond && lastEdge?.type !== "beyond_level") {
      await this.d.store.appendEvent({ betId: bet.id, type: "beyond_level", payload: { mark } });
      events = await this.d.store.listEvents(bet.id);
    } else if (!beyond && lastEdge?.type === "beyond_level") {
      await this.d.store.appendEvent({ betId: bet.id, type: "inside_level", payload: { mark } });
      events = await this.d.store.listEvents(bet.id);
    }
    const edge = events.filter((e) => e.type === "beyond_level" || e.type === "inside_level").at(-1);
    const live = livePositionFacts(await this.ctx.traderState(), bet.subaccountIndex, bet.symbol);
    const unprotected = bet.closeSig === null ? unprotectedReason(live, bet) : null;
    if (unprotected) {
      await this.alert(bet, unprotected === "size_reduced" ? "position_reduced" : "triggers_missing", { reason: unprotected, baseLots: live?.baseLots ?? null, legs: live?.legs ?? null, mark });
    }
    const next = watchdogStatus({
      bet,
      mark,
      now: this.d.now(),
      marketActive: snap.tradable,
      beyondSince: edge?.type === "beyond_level" ? edge.at.getTime() : null,
      liquidationPrice: live?.liquidationPrice ?? null,
      p90Days: typeof facts.p90Days === "number" ? facts.p90Days : null,
      unprotected: unprotected !== null,
    });
    if (next !== bet.status) {
      await this.transition(bet, { status: next }, { type: "status", payload: { from: bet.status, to: next, mark } });
      if (next === "LIQ_RISK") await this.alert(bet, "liq_risk", { mark, liquidationPrice: live?.liquidationPrice ?? null, unprotected });
      if (next === "LIQ_RISK" && beyond) await this.alert(bet, "stop_stuck", { mark });
      if (next === "TRIGGER_STUCK") await this.alert(bet, "trigger_stuck", { mark });
    }
  }

  /**
   * True when no cash-out built for this bet can still land: none was built, or the last one's
   * blockhash expired. Unknown expiry (no height recorded) counts as expired.
   */
  private async closeExpired(events: readonly { type: string; payload: Record<string, unknown> | null }[]): Promise<boolean> {
    const built = events.filter((e) => e.type === "close_built").at(-1);
    const lastValid = built?.payload?.["lastValidBlockHeight"];
    if (typeof lastValid !== "number") return true;
    return (await this.ctx.blockHeight()) > lastValid;
  }

  private async alert(bet: BetRecord, kind: string, detail: Record<string, unknown>) {
    if (await this.d.store.markAlert(bet.id, kind)) {
      await this.d.store.insertIncident({ kind, betId: bet.id, detail: { wallet: bet.wallet, symbol: bet.symbol, ...detail }, at: new Date(this.d.now()) });
      console.warn(`[before] ops alert ${kind} bet ${bet.id}`, detail);
    }
  }
}

function toJsonSafe(v: unknown): unknown {
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) ?? "null");
}

/** Reconciles every non-final bet of one wallet. Never throws for Phoenix/RPC failures: see `errors`. */
export async function reconcileWallet(d: ReconcileDeps, wallet: string, ctx: WalletContext = new WalletContext(d, wallet)): Promise<ReconcileReport> {
  const bets = await d.store.listBets({ wallet, statuses: ACTIVE_STATUSES, includeCanary: true });
  if (bets.length === 0) return { wallet, checked: 0, changes: [], errors: [] };
  const claims = new Map<string, string>();
  for (const b of await d.store.listBets({ wallet, includeCanary: true, includeDemo: true })) {
    if (b.phoenixPositionId) claims.set(b.phoenixPositionId, b.id);
  }
  const r = new Reconciler(ctx, claims);
  if (bets.length > 0) await r.run(bets.reverse()); // oldest first
  return r.report;
}

/** Reconcile-on-read with a per-instance throttle (polling clients hit this every few seconds). */
export async function maybeReconcileWallet(
  d: ReconcileDeps & Pick<ServerDeps, "reconciledAt">,
  wallet: string,
  ctx?: WalletContext,
  minIntervalMs = 4_000,
): Promise<ReconcileReport | null> {
  const last = d.reconciledAt.get(wallet) ?? 0;
  if (d.now() - last < minIntervalMs) return null;
  d.reconciledAt.set(wallet, d.now());
  if (d.reconciledAt.size > 20_000) d.reconciledAt.clear();
  return reconcileWallet(d, wallet, ctx);
}

export interface CronReport {
  wallets: number;
  checked: number;
  changes: ReconcileChange[];
  errors: string[];
  skippedWallets: number;
  durationMs: number;
}

/** The 1-minute job (§7.6): every wallet with a pending or live bet, bounded per run. */
export async function reconcileAll(d: ReconcileDeps, o: { maxWallets?: number; concurrency?: number } = {}): Promise<CronReport> {
  const t0 = d.now();
  const all = await d.store.walletsWithStatuses(ACTIVE_STATUSES);
  const max = o.maxWallets ?? 200;
  const wallets = all.slice(0, max);
  const out: CronReport = { wallets: wallets.length, checked: 0, changes: [], errors: [], skippedWallets: all.length - wallets.length, durationMs: 0 };
  const queue = [...wallets];
  const worker = async () => {
    for (let w = queue.shift(); w !== undefined; w = queue.shift()) {
      try {
        const r = await reconcileWallet(d, w);
        out.checked += r.checked;
        out.changes.push(...r.changes);
        out.errors.push(...r.errors.map((e) => `${w}: ${e}`));
      } catch (err) {
        out.errors.push(`${w}: ${(err as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency ?? 4) }, worker));
  out.durationMs = d.now() - t0;
  return out;
}
