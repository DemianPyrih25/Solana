/**
 * Drizzle table definitions, exactly the data model of PLAN §7.5 (Postgres).
 *
 * Conventions:
 * - On-chain quantities (ticks, lots, native USDC, lamports) are `bigint` (mode "bigint"): never floats.
 * - Display/derived figures (chance, get-back amounts, σ, funding) are `double precision`.
 * - Prices that came from a fill (entry price) and money settled by Phoenix are `numeric`.
 * - All timestamps are `timestamptz`.
 */
import {
  bigint,
  bigserial,
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  index,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const tz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const i64 = (name: string) => bigint(name, { mode: "bigint" });

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const registeredVia = pgEnum("registered_via", ["flight", "api", "preexisting"]);

/** "up_first" = long (target at U, stop at L); "down_first" = short (target at L, stop at U). */
export const betDirection = pgEnum("bet_direction", ["up_first", "down_first"]);

export const submitMode = pgEnum("submit_mode", ["server", "wallet"]);

/** Settlement states, PLAN §4.9. */
export const BET_STATUSES = [
  "QUOTED",
  "PENDING",
  "PENDING_UNKNOWN",
  "FAILED_OPEN",
  "OPEN",
  "NEAR_TARGET",
  "NEAR_STOP",
  "TRIGGER_STUCK",
  "LIQ_RISK",
  "LONG_OPEN",
  "WON",
  "LOST_STOP",
  "LOST_LIQUIDATED",
  "CASHED_OUT",
  "CLOSED_EXTERNALLY",
  "CLOSED_BY_EXCHANGE",
  "MARKET_HALTED",
  "ERROR_REVERSED",
] as const;
export type BetStatus = (typeof BET_STATUSES)[number];
export const betStatus = pgEnum("bet_status", BET_STATUSES);

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export const users = pgTable("users", {
  wallet: text("wallet").primaryKey(),
  createdAt: tz("created_at").notNull().defaultNow(),
  attestedAt: tz("attested_at"),
  attestVersion: text("attest_version"),
  attestSig: text("attest_sig"),
  /** Exact signed attestation message (F1), so the signature can be re-verified. Addition (migration 0001). */
  attestMessage: text("attest_message"),
  ipCountry: text("ip_country"),
  hideFromFeed: boolean("hide_from_feed").notNull().default(false),
  worldIdNullifier: text("world_id_nullifier").unique(),
  rgLimits: jsonb("rg_limits"),
  selfExcludedUntil: tz("self_excluded_until"),
  sanctionsCheckedAt: tz("sanctions_checked_at"),
});

export const traderAccounts = pgTable("trader_accounts", {
  wallet: text("wallet")
    .primaryKey()
    .references(() => users.wallet),
  registeredVia: registeredVia("registered_via").notNull(),
  onboardSig: text("onboard_sig"),
  rentPaidLamports: i64("rent_paid_lamports"),
  at: tz("at").notNull().defaultNow(),
});

export const markets = pgTable("markets", {
  symbol: text("symbol").primaryKey(),
  tickUsd: numeric("tick_usd").notNull(),
  lotSize: numeric("lot_size").notNull(),
  maxLev: doublePrecision("max_lev").notNull(),
  maintFactor: doublePrecision("maint_factor").notNull(),
  takerFee: doublePrecision("taker_fee").notNull(),
  tier1MaxLots: i64("tier1_max_lots").notNull(),
  oiCapLots: i64("oi_cap_lots").notNull(),
  isolatedOnly: boolean("isolated_only").notNull().default(false),
  status: text("status").notNull(),
  sigmaDay: doublePrecision("sigma_day"),
  fundingDay: doublePrecision("funding_day"),
  funding7dMax: doublePrecision("funding_7d_max"),
  updatedAt: tz("updated_at").notNull().defaultNow(),
});

export const quotes = pgTable(
  "quotes",
  {
    id: text("id").primaryKey(),
    wallet: text("wallet"),
    symbol: text("symbol").notNull(),
    direction: betDirection("direction").notNull(),
    upperTicks: i64("upper_ticks").notNull(),
    lowerTicks: i64("lower_ticks").notNull(),
    stakeNative: i64("stake_native").notNull(),
    mark: doublePrecision("mark").notNull(),
    p: doublePrecision("p").notNull(),
    lots: i64("lots").notNull(),
    notional: doublePrecision("notional").notNull(),
    rWin: doublePrecision("r_win").notNull(),
    rWinMin: doublePrecision("r_win_min").notNull(),
    rLose: doublePrecision("r_lose").notNull(),
    cost: doublePrecision("cost").notNull(),
    liqEst: doublePrecision("liq_est").notNull(),
    liqStress: doublePrecision("liq_stress").notNull(),
    slExecTicks: i64("sl_exec_ticks").notNull(),
    /** The full server-computed quote payload (what /api/quote returned), so a bet can be built from it. */
    params: jsonb("params"),
    expiresAt: tz("expires_at").notNull(),
    // --- additions beyond §7.5 (migration 0001) ---
    /** Canary quote (D13): guards were bypassed for an allow-listed operator wallet. */
    canary: boolean("canary").notNull().default(false),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [index("quotes_expires_at_idx").on(t.expiresAt)],
);

export const bets = pgTable(
  "bets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    wallet: text("wallet").notNull(),
    symbol: text("symbol").notNull(),
    direction: betDirection("direction").notNull(),
    upperTicks: i64("upper_ticks").notNull(),
    lowerTicks: i64("lower_ticks").notNull(),
    stakeNative: i64("stake_native").notNull(),
    lots: i64("lots").notNull(),
    entryPrice: numeric("entry_price"),
    notional: doublePrecision("notional"),
    pEntry: doublePrecision("p_entry"),
    quoteId: text("quote_id"),
    openSig: text("open_sig"),
    submitMode: submitMode("submit_mode"),
    subaccountIndex: integer("subaccount_index"),
    phoenixPositionId: text("phoenix_position_id"),
    status: betStatus("status").notNull().default("QUOTED"),
    closeReason: text("close_reason"),
    closeSig: text("close_sig"),
    returnedNative: i64("returned_native"),
    netPnl: numeric("net_pnl"),
    fees: numeric("fees"),
    funding: numeric("funding"),
    builderFeeEst: numeric("builder_fee_est"),
    setupRentLamports: i64("setup_rent_lamports"),
    isCanary: boolean("is_canary").notNull().default(false),
    openedAt: tz("opened_at"),
    settledAt: tz("settled_at"),
    // --- additions beyond §7.5 (migration 0001) ---
    /** USD per tick of the market when the bet was made, so ticks convert to prices without a join. */
    tickUsd: numeric("tick_usd"),
    /**
     * Local demo data written by the seed script (`pnpm --filter @before/db seed`). Never a real bet:
     * /proof, the feed and stats exclude it unless explicitly asked, and then label it.
     */
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("bets_wallet_idx").on(t.wallet),
    index("bets_status_idx").on(t.status),
    index("bets_opened_at_idx").on(t.openedAt),
  ],
);

export const betEvents = pgTable(
  "bet_events",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    betId: uuid("bet_id")
      .notNull()
      .references(() => bets.id),
    type: text("type").notNull(),
    payload: jsonb("payload"),
    sig: text("sig"),
    at: tz("at").notNull().defaultNow(),
  },
  (t) => [
    index("bet_events_bet_id_idx").on(t.betId),
    /** §7.6 settlement dedupe: one event of a type per (bet, signature). */
    uniqueIndex("bet_events_bet_type_sig_uq").on(t.betId, t.type, t.sig).where(sql`${t.sig} is not null`),
  ],
);

