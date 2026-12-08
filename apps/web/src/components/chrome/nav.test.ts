import { describe, expect, it } from "vitest";
import { NAV, navActive, navItems } from "./nav";

describe("site nav (user fix #4)", () => {
  it("is Markets · My bets · Leaderboard · Proof · Profile, in that order", () => {
    expect(NAV.map((n) => n.label)).toEqual(["Markets", "My bets", "Leaderboard", "Proof", "Profile"]);
    expect(NAV.map((n) => n.href)).toEqual(["/markets", "/bets", "/leaderboard", "/proof", "/profile"]);
  });

  it("hides Leaderboard and Proof until a real mainnet bet exists (user fix #7)", () => {
    expect(navItems(false).map((n) => n.label)).toEqual(["Markets", "My bets", "Profile"]);
    expect(navItems(true)).toBe(NAV);
  });

  it("only My bets carries the open-bet badge", () => {
    expect(NAV.filter((n) => n.badge).map((n) => n.href)).toEqual(["/bets"]);
  });

  it("lights the right item", () => {
    const active = (path: string) => NAV.filter((n) => navActive(path, n)).map((n) => n.label);
    expect(active("/markets")).toEqual(["Markets"]);
    expect(active("/m/SOL")).toEqual(["Markets"]);
    expect(active("/bets/demo-abc")).toEqual(["My bets"]);
    expect(active("/proof")).toEqual(["Proof"]);
    expect(active("/profile")).toEqual(["Profile"]);
    expect(active("/")).toEqual([]);
    expect(active("/betsy")).toEqual([]);
  });
});
