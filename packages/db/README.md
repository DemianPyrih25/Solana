# @before/db

Postgres schema (PLAN §7.5), migrations, client and typed repository. Drizzle ORM.

## Which database

| Env | Store |
|---|---|
| `DATABASE_URL=postgres://…` | Postgres (Supabase). Migrations: `pnpm --filter @before/db db:migrate` (or `DB_AUTO_MIGRATE=1` to apply on first use) |
| nothing | Embedded **PGlite** (Postgres compiled to WASM) at `<repo>/.data/pglite` (gitignored), migrated automatically |
| `PGLITE_DATA_DIR=memory` / vitest / `NODE_ENV=test` | PGlite in memory |
| `VERCEL=1` without `DATABASE_URL` | refused with a clear error (PGlite cannot persist there) |

A PGlite folder can only be open in **one process**. A lock file (`.data/pglite.lock`) turns a second
open into a clear error instead of a corrupted database: stop `pnpm dev` before running the seed.

## Commands

```sh
pnpm --filter @before/db test          # schema, migrations, repository, seed (PGlite in memory)
pnpm --filter @before/db db:generate   # after editing src/schema.ts: drizzle-kit generate + embed
pnpm --filter @before/db db:migrate    # apply pending migrations to DATABASE_URL (or the local PGlite)
pnpm --filter @before/db seed          # local demo data (stop `pnpm dev` first)
pnpm --filter @before/db seed --clear  # remove demo data only
```

Migrations live in `drizzle/` (drizzle-kit output) and are embedded into `src/migrations.gen.ts`
so the bundled web app never needs the folder on disk. A test fails when the embedded copy is
stale. History is kept in `drizzle.__drizzle_migrations`, compatible with `drizzle-kit migrate`
(`db:kit-migrate`).

Migration `0001_additions` adds, beyond §7.5: `bets.tick_usd` (ticks → prices without a join),
`bets.is_demo`, `bets.created_at`, `quotes.canary`, `quotes.created_at`, `users.attest_message`
(the exact signed attestation text), indexes, a partial unique index on
`bet_events(bet_id, type, sig) where sig is not null` (§7.6 settlement dedupe) and
`unique(shares.bet_id)`.

## Repository (`createRepository(db)` / `await getRepository()`)

| Area | Functions |
|---|---|
| Quotes (TTL) | `createQuote`, `getQuote(id, now)` (null when expired), `takeQuote` (single use), `upsertQuote`, `getQuoteRecord` (any age), `purgeExpiredQuotes` (keeps quotes a bet points at) |
| Bets | `createBet` (share code, `created` event), `updateBetStatus` (atomic status + `bet_events`; idempotent; terminal states sticky; `from` compare-and-set), `patchBet` (low-level CAS), `getBet`, `getBetByCode`, `getBetByOpenSig`, `listBetsByWallet`, `listBets`, `listActiveBets`, `listActiveWallets`, `walletsWithStatuses`, `findActiveBet` (D6), `addBetEvent`, `listBetEvents` |
| Public | `listFeed` (10 s delay, truncated wallets, bucketed stakes, `hide_from_feed`), `listProof`, `proofCounts`, `stats` (§12 metrics + funnel) |
| Shares | `createShare` (idempotent, code = bet code), `getShare`, `recordShareOpen`, `recordShareTake` |
| Events | `recordEvent`, `recordEvents`, `countEvents`; `EVENT_NAMES`, `FUNNEL` |
| Alerts | `markAlertSent` (true only for the first claim of (bet, kind)), `wasAlertSent` |
| Users / ops | `recordAttestation`, `upsertUser`, `getUser`, `setHideFromFeed`, `upsertTraderAccount`, `upsertMarket`, `recordIncident`, `listIncidents`, `upsertBuilderFeeDay` |

On-chain integers are `bigint`; `numeric` columns come back as exact strings. Price and USDC
conversions come from `@before/core` (`fromTicks`, `nativeToUsdc`).

## Demo data

`seed` writes engine-priced bets (`@before/core` `quote()`, PLAN §4.8 inputs) for three
obviously fake wallets (`DemoWa11et…`), all `is_demo = true` and **without transaction
signatures**, so nothing links to an explorer. Every public query excludes them unless called
with `includeDemo: true`; the web app only does that in dev with `BEFORE_SHOW_DEMO=1`, and then
each row carries `isDemo: true`. The seed refuses to write to `DATABASE_URL` unless
`--allow-postgres` is passed.
