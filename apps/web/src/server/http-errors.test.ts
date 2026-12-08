import { describe, expect, it } from "vitest";
import { isApiError, toErrorResponse } from "./http";

/** Errors thrown by another copy of the same class (dev hot reload, a second route bundle) keep their status. */
describe("toErrorResponse across module copies", () => {
  it("maps a foreign ApiError by name and shape", async () => {
    const foreign = Object.assign(new Error("No mark price for SOL right now."), { name: "ApiError", status: 502, code: "UPSTREAM_UNAVAILABLE" });
    expect(isApiError(foreign)).toBe(true);
    const res = toErrorResponse(foreign);
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: "UPSTREAM_UNAVAILABLE" } });
  });

  it("maps a foreign PhoenixHttpError to 502, not 500", async () => {
    const foreign = Object.assign(new Error("Phoenix GET /v1/candles returned 429"), { name: "PhoenixHttpError", status: 429 });
    const res = toErrorResponse(foreign);
    expect(res.status).toBe(502);
  });

  it("still hides unknown errors behind a 500", () => {
    expect(toErrorResponse(new TypeError("x is undefined")).status).toBe(500);
  });
});
