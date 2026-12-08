import { describe, expect, it } from "vitest";
import { evaluateGeo } from "./geo";

const dev = { geoOverrideCountry: undefined, geoAllowUnknown: true };
const prod = { geoOverrideCountry: undefined, geoAllowUnknown: false };
const h = (o: Record<string, string>) => new Headers(o);

describe("geo (D12)", () => {
  it.each(["US", "CA", "GB", "CU", "IR", "KP", "SY", "RU", "BY"])("blocks %s via Vercel header", (c) => {
    const g = evaluateGeo(h({ "x-vercel-ip-country": c }), dev);
    expect(g).toMatchObject({ country: c, allowed: false, mode: "simulation", source: "vercel" });
    expect(g.reason).toMatch(/not available/);
  });

  it("allows other countries", () => {
    expect(evaluateGeo(h({ "x-vercel-ip-country": "de" }), prod)).toMatchObject({ country: "DE", allowed: true, mode: "live" });
  });

  it("blocks Crimea and occupied regions of Ukraine, allows Kyiv", () => {
    expect(evaluateGeo(h({ "x-vercel-ip-country": "UA", "x-vercel-ip-country-region": "43" }), dev).allowed).toBe(false);
    expect(evaluateGeo(h({ "cf-ipcountry": "UA", "cf-region-code": "UA-14" }), dev).allowed).toBe(false);
    expect(evaluateGeo(h({ "x-vercel-ip-country": "UA", "x-vercel-ip-country-region": "30" }), dev).allowed).toBe(true);
  });

  it("blocks Tor (Cloudflare T1) and reads Cloudflare headers", () => {
    expect(evaluateGeo(h({ "cf-ipcountry": "T1" }), dev)).toMatchObject({ allowed: false, source: "cloudflare" });
    expect(evaluateGeo(h({ "cf-ipcountry": "FR" }), dev)).toMatchObject({ allowed: true, source: "cloudflare" });
  });

  it("unknown location: allowed in dev, blocked in production", () => {
    expect(evaluateGeo(h({}), dev)).toMatchObject({ country: null, allowed: true, source: "none" });
    expect(evaluateGeo(h({ "cf-ipcountry": "XX" }), prod)).toMatchObject({ country: null, allowed: false });
  });

  it("GEO_OVERRIDE_COUNTRY wins (dev testing of simulation mode)", () => {
    const g = evaluateGeo(h({ "x-vercel-ip-country": "DE" }), { geoOverrideCountry: "US", geoAllowUnknown: true });
    expect(g).toMatchObject({ country: "US", allowed: false, source: "override" });
  });
});
