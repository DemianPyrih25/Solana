/**
 * Server-side first paint for /markets (04 / M3): the live market list and the $10 quotes for every
 * level pair the screen shows, computed with the same engine as GET /api/markets and POST
 * /api/quote. The client starts from these (so payouts are there at once, no "…" while a dozen
 * quote requests queue) and then refreshes them as usual. Nothing is stored: these quotes have no
 * id and can't be bet on; the ticket always asks for its own.
 *
 * Server only (imports the server deps). Best effort: any failure or a slow Phoenix (> SEED_WAIT_MS)
 * just means no seed, and the screen loads everything client-side as before.
 */
import { adaptMarkets, adaptQuote } from "@/lib/api/adapt";
import type { MarketsResponse, Quote } from "@/lib/api/types";
import { anchorFor, type Anchors } from "@/components/markets/anchors";
import { screenPairs, quoteKey } from "@/components/markets/market-utils";
import type { QuoteSeed } from "@/components/markets/use-shared-quote";
import { getDeps } from "@/server/deps";
import { buildQuote } from "@/server/quote";
import { toMarketsResponse } from "@/server/views";

const SEED_WAIT_MS = 1_200;

export interface MarketsSeed {
  readonly markets: MarketsResponse;
  readonly quotes: QuoteSeed;
}

async function build(anchors: Anchors): Promise<MarketsSeed> {
  const deps = getDeps();
  const snaps = await deps.markets.all();
  const now = deps.now();
  const markets = adaptMarkets(toMarketsResponse(snaps, now));
  const featured = markets.markets.find((m) => m.symbol === "SOL") ?? markets.markets[0];
  const quotes: Record<string, Quote> = {};
  for (const m of markets.markets) {
    const snap = snaps.find((s) => s.params.symbol === m.symbol);
    if (!snap || m.status !== "active") continue;
    for (const l of screenPairs(m, m === featured, anchorFor(m, anchors))) {
      const req = { symbol: m.symbol, direction: "up" as const, upper: l.upper, lower: l.lower, stake: 10 };
      try {
        const body = buildQuote(snap, req, { canary: false, now });
        quotes[quoteKey(req)] = adaptQuote({ quoteId: null, expiresAt: null, ...body });
      } catch {
        // A pair the engine refuses (levels crossed by a fast move): the client asks for it itself.
      }
    }
  }
  return { markets, quotes: { at: now, quotes } };
}

export async function loadMarketsSeed(anchors: Anchors = {}): Promise<MarketsSeed | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      build(anchors),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), SEED_WAIT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
