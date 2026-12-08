/**
 * Typed repository over the §7.5 schema. Every function takes plain values and returns typed rows;
 * routes never write SQL. Works on both drivers (Postgres, PGlite).
 *
 * Conventions:
 * - On-chain integers (ticks, lots, native USDC, lamports) are bigint in and out.
 * - `numeric` columns come back as strings (exact); inputs accept number | string.
 * - Demo rows (`is_demo`, written only by the seed script) are excluded from every public query
 *   unless `includeDemo: true` is passed, and are always flagged in the result.
 * - Time-dependent queries take `now` so callers (and tests) control the clock.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { fromTicks, nativeToUsdc } from "@before/core";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lt, lte, not, sql, type SQL } from "drizzle-orm";
import { truncateWallet, bucketStake } from "./privacy";
import {
  alertsSent,
  betEvents,
  bets,
  builderFees,
  events,
  markets,
  opsIncidents,
  quotes,
  shares,
  traderAccounts,
  users,
  type BetStatus,
} from "./schema";
import {
  ACTIVE_STATUSES,
  CONFIRMED_STATUSES,
  LIVE_STATUSES,
  NORTH_STAR_STATUSES,
  SETTLED_STATUSES,
  isLiveStatus,
  isSettledStatus,
  isTerminalStatus,
} from "./status";
import type { Db } from "./types";

// ------------------------------------------------------------------ row types

export type UserRow = typeof users.$inferSelect;
export type TraderAccountRow = typeof traderAccounts.$inferSelect;
export type MarketRow = typeof markets.$inferSelect;
export type QuoteRow = typeof quotes.$inferSelect;
export type BetRow = typeof bets.$inferSelect;
export type BetEventRow = typeof betEvents.$inferSelect;
export type ShareRow = typeof shares.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type OpsIncidentRow = typeof opsIncidents.$inferSelect;
export type BuilderFeeRow = typeof builderFees.$inferSelect;
export type BetDirection = BetRow["direction"];

type Numeric = number | string;
const num = (v: Numeric | null | undefined): string | null | undefined =>
  v === undefined ? undefined : v === null ? null : typeof v === "number" ? String(v) : v;

export class BetNotFoundError extends Error {
  constructor(readonly betId: string) {
    super(`Bet ${betId} not found`);
    this.name = "BetNotFoundError";
  }
}

/** §12 analytics events (MVP). The events table accepts any name; these are the ones the funnel reads. */
export const EVENT_NAMES = [
  "visit",
  "geo_result",
  "sim_quote",
  "sim_bet",
  "connect",
  "attest_signed",
  "onboard_start",
  "onboard_done",
  "funding_needed",
  "swap_link_clicked",
  "quote",
  "bet_build",
  "bet_signed",
  "bet_confirmed",
  "bet_failed",
  "cashout",
  "settled",
  "withdraw",
  "share_created",
  "share_opened",
  "share_taken",
  "support_clicked",
] as const;
export type AnalyticsEventName = (typeof EVENT_NAMES)[number];

/** §12 funnel: visit → connect → attest → onboard → quote → signed → confirmed → settled. */
export const FUNNEL = ["visit", "connect", "attest_signed", "onboard_done", "quote", "bet_signed", "bet_confirmed", "settled"] as const;

/** Share/bet code alphabet: no 0/1/i/l/o, lower case, URL safe. */
const CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export function newBetCode(length = 8): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  return out;
}

export const newQuoteId = (): string => `q_${randomUUID()}`;

function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err; e; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

const demoFilter = (includeDemo: boolean | undefined): SQL | undefined => (includeDemo ? undefined : eq(bets.isDemo, false));

// ------------------------------------------------------------------ inputs

export type NewQuoteInput = Omit<typeof quotes.$inferInsert, "id" | "createdAt"> & { id?: string; createdAt?: Date };

export interface NewBetInput {
  /** Defaults to a random uuid. */
  id?: string;
  code?: string;
  wallet: string;
  symbol: string;
  direction: BetDirection;
  upperTicks: bigint;
  lowerTicks: bigint;
  /** USD per tick at bet time (from market params), so ticks convert to prices. */
  tickUsd: Numeric;
  stakeNative: bigint;
  lots: bigint;
  /** Chance at entry (0..1), from the quote. */
  pEntry: number | null;
  notional?: number | null;
  entryPrice?: Numeric | null;
  quoteId?: string | null;
  openSig?: string | null;
  submitMode?: "server" | "wallet" | null;
  subaccountIndex?: number | null;
  phoenixPositionId?: string | null;
  builderFeeEst?: Numeric | null;
  setupRentLamports?: bigint | null;
  isCanary?: boolean;
  /** Seed script only. */
  isDemo?: boolean;
  status?: BetStatus;
  closeReason?: string | null;
  closeSig?: string | null;
  returnedNative?: bigint | null;
  netPnl?: Numeric | null;
  fees?: Numeric | null;
  funding?: Numeric | null;
  openedAt?: Date | null;
  settledAt?: Date | null;
  createdAt?: Date;
  /** Append a "created" bet_event in the same transaction. Default true. */
  recordCreatedEvent?: boolean;
}

