import { AccountRole, address, type Instruction } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { assembleAltAddresses, chunk, dedupe, userIndependentAccounts, type ExchangeSnapshotLike } from "./collect";

const A = (n: number) => `${n}`.padStart(2, "0") + "x"; // opaque labels for the pure assembly

const snapshot: ExchangeSnapshotLike = {
  exchange: {
    globalConfig: "GC",
    canonicalMint: "CM",
    usdcMint: "USDC",
    globalVault: "GV",
    perpAssetMap: "PAM",
    globalTraderIndex: ["GTI0", "GTI1"],
    activeTraderBuffer: ["ATB0"],
    withdrawQueue: "WQ",
  },
  markets: ["SOL", "ETH", "BTC", "XAU"].map((s) => ({ symbol: s, marketPubkey: `${s}-M`, splinePubkey: `${s}-S` })),
};
const pdas = { logAuthority: "LOG", emberState: "ES", emberVault: "EV", flightGlobalState: "FGS", builderState: "BS", builderTrader: "BT" };

describe("ALT address assembly", () => {
  it("includes programs, exchange accounts, PDAs and only the MVP markets", () => {
    const list = assembleAltAddresses(snapshot, pdas);
    const addrs = list.map((e) => e.address);
    expect(addrs).toEqual(expect.arrayContaining(["GC", "PAM", "GV", "WQ", "USDC", "CM", "GTI0", "GTI1", "ATB0", "LOG", "ES", "EV", "FGS", "BS", "BT"]));
    expect(addrs).toEqual(expect.arrayContaining(["SOL-M", "SOL-S", "ETH-M", "ETH-S", "BTC-M", "BTC-S"]));
    expect(addrs).not.toContain("XAU-M");
    expect(new Set(addrs).size).toBe(addrs.length);
    expect(list.filter((e) => e.label.startsWith("program ")).length).toBe(8);
  });

  it("fails loudly when an MVP market is missing", () => {
    expect(() => assembleAltAddresses({ ...snapshot, markets: [] }, pdas)).toThrow(/SOL missing/);
  });

  it("dedupes keeping the first label", () => {
    expect(dedupe([{ address: A(1), label: "a" }, { address: A(1), label: "b" }])).toEqual([{ address: A(1), label: "a" }]);
  });

  it("chunks for extend transactions", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(() => chunk([1], 0)).toThrow(RangeError);
  });

  it("keeps only accounts shared by both sample wallets, never signers", () => {
    const prog = address("EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih");
    const shared = address("SysvarRent111111111111111111111111111111111");
    const mk = (user: string, userPda: string): Instruction => ({
      programAddress: prog,
      accounts: [
        { address: address(user), role: AccountRole.WRITABLE_SIGNER },
        { address: address(userPda), role: AccountRole.WRITABLE },
        { address: shared, role: AccountRole.READONLY },
      ],
    });
    const a = mk("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", "SysvarC1ock11111111111111111111111111111111");
    const b = mk("4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T", "SysvarS1otHashes111111111111111111111111111");
    expect(userIndependentAccounts([a], [b])).toEqual([prog, shared]);
  });
});
