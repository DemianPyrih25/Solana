/**
 * Local demo data: `pnpm --filter @before/db seed [--clear] [--to <dir> | --memory] [--allow-postgres]`.
 * Re-running replaces the previous demo rows; `--clear` only removes them.
 *
 * Every row it writes is flagged `is_demo = true`, uses obviously fake wallets ("Demo…"), and has
 * NO transaction signatures, so nothing can be mistaken for (or linked to) a real mainnet bet.
 * Public queries (/proof, feed, stats) exclude demo rows unless the caller passes includeDemo, and
 * then every row carries `isDemo: true` for labelling.
 *
 * Numbers come from @before/core `quote()` with the reference markets and PLAN §4.8 inputs, so the
 * demo cards show amounts the engine would really produce.
 *
 * Refuses to run against DATABASE_URL (a real Postgres) unless `--allow-postgres` is passed.
 * Stop `pnpm dev` first: a PGlite folder can only be open in one process (the lock says so).
 */
import { REFERENCE_MARKETS, quote, usdcToNative, type MarketParams } from "@before/core";
import { eq, inArray } from "drizzle-orm";
import { closeDatabase, getDatabase, type EnvSource } from "./client";
import { createRepository, type BetDirection, type Repository } from "./repo";
import { betEvents, bets, alertsSent, shares, type BetStatus } from "./schema";

/** Clearly fake, never-funded addresses (base58 alphabet, 44 chars, start with "Demo"). */
export const DEMO_WALLETS = [
  "DemoWa11etAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "DemoWa11etBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
  "DemoWa11etCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
] as const;

interface DemoBetSpec {
  wallet: string;
  symbol: "SOL" | "ETH" | "BTC";
  direction: BetDirection;
  mark: number;
  upper: number;
  lower: number;
  stake: number;
  status: BetStatus;
  /** Hours before now the bet opened / settled. */
  openedHoursAgo: number;
  settledHoursAgo?: number;
  /** Canary bet (D13): tight levels, flagged and labelled. */
  canary?: boolean;
}

const STATE = { sigma: 0.046, fundingPerDay: 0.0003, funding7dMaxPerDay: 0.00083 } as const;

export const DEMO_BETS: readonly DemoBetSpec[] = [
  // PLAN §4.8 example A and B shapes, plus coin flips on ETH/BTC.
  { wallet: DEMO_WALLETS[0], symbol: "SOL", direction: "up_first", mark: 62.03, upper: 70, lower: 58, stake: 10, status: "OPEN", openedHoursAgo: 5 },
  { wallet: DEMO_WALLETS[1], symbol: "SOL", direction: "down_first", mark: 62.03, upper: 70, lower: 58, stake: 25, status: "WON", openedHoursAgo: 60, settledHoursAgo: 12 },
  { wallet: DEMO_WALLETS[2], symbol: "ETH", direction: "up_first", mark: 1436.9, upper: 1508.7, lower: 1365.1, stake: 10, status: "LOST_STOP", openedHoursAgo: 40, settledHoursAgo: 20 },
  { wallet: DEMO_WALLETS[0], symbol: "BTC", direction: "up_first", mark: 46400, upper: 48720, lower: 44080, stake: 50, status: "CASHED_OUT", openedHoursAgo: 30, settledHoursAgo: 6 },
  { wallet: DEMO_WALLETS[1], symbol: "ETH", direction: "down_first", mark: 1436.9, upper: 1580.6, lower: 1365.1, stake: 5, status: "NEAR_TARGET", openedHoursAgo: 9 },
  { wallet: DEMO_WALLETS[2], symbol: "SOL", direction: "up_first", mark: 62.03, upper: 62.65, lower: 61.41, stake: 5, status: "WON", openedHoursAgo: 3, settledHoursAgo: 2, canary: true },
];

function marketOf(symbol: DemoBetSpec["symbol"]): MarketParams {
  return REFERENCE_MARKETS[symbol];
}