/** Fields a status update may also set (fill details, settlement numbers). */
export interface BetPatch {
  lots?: bigint;
  entryPrice?: Numeric | null;
  notional?: number | null;
  openSig?: string | null;
  submitMode?: "server" | "wallet" | null;
  subaccountIndex?: number | null;
  phoenixPositionId?: string | null;
  closeReason?: string | null;
  closeSig?: string | null;
  returnedNative?: bigint | null;
  netPnl?: Numeric | null;
  fees?: Numeric | null;
  funding?: Numeric | null;
  builderFeeEst?: Numeric | null;
  setupRentLamports?: bigint | null;
  openedAt?: Date | null;
  settledAt?: Date | null;
}

/** Column-shaped patch for `patchBet` (numeric columns as strings, on-chain integers as bigint). */
export type BetRowPatch = Partial<Omit<typeof bets.$inferInsert, "id" | "code">>;

export interface StatusUpdate {
  status: BetStatus;
  patch?: BetPatch;
  /** Compare-and-set: only apply when the current status is one of these. */
  from?: readonly BetStatus[];
  /** Allow leaving a terminal state (operator correction). */
  force?: boolean;
  /** bet_events.type; default "status" when the status changes, else "update". */
  eventType?: string;
  payload?: Record<string, unknown>;
  /** Signature for the event (default: a close/open signature newly set by this patch). */
  sig?: string | null;
  at?: Date;
}

export interface StatusUpdateResult {
  bet: BetRow;
  changed: boolean;
  /** Why nothing changed. */
  reason?: "from_mismatch" | "terminal" | "duplicate";
  event: BetEventRow | null;
}

export type BetScope = "live" | "settled" | "active" | "confirmed" | "all";

export interface ListBetsOptions {
  scope?: BetScope;
  statuses?: readonly BetStatus[];
  limit?: number;
  includeDemo?: boolean;
}

/** Public, privacy-safe feed row (§11.2): truncated wallet, bucketed stake. Matches FeedItem. */
export interface FeedRow {
  code: string;
  symbol: string;
  direction: BetDirection;
  upper: number;
  lower: number;
  chanceAtEntry: number;
  stakeBucket: string;
  wallet: string;
  status: BetStatus;
  isCanary: boolean;
  isDemo: boolean;
  openedAt: string;
}

/** /proof row: every confirmed bet with its signatures. Matches ProofBet minus explorer URLs. */
export interface ProofRow {
  code: string;
  symbol: string;
  direction: BetDirection;
  upper: number;
  lower: number;
  stake: number;
  chanceAtEntry: number | null;
  status: BetStatus;
  isCanary: boolean;
  isDemo: boolean;
  wallet: string;
  openSig: string | null;
  closeSig: string | null;
  returned: number | null;
  openedAt: string | null;
  settledAt: string | null;
}

export interface ProofCounts {
  total: number;
  open: number;
  won: number;
  lostStop: number;
  cashedOut: number;
  liquidated: number;
  canary: number;
  /** Distinct wallets with a confirmed, non-canary bet (§12). */
  distinctWallets: number;
  /** North star (§1.7): distinct wallets with ≥ 1 WON, LOST_STOP or CASHED_OUT bet. */
  distinctSettledWallets: number;
}

export interface Stats extends ProofCounts {
  /** Confirmed bets excluding canary (§12 "real bets"). */
  realBets: number;
  /** WON + LOST_STOP + CASHED_OUT, canary included (labelled on /proof). */
  settledBets: number;
  byStatus: Partial<Record<BetStatus, number>>;
  /** Sum of entry notional of confirmed bets, USD. */
  notionalUsd: number;
  /** Sum of per-bet builder fee estimates, USD. */
  builderFeesEstUsd: number;
  /** From builder_fees (claimed/observed), USD. */
  builderFeesDirectUsd: number;
  builderFeesPendingUsd: number;
  /** Event counts for the §12 funnel steps. */
  funnel: Record<(typeof FUNNEL)[number], number>;
  includesDemo: boolean;
}

// ------------------------------------------------------------------ helpers

function priceOf(ticks: bigint, tickUsd: string | null): number {
  return tickUsd === null ? Number.NaN : fromTicks(Number(ticks), Number(tickUsd));
}

function scopeStatuses(scope: BetScope | undefined): readonly BetStatus[] | undefined {
  switch (scope) {
    case "live":
      return LIVE_STATUSES;
    case "settled":
      return SETTLED_STATUSES;
    case "active":
      return ACTIVE_STATUSES;
    case "confirmed":
      return CONFIRMED_STATUSES;
    default:
      return undefined;
  }
}

