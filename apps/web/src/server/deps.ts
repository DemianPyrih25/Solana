/**
 * Server dependency container for the route handlers. Routes call `getDeps()`; tests call
 * `setDepsForTesting()` with a fixture-backed Phoenix reader, a fake clock and env.
 */
import { ACTION_RATE_LIMIT, QUOTE_RATE_LIMIT, READ_RATE_LIMIT } from "./config";
import { readServerEnv, type ServerEnv } from "./env";
import { createMarketService, type MarketService } from "./markets";
import { createHttpPhoenixReader, type PhoenixReader } from "./phoenix/reader";
import { DbQuoteStore, type QuoteStore } from "./quote-store";
import { createDataAccessor, type DataAccessor } from "./data";
import { RateLimiter } from "./rate-limit";
import { createDefaultBetStore } from "./bets/store-factory";
import type { BetStore } from "./bets/store";
import type { FlightOnboarder } from "./onboard";
import { createHttpPhoenixTrading, createRiseDepositBuilder, type DepositBuilder, type PhoenixTrading } from "./chain/phoenix-trading";
import { createHttpSolanaRpc, type SolanaRpc } from "./chain/rpc";
import { bytesToBase58 } from "./chain/tx";

export interface ServerDeps {
  env: ServerEnv;
  now: () => number;
  phoenix: PhoenixReader;
  markets: MarketService;
  quotes: QuoteStore;
  /** @before/db repository (Postgres, or embedded PGlite without DATABASE_URL), opened on first use. */
  data: DataAccessor;
  quoteLimiter: RateLimiter;
  /** Build/submit routes; keyed by route + IP (see `requireRateLimit`). */
  actionLimiter: RateLimiter;
  /** Per-wallet reads (/api/me/*, GET /api/attest); keyed by route + IP. */
  readLimiter: RateLimiter;
  /** Bet lifecycle persistence (PLAN §7.5). */
  store: BetStore;
  /** Solana RPC: blockhash, simulate, relay wallet-signed txs, statuses, memo search (PLAN §7.3). */
  rpc: SolanaRpc;
  /** Phoenix per-wallet reads and REST transaction builders (PLAN §4.9, §7.3). */
  trading: PhoenixTrading;
  /** Rise deposit instructions (PLAN §7.3 step 4). */
  deposits: DepositBuilder;
  /** Flight onboarding (PLAN §5.2 F2 step 2). null = not configured: API onboarding is used. */
  flightOnboarder: FlightOnboarder | null;
  /** Wait between rebroadcasts (tests pass a no-op). */
  sleep: (ms: number) => Promise<void>;
  /** Last reconcile time per wallet (reconcile-on-read throttle, per instance). */
  reconciledAt: Map<string, number>;
}

export interface DepsOverrides {
  env?: ServerEnv;
  now?: () => number;
  phoenix?: PhoenixReader;
  quotes?: QuoteStore;
  data?: DataAccessor;
  quoteLimiter?: RateLimiter;
  actionLimiter?: RateLimiter;
  readLimiter?: RateLimiter;
  store?: BetStore;
  rpc?: SolanaRpc;
  trading?: PhoenixTrading;
  deposits?: DepositBuilder;
  flightOnboarder?: FlightOnboarder | null;
  sleep?: (ms: number) => Promise<void>;
}

export function createDeps(o: DepsOverrides = {}): ServerDeps {
  const env = o.env ?? readServerEnv();
  const now = o.now ?? Date.now;
  const phoenix = o.phoenix ?? createHttpPhoenixReader({ baseUrl: env.phoenixApiBase });
  const data = o.data ?? createDataAccessor();
  return {
    env,
    now,
    phoenix,
    markets: createMarketService(phoenix, now),
    quotes: o.quotes ?? new DbQuoteStore(data, now),
    data,
    quoteLimiter: o.quoteLimiter ?? new RateLimiter(QUOTE_RATE_LIMIT.max, QUOTE_RATE_LIMIT.windowMs, now),
    actionLimiter: o.actionLimiter ?? new RateLimiter(ACTION_RATE_LIMIT.max, ACTION_RATE_LIMIT.windowMs, now),
    readLimiter: o.readLimiter ?? new RateLimiter(READ_RATE_LIMIT.max, READ_RATE_LIMIT.windowMs, now),
    store: o.store ?? createDefaultBetStore(env, now),
    rpc: o.rpc ?? createHttpSolanaRpc({ url: env.rpcUrl }, bytesToBase58),
    trading: o.trading ?? createHttpPhoenixTrading({ baseUrl: env.phoenixApiBase, sideStyle: env.sideStyle }),
    deposits: o.deposits ?? createRiseDepositBuilder({ apiUrl: env.phoenixApiBase, rpcUrl: env.rpcUrl }),
    flightOnboarder: o.flightOnboarder === undefined ? null : o.flightOnboarder,
    sleep: o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    reconciledAt: new Map(),
  };
}

// Survive Next dev hot reloads: keep one container per process.
const g = globalThis as typeof globalThis & { __beforeDeps?: ServerDeps };

export function getDeps(): ServerDeps {
  return (g.__beforeDeps ??= createDeps());
}

export function setDepsForTesting(o: DepsOverrides): ServerDeps {
  g.__beforeDeps = createDeps(o);
  return g.__beforeDeps;
}

export function resetDeps(): void {
  delete g.__beforeDeps;
}