/** Writes one demo bet (engine-computed numbers) and walks it through its status history. */
async function seedBet(repo: Repository, spec: DemoBetSpec, now: Date): Promise<string> {
  const market = marketOf(spec.symbol);
  const q = quote({
    direction: spec.direction === "up_first" ? "up" : "down",
    upper: spec.upper,
    lower: spec.lower,
    stake: spec.stake,
    market,
    state: { mark: spec.mark, ...STATE },
    canary: spec.canary ?? false,
  });
  if (q.kind !== "quote") throw new Error(`demo bet ${spec.symbol} ${spec.upper}/${spec.lower} was rejected by the engine`);
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
  const openedAt = hoursAgo(spec.openedHoursAgo);

  const bet = await repo.createBet({
    wallet: spec.wallet,
    symbol: spec.symbol,
    direction: spec.direction,
    upperTicks: BigInt(q.upperTicks),
    lowerTicks: BigInt(q.lowerTicks),
    tickUsd: market.tick,
    stakeNative: usdcToNative(spec.stake),
    lots: BigInt(q.sizing.lots),
    pEntry: q.chance,
    notional: q.notional,
    entryPrice: spec.mark,
    builderFeeEst: Number(q.outcomes.builderRevenue.toFixed(6)),
    submitMode: "wallet",
    isCanary: spec.canary ?? false,
    isDemo: true,
    status: "PENDING",
    createdAt: openedAt,
  });
  await repo.updateBetStatus(bet.id, { status: "OPEN", at: openedAt, payload: { demo: true } });
  if (spec.status === "OPEN") return bet.id;

  const settledAt = spec.settledHoursAgo === undefined ? undefined : hoursAgo(spec.settledHoursAgo);
  const o = q.outcomes;
  const returned =
    spec.status === "WON" ? o.getBackIfTarget : spec.status === "LOST_STOP" ? o.getBackIfStop : spec.status === "CASHED_OUT" ? spec.stake * 1.18 : null;
  const closeReason = { WON: "takeProfit", LOST_STOP: "stopLoss", CASHED_OUT: "closed" }[spec.status as string] ?? null;
  await repo.updateBetStatus(bet.id, {
    status: spec.status,
    at: settledAt ?? now,
    payload: { demo: true },
    patch: {
      ...(closeReason ? { closeReason } : {}),
      ...(returned !== null
        ? { returnedNative: usdcToNative(returned), netPnl: Number((returned - spec.stake).toFixed(6)) }
        : {}),
      ...(settledAt ? { settledAt } : {}),
    },
  });
  return bet.id;
}

/** Deletes every demo bet and its children. Real rows are never touched. */
export async function clearDemoData(repo: Repository): Promise<number> {
  const db = repo.db;
  const ids = (await db.select({ id: bets.id }).from(bets).where(eq(bets.isDemo, true))).map((r) => r.id);
  if (ids.length === 0) return 0;
  await db.transaction(async (tx) => {
    await tx.delete(betEvents).where(inArray(betEvents.betId, ids));
    await tx.delete(shares).where(inArray(shares.betId, ids));
    await tx.delete(alertsSent).where(inArray(alertsSent.betId, ids));
    await tx.delete(bets).where(inArray(bets.id, ids));
  });
  return ids.length;
}

/** Seeds demo data into `repo` (idempotent with reset: true). Returns the new bet ids. */
export async function seedDemoData(repo: Repository, opts: { now?: Date; reset?: boolean } = {}): Promise<string[]> {
  const now = opts.now ?? new Date();
  if (opts.reset ?? true) await clearDemoData(repo);
  const ids: string[] = [];
  for (const spec of DEMO_BETS) ids.push(await seedBet(repo, spec, now));
  await repo.createShare(ids[1]!);
  return ids;
}

async function main(argv: string[], env: EnvSource): Promise<void> {
  const args = new Set(argv);
  const dirIdx = argv.indexOf("--to");
  const overrides: Record<string, string | undefined> = {};
  if (dirIdx >= 0 && argv[dirIdx + 1]) overrides["PGLITE_DATA_DIR"] = argv[dirIdx + 1];
  if (args.has("--memory")) overrides["PGLITE_DATA_DIR"] = "memory";
  const effective = { ...env, ...overrides };
  if (effective["DATABASE_URL"]?.trim() && !args.has("--allow-postgres")) {
    throw new Error(
      "DATABASE_URL is set: refusing to write demo rows to a real Postgres. Unset it to seed the local PGlite store, " +
        "or pass --allow-postgres if this is a disposable database (rows are still flagged is_demo).",
    );
  }
  const handle = await getDatabase(effective);
  try {
    const repo = createRepository(handle.db);
    if (args.has("--clear")) {
      console.log(`[seed] ${handle.target}: removed ${await clearDemoData(repo)} demo bets`);
      return;
    }
    const ids = await seedDemoData(repo, { reset: true });
    const counts = await repo.proofCounts({ includeDemo: true });
    console.log(`[seed] ${handle.target}: wrote ${ids.length} demo bets (is_demo = true, no signatures).`);
    console.log(`[seed] with demo rows included: ${JSON.stringify(counts)}`);
    console.log("[seed] /proof, the feed and stats hide demo rows unless the caller passes includeDemo.");
  } finally {
    await closeDatabase();
  }
}

const isMain = process.argv[1] !== undefined && /seed\.(ts|js|mjs)$/.test(process.argv[1]);
if (isMain) {
  main(process.argv.slice(2), process.env).catch((err: unknown) => {
    console.error(`[seed] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