export const shares = pgTable(
  "shares",
  {
    code: text("code").primaryKey(),
    betId: uuid("bet_id")
      .notNull()
      .references(() => bets.id),
    wallet: text("wallet").notNull(),
    createdAt: tz("created_at").notNull().defaultNow(),
    opens: integer("opens").notNull().default(0),
    takes: integer("takes").notNull().default(0),
  },
  (t) => [uniqueIndex("shares_bet_id_uq").on(t.betId)],
);

/** Analytics events (PLAN §12). */
export const events = pgTable(
  "events",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    wallet: text("wallet"),
    session: text("session"),
    name: text("name").notNull(),
    props: jsonb("props"),
    at: tz("at").notNull().defaultNow(),
  },
  (t) => [index("events_name_at_idx").on(t.name, t.at)],
);

/** One row per (bet, alert kind): the composite primary key is the unique(bet_id, kind) of §7.5. */
export const alertsSent = pgTable(
  "alerts_sent",
  {
    betId: uuid("bet_id")
      .notNull()
      .references(() => bets.id),
    kind: text("kind").notNull(),
    at: tz("at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.betId, t.kind] })],
);

export const builderFees = pgTable("builder_fees", {
  day: date("day", { mode: "string" }).primaryKey(),
  directUsdc: numeric("direct_usdc"),
  pendingUsdc: numeric("pending_usdc"),
  claimedSig: text("claimed_sig"),
});

export const opsIncidents = pgTable("ops_incidents", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  kind: text("kind").notNull(),
  betId: uuid("bet_id").references(() => bets.id),
  detail: jsonb("detail"),
  at: tz("at").notNull().defaultNow(),
});
