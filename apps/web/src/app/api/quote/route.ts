/**
 * POST /api/quote {symbol, direction, upper, lower, stake[, wallet]} → full §4 output + quoteId
 * (15 s TTL). Also used by simulation mode, so it is not geo-gated (it never builds a transaction).
 */
import type { QuoteResponse } from "@/lib/api-types";
import { getDeps } from "@/server/deps";
import { ApiError, clientIp, handle, json, readJson } from "@/server/http";
import { buildQuote, quoteRequestSchema } from "@/server/quote";

export const POST = handle(async (request: Request) => {
  const deps = getDeps();
  if (!deps.quoteLimiter.hit(clientIp(request.headers))) {
    throw new ApiError(429, "RATE_LIMITED", "Too many quotes. Slow down a little.");
  }
  const input = quoteRequestSchema.parse(await readJson(request));
  const snapshot = await deps.markets.snapshot(input.symbol);
  const wallet = input.wallet ?? null;
  const canary = wallet !== null && deps.env.canaryWallets.has(wallet);
  const now = deps.now();
  const body = buildQuote(snapshot, input, { canary, now });

  let quoteId: string | null = null;
  let expiresAt: string | null = null;
  if (body.bettable) {
    const stored = await deps.quotes.put({ createdAt: now, expiresAt: now + body.ttlMs, wallet, canary, payload: body });
    quoteId = stored.id;
    expiresAt = new Date(stored.expiresAt).toISOString();
  }
  const response: QuoteResponse = { quoteId, expiresAt, ...body };
  return json(response);
});
