/**
 * Re-records the small JSON fixtures in ./fixtures from the PUBLIC Phoenix REST API.
 * Read-only GETs only (about 20 requests). Never calls /v1/ix/* builders.
 *
 *   node packages/phoenix/test/record-fixtures.ts      (Node 24 strips the types)
 *
 * Large responses are trimmed to SOL/ETH/BTC (markets, funding overview) or to the
 * top 5 levels (orderbook) so fixtures stay small. `positions-synthetic.json` is
 * hand-written (we have no public trader with positions) and is not touched here.
 */
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = "https://perp-api.phoenix.trade";
const OUT = new URL("./fixtures/", import.meta.url);
const MVP = new Set(["SOL", "ETH", "BTC"]);
// The System Program address: a valid pubkey with no Phoenix activity (empty positions, cold trader state).
const EMPTY_PUBKEY = "11111111111111111111111111111111";

type Json = unknown;
type Trim = (body: Json) => Json;

interface Recording {
  file: string;
  path: string;
  expectStatus?: number;
  trim?: Trim;
}

const onlyMvp: Trim = (b) => (b as { symbol: string }[]).filter((m) => MVP.has(m.symbol));
const topOfBook: Trim = (b) => {
  const o = b as { bids: unknown[]; asks: unknown[] };
  return { ...o, bids: o.bids.slice(0, 5), asks: o.asks.slice(0, 5) };
};
const overviewMvp: Trim = (b) => {
  const o = b as { series: { symbol: string }[] };
  return { series: o.series.filter((s) => MVP.has(s.symbol)) };
};

const recordings: Recording[] = [
  { file: "markets.json", path: "/v1/view/exchange/markets", trim: onlyMvp },
  { file: "market-SOL.json", path: "/v1/view/exchange/market/SOL" },
  { file: "exchange-status.json", path: "/v1/view/exchange/status" },
  ...["SOL", "ETH", "BTC"].map((s) => ({ file: `mark-price-${s}.json`, path: `/v1/market/${s}/mark-price` })),
  { file: "stats-latest-SOL.json", path: "/v1/market/SOL/stats/latest" },
  { file: "stats-SOL-1h.json", path: "/v1/market/SOL/stats?timeframe=1h&limit=3" },
  { file: "candles-SOL-1h.json", path: "/v1/candles/SOL?timeframe=1h&limit=5" },
  { file: "candles-ETH-1h.json", path: "/v1/candles/ETH?timeframe=1h&limit=3" },
  { file: "candles-BTC-1h.json", path: "/v1/candles/BTC?timeframe=1h&limit=3" },
  { file: "candles-invalid-timeframe.json", path: "/v1/candles/SOL?timeframe=1w&limit=1", expectStatus: 400 },
  { file: "orderbook-SOL.json", path: "/v1/view/orderbook/SOL", trim: topOfBook },
  { file: "funding-rates-SOL.json", path: "/v1/funding/SOL/rates?limit=5" },
  { file: "funding-overview.json", path: "/v1/funding/overview?perMarketLimit=2", trim: overviewMvp },
  { file: "positions-empty.json", path: `/v1/users/${EMPTY_PUBKEY}/positions?traderPdaIndex=0&limit=3` },
  { file: "trader-state-cold.json", path: `/v1/trader/state/${EMPTY_PUBKEY}?traderPdaIndex=0` },
  { file: "market-not-found.json", path: "/v1/market/NOPE/mark-price", expectStatus: 404 },
];

mkdirSync(OUT, { recursive: true });
for (const r of recordings) {
  const res = await fetch(BASE + r.path, { headers: { accept: "application/json" } });
  const expected = r.expectStatus ?? 200;
  if (res.status !== expected) throw new Error(`${r.path}: HTTP ${res.status}, expected ${expected}`);
  const body = (await res.json()) as Json;
  const out = r.trim ? r.trim(body) : body;
  writeFileSync(new URL(r.file, OUT), JSON.stringify(out, null, 2) + "\n");
  console.log(`${r.file.padEnd(32)} ${res.status} ${r.path}`);
}
