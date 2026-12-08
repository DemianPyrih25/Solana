/**
 * Request gates shared by the build/submit routes (PLAN §7.4 rule, §7.8):
 * geo on every build or submit endpoint, a constant-time cron secret check, and the
 * 501 response for routes that wait on the Phase 0 mainnet spike (§8.1).
 */
import { timingSafeEqual } from "node:crypto";
import type { ServerEnv } from "./env";
import { evaluateGeo } from "./geo";
import { ApiError, clientIp } from "./http";
import type { RateLimiter } from "./rate-limit";

export function requireAllowedRegion(request: Request, env: ServerEnv): void {
  const geo = evaluateGeo(request.headers, env);
  if (!geo.allowed) {
    throw new ApiError(403, "FORBIDDEN_REGION", geo.reason ?? "Real bets are not available in your region.", {
      country: geo.country,
      mode: "simulation",
    });
  }
}

/** Per-IP rate limit (PLAN §7.8). `scope` separates routes that share one limiter. */
export function requireRateLimit(request: Request, limiter: RateLimiter, scope = ""): void {
  if (!limiter.hit(`${scope}|${clientIp(request.headers)}`)) {
    throw new ApiError(429, "RATE_LIMITED", "Too many requests. Slow down a little.");
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Accepts `Authorization: Bearer <CRON_SECRET>` (what Vercel Cron sends) or `x-cron-secret`. */
export function requireCronSecret(request: Request, env: ServerEnv): void {
  if (!env.cronSecret) throw new ApiError(503, "NOT_CONFIGURED", "CRON_SECRET is not configured.");
  const auth = request.headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const given = bearer || request.headers.get("x-cron-secret")?.trim() || "";
  if (!given || !safeEqual(given, env.cronSecret)) throw new ApiError(401, "UNAUTHORIZED", "Invalid cron secret.");
}

/** 501 for routes whose implementation depends on Phase 0 findings (one-signature path, T1–T9). */
export function notImplemented(route: string, detail: string): never {
  throw new ApiError(501, "NOT_IMPLEMENTED", `${route} is not implemented yet: ${detail}`, {
    phase: "Phase 0 (PLAN §8.1) must pass first",
  });
}