function samePatchValue(cur: unknown, next: unknown): boolean {
  if (next instanceof Date) return cur instanceof Date && cur.getTime() === next.getTime();
  if (typeof next === "number" && typeof cur === "string") return Number(cur) === next;
  return cur === next;
}

function normalisePatch(p: BetPatch): Partial<typeof bets.$inferInsert> {
  const out: Partial<typeof bets.$inferInsert> = {};
  for (const [k, v] of Object.entries(p) as [keyof BetPatch, unknown][]) {
    if (v === undefined) continue;
    (out as Record<string, unknown>)[k] = ["entryPrice", "netPnl", "fees", "funding", "builderFeeEst"].includes(k)
      ? num(v as Numeric | null)
      : v;
  }
  return out;
}

// ------------------------------------------------------------------ repository

export function createRepository(db: Db) {
  // ---------------------------------------------------------------- users & accounts

  async function upsertUser(input: typeof users.$inferInsert): Promise<UserRow> {
    const { wallet, ...rest } = input;
    const set = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    const [row] =
      Object.keys(set).length > 0
        ? await db.insert(users).values(input).onConflictDoUpdate({ target: users.wallet, set }).returning()
        : await db
            .insert(users)
            .values(input)
            .onConflictDoUpdate({ target: users.wallet, set: { wallet } })
            .returning();
    return row!;
  }

  async function getUser(wallet: string): Promise<UserRow | null> {
    const [row] = await db.select().from(users).where(eq(users.wallet, wallet)).limit(1);
    return row ?? null;
  }

  /** F1: store the signed attestation `{wallet, sig, ip_country, attest_version, at}`. */
  function recordAttestation(input: { wallet: string; version: string; sig: string; message?: string | null; ipCountry: string | null; at?: Date }) {
    return upsertUser({
      wallet: input.wallet,
      attestedAt: input.at ?? new Date(),
      attestVersion: input.version,
      attestSig: input.sig,
      ...(input.message !== undefined ? { attestMessage: input.message } : {}),
      ipCountry: input.ipCountry,
    });
  }

  function setHideFromFeed(wallet: string, hide: boolean) {
    return upsertUser({ wallet, hideFromFeed: hide });
  }

  async function upsertTraderAccount(input: typeof traderAccounts.$inferInsert): Promise<TraderAccountRow> {
    await upsertUser({ wallet: input.wallet });
    const { wallet: _w, ...set } = input;
    const [row] = await db
      .insert(traderAccounts)
      .values(input)
      .onConflictDoUpdate({ target: traderAccounts.wallet, set: { ...set, at: input.at ?? new Date() } })
      .returning();
    return row!;
  }

  async function getTraderAccount(wallet: string): Promise<TraderAccountRow | null> {
    const [row] = await db.select().from(traderAccounts).where(eq(traderAccounts.wallet, wallet)).limit(1);
    return row ?? null;
  }

  // ---------------------------------------------------------------- markets

  async function upsertMarket(input: Omit<typeof markets.$inferInsert, "tickUsd" | "lotSize"> & { tickUsd: Numeric; lotSize: Numeric }) {
    const values = { ...input, tickUsd: String(input.tickUsd), lotSize: String(input.lotSize), updatedAt: input.updatedAt ?? new Date() };
    const { symbol: _s, ...set } = values;
    const [row] = await db.insert(markets).values(values).onConflictDoUpdate({ target: markets.symbol, set }).returning();
    return row!;
  }

  async function getMarket(symbol: string): Promise<MarketRow | null> {
    const [row] = await db.select().from(markets).where(eq(markets.symbol, symbol)).limit(1);
    return row ?? null;
  }

  // ---------------------------------------------------------------- quotes (TTL)

  async function createQuote(input: NewQuoteInput): Promise<QuoteRow> {
    const [row] = await db
      .insert(quotes)
      .values({ ...input, id: input.id ?? newQuoteId(), createdAt: input.createdAt ?? new Date() })
      .returning();
    return row!;
  }

  /** Inserts or replaces a quote by id (bet-time quote records may reuse the /api/quote id). */
  async function upsertQuote(input: NewQuoteInput & { id: string }): Promise<QuoteRow> {
    const values = { ...input, createdAt: input.createdAt ?? new Date() };
    const { id: _id, ...set } = values;
    const [row] = await db.insert(quotes).values(values).onConflictDoUpdate({ target: quotes.id, set }).returning();
    return row!;
  }

  /** A quote regardless of expiry (the numbers a bet was built from). */
  async function getQuoteRecord(id: string): Promise<QuoteRow | null> {
    const [row] = await db.select().from(quotes).where(eq(quotes.id, id)).limit(1);
    return row ?? null;
  }

  /** The quote, or null when unknown or expired at `now`. */
  async function getQuote(id: string, now: Date = new Date()): Promise<QuoteRow | null> {
    const [row] = await db
      .select()
      .from(quotes)
      .where(and(eq(quotes.id, id), gt(quotes.expiresAt, now)))
      .limit(1);
    return row ?? null;
  }

  /** Single use: deletes and returns a live quote (null when unknown, expired or already taken). */
  async function takeQuote(id: string, now: Date = new Date()): Promise<QuoteRow | null> {
    const [row] = await db
      .delete(quotes)
      .where(and(eq(quotes.id, id), gt(quotes.expiresAt, now)))
      .returning();
    return row ?? null;
  }

  /**
   * Deletes quotes that expired before `now − graceMs`. Quotes a bet points at (bets.quote_id) are
   * kept: they are the record of what the user was shown. Returns how many were deleted.
   */
  async function purgeExpiredQuotes(now: Date = new Date(), graceMs = 0): Promise<number> {
    const cutoff = new Date(now.getTime() - graceMs);
    const rows = await db
      .delete(quotes)
      .where(and(lt(quotes.expiresAt, cutoff), sql`not exists (select 1 from ${bets} where ${bets.quoteId} = ${quotes.id})`))
      .returning({ id: quotes.id });
    return rows.length;
  }

  // ---------------------------------------------------------------- bets

  async function createBet(input: NewBetInput): Promise<BetRow> {
    const { recordCreatedEvent = true, createdAt, id, ...fields } = input;
    const status = input.status ?? "QUOTED";
    for (let attempt = 0; ; attempt++) {
      const code = input.code ?? newBetCode();
      try {
        return await db.transaction(async (tx) => {
          const [bet] = await tx
            .insert(bets)
            .values({
              ...fields,
              ...(id ? { id } : {}),
              code,
              status,
              tickUsd: String(input.tickUsd),
              entryPrice: num(input.entryPrice),
              builderFeeEst: num(input.builderFeeEst),
              netPnl: num(input.netPnl),
              fees: num(input.fees),
              funding: num(input.funding),
              ...(createdAt ? { createdAt } : {}),
            })
            .returning();
          if (recordCreatedEvent) {
            await tx.insert(betEvents).values({
              betId: bet!.id,
              type: "created",
              payload: { status, quoteId: input.quoteId ?? null },
              sig: input.openSig ?? null,
              at: createdAt ?? new Date(),
            });
          }
          return bet!;
        });
      } catch (err) {
        if (input.code === undefined && attempt < 4 && isUniqueViolation(err)) continue;
        throw err;
      }
    }
  }

  async function getBet(id: string): Promise<BetRow | null> {
    const [row] = await db.select().from(bets).where(eq(bets.id, id)).limit(1);
    return row ?? null;
  }

  async function getBetByCode(code: string): Promise<BetRow | null> {
    const [row] = await db.select().from(bets).where(eq(bets.code, code)).limit(1);
    return row ?? null;
  }

  async function getBetByOpenSig(sig: string): Promise<BetRow | null> {
    const [row] = await db.select().from(bets).where(eq(bets.openSig, sig)).limit(1);
    return row ?? null;
  }

  /**
   * Moves a bet to `status` (§4.9) and appends a bet_event, atomically.
   * Idempotent: repeating the same status + patch (e.g. the cron seeing the same close signature
   * twice, §7.6 dedupe on (bet_id, close_sig)) changes nothing and writes no event.
   * Terminal states are sticky unless `force`. Entering a settled state stamps settled_at; entering a
   * live or settled state stamps opened_at if it is still empty.
   */
  async function updateBetStatus(betId: string, u: StatusUpdate): Promise<StatusUpdateResult> {
    return db.transaction(async (tx) => {
      const [cur] = await tx.select().from(bets).where(eq(bets.id, betId)).for("update").limit(1);
      if (!cur) throw new BetNotFoundError(betId);
      if (u.from && !u.from.includes(cur.status)) return { bet: cur, changed: false, reason: "from_mismatch", event: null };
      if (isTerminalStatus(cur.status) && u.status !== cur.status && !u.force) {
        return { bet: cur, changed: false, reason: "terminal", event: null };
      }
      const patch = normalisePatch(u.patch ?? {});
      const statusChanged = u.status !== cur.status;
      const patchChanged = Object.entries(patch).some(([k, v]) => !samePatchValue(cur[k as keyof BetRow], v));
      if (!statusChanged && !patchChanged) return { bet: cur, changed: false, reason: "duplicate", event: null };

      const at = u.at ?? new Date();
      const set: Partial<typeof bets.$inferInsert> = { ...patch, status: u.status };
      if (statusChanged && isSettledStatus(u.status) && patch.settledAt === undefined && cur.settledAt === null) set.settledAt = at;
      if (
        statusChanged &&
        (isLiveStatus(u.status) || isSettledStatus(u.status)) &&
        patch.openedAt === undefined &&
        cur.openedAt === null
      ) {
        set.openedAt = at;
      }
      const [bet] = await tx.update(bets).set(set).where(eq(bets.id, betId)).returning();
      const [event] = await tx
        .insert(betEvents)
        .values({
          betId,
          type: u.eventType ?? (statusChanged ? "status" : "update"),
          payload: { from: cur.status, to: u.status, ...(u.payload ?? {}) },
          // Only a signature this update introduces (or an explicit one), so repeating an old
          // signature in a later patch can never collide with the (bet, type, sig) dedupe index.
          sig:
            u.sig ??
            (patch.closeSig && patch.closeSig !== cur.closeSig ? patch.closeSig : null) ??
            (patch.openSig && patch.openSig !== cur.openSig ? patch.openSig : null),
          at,
        })
        .onConflictDoNothing()
        .returning();
      return { bet: bet!, changed: true, event: event ?? null };
    });
  }

  /**
   * Low-level compare-and-set patch: applies `patch` (status included) only when the current status
   * is in `expect` (if given). No event, no stamps; returns the updated row or null (missing bet or
   * status mismatch). `updateBetStatus` is the higher-level, event-writing variant.
   */
  async function patchBet(id: string, patch: BetRowPatch, expect?: readonly BetStatus[]): Promise<BetRow | null> {
    const set = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && k !== "id" && k !== "code")) as BetRowPatch;
    if (Object.keys(set).length === 0) {
      const cur = await getBet(id);
      return cur && (!expect || expect.includes(cur.status)) ? cur : null;
    }
    const [row] = await db
      .update(bets)
      .set(set)
      .where(and(eq(bets.id, id), expect ? inArray(bets.status, [...expect]) : undefined))
      .returning();
    return row ?? null;
  }

  /** General bet query, newest first (created_at). Canary included, demo excluded by default. */
  function listBets(q: {
    statuses?: readonly BetStatus[];
    wallet?: string;
    symbol?: string;
    includeCanary?: boolean;
    includeDemo?: boolean;
    /** Only bets confirmed on chain (opened_at set). */
    onChainOnly?: boolean;
    limit?: number;
  } = {}): Promise<BetRow[]> {
    return db
      .select()
      .from(bets)
      .where(
        and(
          q.statuses ? inArray(bets.status, [...q.statuses]) : undefined,
          q.wallet ? eq(bets.wallet, q.wallet) : undefined,
          q.symbol ? eq(bets.symbol, q.symbol) : undefined,
          q.includeCanary === false ? eq(bets.isCanary, false) : undefined,
          demoFilter(q.includeDemo),
          q.onChainOnly ? isNotNull(bets.openedAt) : undefined,
        ),
      )
      .orderBy(desc(bets.createdAt), desc(bets.id))
      .limit(q.limit ?? 1000);
  }

  /** Distinct wallets owning a (non-demo) bet in one of `statuses`. */
  async function walletsWithStatuses(statuses: readonly BetStatus[], opts: { includeDemo?: boolean } = {}): Promise<string[]> {
    if (statuses.length === 0) return [];
    const rows = await db
      .selectDistinct({ wallet: bets.wallet })
      .from(bets)
      .where(and(inArray(bets.status, [...statuses]), demoFilter(opts.includeDemo)));
    return rows.map((r) => r.wallet);
  }

  /** Appends an event; false when (bet, type, sig) was already recorded. */
  async function addBetEvent(input: { betId: string; type: string; payload?: unknown; sig?: string | null; at?: Date }) {
    const rows = await db
      .insert(betEvents)
      .values({ betId: input.betId, type: input.type, payload: input.payload ?? null, sig: input.sig ?? null, at: input.at ?? new Date() })
      .onConflictDoNothing()
      .returning({ id: betEvents.id });
    return rows.length > 0;
  }

  function listBetEvents(betId: string): Promise<BetEventRow[]> {
    return db.select().from(betEvents).where(eq(betEvents.betId, betId)).orderBy(asc(betEvents.at), asc(betEvents.id));
  }

  /** My Bets (F7): newest first. */
  function listBetsByWallet(wallet: string, opts: ListBetsOptions = {}): Promise<BetRow[]> {
    const statuses = opts.statuses ?? scopeStatuses(opts.scope);
    return db
      .select()
      .from(bets)
      .where(and(eq(bets.wallet, wallet), statuses ? inArray(bets.status, [...statuses]) : undefined, demoFilter(opts.includeDemo)))
      .orderBy(desc(sql`coalesce(${bets.openedAt}, ${bets.createdAt})`))
      .limit(opts.limit ?? 100);
  }

  /** Bets the cron must reconcile (§7.6): pending signatures and live positions, oldest first. */
  function listActiveBets(opts: { limit?: number; includeDemo?: boolean } = {}): Promise<BetRow[]> {
    return db
      .select()
      .from(bets)
      .where(and(inArray(bets.status, [...ACTIVE_STATUSES]), demoFilter(opts.includeDemo)))
      .orderBy(asc(bets.createdAt))
      .limit(opts.limit ?? 500);
  }

  /** Wallets with ≥ 1 active bet (one positions read per wallet, §7.6). */
  function listActiveWallets(opts: { includeDemo?: boolean } = {}): Promise<string[]> {
    return walletsWithStatuses(ACTIVE_STATUSES, opts);
  }

  /** MVP one open bet per asset per wallet (D6): the active bet on `symbol`, if any. */
  async function findActiveBet(wallet: string, symbol: string): Promise<BetRow | null> {
    const [row] = await db
      .select()
      .from(bets)
      .where(and(eq(bets.wallet, wallet), eq(bets.symbol, symbol), inArray(bets.status, [...ACTIVE_STATUSES])))
      .limit(1);
    return row ?? null;
  }

  // ---------------------------------------------------------------- feed / proof / stats

  const tickExpr = sql<string | null>`coalesce(${bets.tickUsd}, ${markets.tickUsd})`;

  /**
   * Public real-bet strip (§5.2 F0, §11.2): confirmed bets opened at least `delaySeconds` ago,
   * wallets that opted out (users.hide_from_feed) removed, stakes bucketed, wallets truncated.
   */
  async function listFeed(opts: { now?: Date; delaySeconds?: number; limit?: number; includeDemo?: boolean } = {}): Promise<FeedRow[]> {
    const now = opts.now ?? new Date();
    const cutoff = new Date(now.getTime() - (opts.delaySeconds ?? 10) * 1000);
    const rows = await db
      .select({ bet: bets, tickUsd: tickExpr })
      .from(bets)
      .leftJoin(users, eq(users.wallet, bets.wallet))
      .leftJoin(markets, eq(markets.symbol, bets.symbol))
      .where(
        and(
          inArray(bets.status, [...CONFIRMED_STATUSES]),
          isNotNull(bets.openedAt),
          lte(bets.openedAt, cutoff),
          not(sql`coalesce(${users.hideFromFeed}, false)`),
          isNotNull(tickExpr),
          demoFilter(opts.includeDemo),
        ),
      )
      .orderBy(desc(bets.openedAt))
      .limit(opts.limit ?? 20);
    return rows.map(({ bet, tickUsd }) => ({
      code: bet.code,
      symbol: bet.symbol,
      direction: bet.direction,
      upper: priceOf(bet.upperTicks, tickUsd),
      lower: priceOf(bet.lowerTicks, tickUsd),
      chanceAtEntry: bet.pEntry ?? 0,
      stakeBucket: bucketStake(nativeToUsdc(bet.stakeNative)),
      wallet: truncateWallet(bet.wallet),
      status: bet.status,
      isCanary: bet.isCanary,
      isDemo: bet.isDemo,
      openedAt: bet.openedAt!.toISOString(),
    }));
  }

  /** /proof: every confirmed bet, newest first, canary flagged. Demo rows only when asked. */
  async function listProof(opts: { limit?: number; includeDemo?: boolean } = {}): Promise<ProofRow[]> {
    const rows = await db
      .select({ bet: bets, tickUsd: tickExpr })
      .from(bets)
      .leftJoin(markets, eq(markets.symbol, bets.symbol))
      .where(and(inArray(bets.status, [...CONFIRMED_STATUSES]), demoFilter(opts.includeDemo)))
      .orderBy(desc(sql`coalesce(${bets.openedAt}, ${bets.createdAt})`))
      .limit(opts.limit ?? 500);
    return rows.map(({ bet, tickUsd }) => ({
      code: bet.code,
      symbol: bet.symbol,
      direction: bet.direction,
      upper: priceOf(bet.upperTicks, tickUsd),
      lower: priceOf(bet.lowerTicks, tickUsd),
      stake: nativeToUsdc(bet.stakeNative),
      chanceAtEntry: bet.pEntry,
      status: bet.status,
      isCanary: bet.isCanary,
      isDemo: bet.isDemo,
      wallet: truncateWallet(bet.wallet),
      openSig: bet.openSig,
      closeSig: bet.closeSig,
      returned: bet.returnedNative === null ? null : nativeToUsdc(bet.returnedNative),
      openedAt: bet.openedAt?.toISOString() ?? null,
      settledAt: bet.settledAt?.toISOString() ?? null,
    }));
  }

  const inStatuses = (list: readonly BetStatus[]) => inArray(bets.status, [...list]);
  const countWhere = (cond: SQL) => sql<number>`count(*) filter (where ${cond})`.mapWith(Number);

  async function proofCounts(opts: { includeDemo?: boolean } = {}): Promise<ProofCounts> {
    const [r] = await db
      .select({
        total: countWhere(inStatuses(CONFIRMED_STATUSES)),
        open: countWhere(inStatuses(LIVE_STATUSES)),
        won: countWhere(eq(bets.status, "WON")),
        lostStop: countWhere(eq(bets.status, "LOST_STOP")),
        cashedOut: countWhere(eq(bets.status, "CASHED_OUT")),
        liquidated: countWhere(eq(bets.status, "LOST_LIQUIDATED")),
        canary: countWhere(and(eq(bets.isCanary, true), inStatuses(CONFIRMED_STATUSES))!),
        distinctWallets: sql<number>`count(distinct ${bets.wallet}) filter (where ${and(
          inStatuses(CONFIRMED_STATUSES),
          eq(bets.isCanary, false),
        )})`.mapWith(Number),
        distinctSettledWallets: sql<number>`count(distinct ${bets.wallet}) filter (where ${inStatuses(NORTH_STAR_STATUSES)})`.mapWith(
          Number,
        ),
      })
      .from(bets)
      .where(demoFilter(opts.includeDemo));
    return r!;
  }

  /** §12 submission metrics plus funnel counts. */
  async function stats(opts: { includeDemo?: boolean; since?: Date } = {}): Promise<Stats> {
    const counts = await proofCounts(opts);
    const [agg] = await db
      .select({
        realBets: countWhere(and(inStatuses(CONFIRMED_STATUSES), eq(bets.isCanary, false))!),
        settledBets: countWhere(inStatuses(NORTH_STAR_STATUSES)),
        notionalUsd: sql<number>`coalesce(sum(${bets.notional}) filter (where ${inStatuses(CONFIRMED_STATUSES)}), 0)`.mapWith(Number),
        builderFeesEstUsd: sql<number>`coalesce(sum(${bets.builderFeeEst}) filter (where ${inStatuses(CONFIRMED_STATUSES)}), 0)`.mapWith(
          Number,
        ),
      })
      .from(bets)
      .where(demoFilter(opts.includeDemo));
    const byStatusRows = await db
      .select({ status: bets.status, n: sql<number>`count(*)`.mapWith(Number) })
      .from(bets)
      .where(demoFilter(opts.includeDemo))
      .groupBy(bets.status);
    const [fees] = await db
      .select({
        direct: sql<number>`coalesce(sum(${builderFees.directUsdc}), 0)`.mapWith(Number),
        pending: sql<number>`coalesce(sum(${builderFees.pendingUsdc}), 0)`.mapWith(Number),
      })
      .from(builderFees);
    const eventCounts = await countEvents({ names: FUNNEL, ...(opts.since ? { since: opts.since } : {}) });
    const funnel = Object.fromEntries(FUNNEL.map((n) => [n, eventCounts[n] ?? 0])) as Stats["funnel"];
    return {
      ...counts,
      realBets: agg!.realBets,
      settledBets: agg!.settledBets,
      byStatus: Object.fromEntries(byStatusRows.map((r) => [r.status, r.n])),
      notionalUsd: agg!.notionalUsd,
      builderFeesEstUsd: agg!.builderFeesEstUsd,
      builderFeesDirectUsd: fees!.direct,
      builderFeesPendingUsd: fees!.pending,
      funnel,
      includesDemo: opts.includeDemo ?? false,
    };
  }

  // ---------------------------------------------------------------- shares (P1)

  /** Idempotent: one share per bet, code = the bet's code (`/b/{code}`). */
  async function createShare(betId: string): Promise<ShareRow> {
    const bet = await getBet(betId);
    if (!bet) throw new BetNotFoundError(betId);
    await db.insert(shares).values({ code: bet.code, betId, wallet: bet.wallet }).onConflictDoNothing();
    const [row] = await db.select().from(shares).where(eq(shares.betId, betId)).limit(1);
    return row!;
  }

  async function getShare(code: string): Promise<{ share: ShareRow; bet: BetRow } | null> {
    const [row] = await db.select({ share: shares, bet: bets }).from(shares).innerJoin(bets, eq(bets.id, shares.betId)).where(eq(shares.code, code)).limit(1);
    return row ?? null;
  }

  async function bumpShare(code: string, field: "opens" | "takes"): Promise<ShareRow | null> {
    const col = field === "opens" ? shares.opens : shares.takes;
    const [row] = await db
      .update(shares)
      .set({ [field]: sql`${col} + 1` })
      .where(eq(shares.code, code))
      .returning();
    return row ?? null;
  }

  // ---------------------------------------------------------------- analytics events (§12)

  async function recordEvent(input: { name: string; wallet?: string | null; session?: string | null; props?: unknown; at?: Date }) {
    const [row] = await db
      .insert(events)
      .values({ name: input.name, wallet: input.wallet ?? null, session: input.session ?? null, props: input.props ?? null, at: input.at ?? new Date() })
      .returning();
    return row!;
  }

  /** Bulk insert (POST /api/events batches). Returns how many rows were written. */
  async function recordEvents(list: readonly { name: string; wallet?: string | null; session?: string | null; props?: unknown; at?: Date }[]) {
    if (list.length === 0) return 0;
    const rows = await db
      .insert(events)
      .values(list.map((e) => ({ name: e.name, wallet: e.wallet ?? null, session: e.session ?? null, props: e.props ?? null, at: e.at ?? new Date() })))
      .returning({ id: events.id });
    return rows.length;
  }

  async function countEvents(opts: { names?: readonly string[]; since?: Date } = {}): Promise<Record<string, number>> {
    const rows = await db
      .select({ name: events.name, n: sql<number>`count(*)`.mapWith(Number) })
      .from(events)
      .where(and(opts.names ? inArray(events.name, [...opts.names]) : undefined, opts.since ? gte(events.at, opts.since) : undefined))
      .groupBy(events.name);
    return Object.fromEntries(rows.map((r) => [r.name, r.n]));
  }

  // ---------------------------------------------------------------- alerts dedupe

  /** Claims (bet, kind): true for the first caller only, so each alert is sent once. */
  async function markAlertSent(betId: string, kind: string, at: Date = new Date()): Promise<boolean> {
    const rows = await db.insert(alertsSent).values({ betId, kind, at }).onConflictDoNothing().returning({ kind: alertsSent.kind });
    return rows.length > 0;
  }

  async function wasAlertSent(betId: string, kind: string): Promise<boolean> {
    const rows = await db
      .select({ kind: alertsSent.kind })
      .from(alertsSent)
      .where(and(eq(alertsSent.betId, betId), eq(alertsSent.kind, kind)))
      .limit(1);
    return rows.length > 0;
  }

  // ---------------------------------------------------------------- ops

  async function recordIncident(input: { kind: string; betId?: string | null; detail?: unknown; at?: Date }) {
    const [row] = await db
      .insert(opsIncidents)
      .values({ kind: input.kind, betId: input.betId ?? null, detail: input.detail ?? null, at: input.at ?? new Date() })
      .returning();
    return row!;
  }

  function listIncidents(opts: { limit?: number; kind?: string } = {}): Promise<OpsIncidentRow[]> {
    return db
      .select()
      .from(opsIncidents)
      .where(opts.kind ? eq(opsIncidents.kind, opts.kind) : undefined)
      .orderBy(desc(opsIncidents.at), desc(opsIncidents.id))
      .limit(opts.limit ?? 100);
  }

  /** Daily builder-fee summary (§7.6 ops). `day` is YYYY-MM-DD (UTC). */
  async function upsertBuilderFeeDay(input: { day: string; directUsdc?: Numeric | null; pendingUsdc?: Numeric | null; claimedSig?: string | null }) {
    const values = {
      day: input.day,
      directUsdc: num(input.directUsdc) ?? null,
      pendingUsdc: num(input.pendingUsdc) ?? null,
      claimedSig: input.claimedSig ?? null,
    };
    const set = Object.fromEntries(
      Object.entries({ directUsdc: num(input.directUsdc), pendingUsdc: num(input.pendingUsdc), claimedSig: input.claimedSig }).filter(
        ([, v]) => v !== undefined,
      ),
    );
    const [row] =
      Object.keys(set).length > 0
        ? await db.insert(builderFees).values(values).onConflictDoUpdate({ target: builderFees.day, set }).returning()
        : await db.insert(builderFees).values(values).onConflictDoNothing().returning();
    return row ?? (await db.select().from(builderFees).where(eq(builderFees.day, input.day)))[0]!;
  }

  return {
    db,
    // users & accounts
    upsertUser,
    getUser,
    recordAttestation,
    setHideFromFeed,
    upsertTraderAccount,
    getTraderAccount,
    // markets
    upsertMarket,
    getMarket,
    // quotes
    createQuote,
    upsertQuote,
    getQuote,
    getQuoteRecord,
    takeQuote,
    purgeExpiredQuotes,
    // bets
    createBet,
    getBet,
    getBetByCode,
    getBetByOpenSig,
    updateBetStatus,
    patchBet,
    listBets,
    walletsWithStatuses,
    addBetEvent,
    listBetEvents,
    listBetsByWallet,
    listActiveBets,
    listActiveWallets,
    findActiveBet,
    // public
    listFeed,
    listProof,
    proofCounts,
    stats,
    // shares
    createShare,
    getShare,
    recordShareOpen: (code: string) => bumpShare(code, "opens"),
    recordShareTake: (code: string) => bumpShare(code, "takes"),
    // events
    recordEvent,
    recordEvents,
    countEvents,
    // alerts
    markAlertSent,
    wasAlertSent,
    // ops
    recordIncident,
    listIncidents,
    upsertBuilderFeeDay,
  };
}

export type Repository = ReturnType<typeof createRepository>;
