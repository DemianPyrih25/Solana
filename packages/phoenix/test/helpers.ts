/** Test helpers: load recorded fixtures and serve them through a fake `fetch`. */
import { readFileSync } from "node:fs";
import type { FetchLike } from "../src/http";

export function loadFixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as T;
}

export interface FakeRoute {
  /** Matched against `pathname` (string = exact, RegExp = test). */
  path: string | RegExp;
  fixture?: string;
  body?: unknown;
  status?: number;
  headers?: Record<string, string>;
}

export interface FakeFetch {
  fetch: FetchLike;
  calls: { url: URL; init: RequestInit | undefined }[];
}

/** Serves fixtures by path; unknown paths return 404 so tests notice. */
export function fixtureFetch(routes: FakeRoute[]): FakeFetch {
  const calls: FakeFetch["calls"] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    calls.push({ url, init });
    const route = routes.find((r) => (typeof r.path === "string" ? r.path === url.pathname : r.path.test(url.pathname)));
    if (!route) return jsonResponse({ error: `no fixture for ${url.pathname}` }, 404);
    const body = route.fixture ? loadFixture(route.fixture) : route.body;
    return jsonResponse(body, route.status ?? 200, route.headers);
  };
  return { fetch, calls };
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Response(text, { status, headers: { "content-type": "application/json", ...headers } });
}

/** A pubkey-shaped string for request builders (the System Program address). */
export const TEST_PUBKEY = "11111111111111111111111111111111";
export const TEST_BUILDER = "BeFoRe1111111111111111111111111111111111111";
