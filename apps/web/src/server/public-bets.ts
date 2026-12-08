/**
 * Public bet lists: the landing feed (§5.2 F0, §11.2 privacy) and /proof (§2 step 7, §12).
 * Built from the BetStore (`deps.store`), so they show exactly what the bet routes recorded,
 * whichever store backs them (Postgres, PGlite or in-memory).
 *
 * Privacy: wallets truncated (4…4), stakes bucketed in the feed, feed delayed by FEED_DELAY_SECONDS.
 * Seed demo rows are excluded unless `includeDemo` (dev only, BEFORE_SHOW_DEMO=1) and are then
 * flagged `isDemo: true`. Never fake rows: an empty store gives an empty feed.
 */
import { fromTicks, nativeToUsdc } from "@before/core";
import { CONFIRMED_STATUSES, LIVE_STATUSES, NORTH_STAR_STATUSES, bucketStake, truncateWallet } from "@before/db";
import type { FeedItem, FeedResponse, MarketSymbol, ProofBet, ProofResponse } from "@/lib/api-types";
import { solscanTx } from "@/lib/bet-status";
import type { BetRecord, BetStatus } from "./bets/model";
import type { BetStore } from "./bets/store";
import { TtlCache } from "./cache";

const has = (list: readonly string[], s: BetStatus) => list.includes(s);
const price = (ticks: number, tickUsd: number) => fromTicks(ticks, tickUsd);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toFeedItem(b: BetRecord): FeedItem {
  return {
    code: b.code,
    symbol: b.symbol as MarketSymbol,
    direction: b.direction,
    upper: price(b.upperTicks, b.tickUsd),
    lower: price(b.lowerTicks, b.tickUsd),
    chanceAtEntry: b.pEntry ?? 0,
    stakeBucket: bucketStake(nativeToUsdc(b.stakeNative)),
    wallet: truncateWallet(b.wallet),
    status: b.status,
    isCanary: b.isCanary,
    ...(b.isDemo ? { isDemo: true } : {}),
    openedAt: b.openedAt!.toISOString(),
  };
}

export function toProofBet(b: BetRecord): ProofBet {
  return {
    code: b.code,
    symbol: b.symbol as MarketSymbol,
    direction: b.direction,
    upper: price(b.upperTicks, b.tickUsd),
    lower: price(b.lowerTicks, b.tickUsd),
    stake: nativeToUsdc(b.stakeNative),
    status: b.status,
    isCanary: b.isCanary,
    wallet: truncateWallet(b.wallet),
    openSig: b.openSig,
    closeSig: b.closeSig,
    openUrl: b.openSig ? solscanTx(b.openSig) : null,
    closeUrl: b.closeSig ? solscanTx(b.closeSig) : null,
    returned: b.returnedNative === null ? null : nativeToUsdc(b.returnedNative),
    openedAt: iso(b.openedAt),
    settledAt: iso(b.settledAt),
    chanceAtEntry: b.pEntry,
    ...(b.isDemo ? { isDemo: true } : {}),
  };
}

/** /proof counts (§12): canary included and labelled; distinct wallets exclude canary. */
export function proofCounts(confirmed: readonly BetRecord[]): ProofResponse["counts"] {
  const count = (f: (b: BetRecord) => boolean) => confirmed.filter(f).length;
  return {
    total: confirmed.length,
    open: count((b) => has(LIVE_STATUSES, b.status)),
    won: count((b) => b.status === "WON"),
    lostStop: count((b) => b.status === "LOST_STOP"),
    cashedOut: count((b) => b.status === "CASHED_OUT"),
    liquidated: count((b) => b.status === "LOST_LIQUIDATED"),
    canary: count((b) => b.isCanary),
    distinctWallets: new Set(confirmed.filter((b) => !b.isCanary).map((b) => b.wallet)).size,
    distinctSettledWallets: new Set(confirmed.filter((b) => has(NORTH_STAR_STATUSES, b.status)).map((b) => b.wallet)).size,
  };
}

export interface PublicListOptions {
  now: number;
  includeDemo?: boolean;
}

/** Feed: confirmed bets opened ≥ delaySeconds ago, newest first. */
export async function loadFeed(store: BetStore, o: PublicListOptions & { delaySeconds: number; limit?: number }): Promise<FeedResponse> {
  const cutoff = o.now - o.delaySeconds * 1000;
  const bets = await store.listBets({ statuses: CONFIRMED_STATUSES, onChainOnly: true, includeDemo: o.includeDemo ?? false, limit: 500 });
  const items = bets
    .filter((b) => b.openedAt !== null && b.openedAt.getTime() <= cutoff && Number.isFinite(b.tickUsd))
    .sort((a, b) => b.openedAt!.getTime() - a.openedAt!.getTime())
    .slice(0, o.limit ?? 20)
    .map(toFeedItem);
  return { items, delaySeconds: o.delaySeconds, updatedAt: new Date(o.now).toISOString() };
}

/** /proof: every confirmed bet (live or settled), newest first, with Solscan links. */
export async function loadProof(store: BetStore, o: PublicListOptions & { limit?: number }): Promise<ProofResponse> {
  const confirmed = (
    await store.listBets({ statuses: CONFIRMED_STATUSES, includeDemo: o.includeDemo ?? false, limit: o.limit ?? 1000 })
  ).filter((b) => Number.isFinite(b.tickUsd));
  const sorted = [...confirmed].sort(
    (a, b) => (b.openedAt ?? b.createdAt).getTime() - (a.openedAt ?? a.createdAt).getTime(),
  );
  return { bets: sorted.map(toProofBet), counts: proofCounts(confirmed), updatedAt: new Date(o.now).toISOString() };
}

/** Most bets one public read loads (/leaderboard, /api/stats): bounded work per request. */
export const PUBLIC_READ_LIMIT = 5000;
/** The leaderboard's bet list is shared by every view for this long (one store read, many visitors). */
export const BOARD_CACHE_MS = 15_000;

const boardCaches = new WeakMap<BetStore, TtlCache<BetRecord[]>>();

/** /leaderboard: real on-chain bets (canaries excluded), at most PUBLIC_READ_LIMIT, cached BOARD_CACHE_MS per store. */
export function leaderboardBets(store: BetStore, now: () => number): Promise<BetRecord[]> {
  let cache = boardCaches.get(store);
  if (!cache) {
    cache = new TtlCache<BetRecord[]>(now, 4);
    boardCaches.set(store, cache);
  }
  return cache.getOrLoad("board", BOARD_CACHE_MS, () => store.listBets({ onChainOnly: true, includeCanary: false, limit: PUBLIC_READ_LIMIT }));
}
