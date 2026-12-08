import { signBytes, type KeyPairSigner } from "@solana/kit";
import type { Wallet, WalletAccount as StdAccount } from "@wallet-standard/base";
import { describe, expect, it } from "vitest";
import { newWallet, sigOf, signWireTx } from "../../server/__fixtures__/chain";
import { decodeWireTransaction, verifyEd25519 } from "../../server/chain/tx";
import { unsignedTx } from "../bet-flow/test-helpers";
import { browseDeepLink, detectPlatform } from "./deeplinks";
import { base64ToBytes, bytesToBase64 } from "./encoding";
import { inspectTransaction, UnsafeTransactionError, verifyTransactionForWallet } from "./inspect";
import { isSolanaBettingWallet, sortConnectors, submitModeFor, toConnector, walletId, WalletRequestError } from "./standard";

/** A wallet-standard wallet backed by a throwaway in-memory keypair (never stored, never on chain). */
function fakeStandardWallet(kp: KeyPairSigner, o: { name?: string; signAndSend?: boolean; reject?: boolean; chains?: string[] } = {}) {
  const account: StdAccount = { address: kp.address, publicKey: new Uint8Array(32), chains: ["solana:mainnet"], features: [], label: "Main" };
  const seen: { chain?: string; method: string }[] = [];
  const listeners: ((p: { accounts?: readonly StdAccount[] }) => void)[] = [];
  const reject = () => {
    if (o.reject) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
  };
  const features: Record<string, unknown> = {
    "standard:connect": {
      version: "1.0.0",
      connect: async (input?: { silent?: boolean }) => {
        seen.push({ method: input?.silent ? "connect:silent" : "connect" });
        reject();
        return { accounts: [account] };
      },
    },
    "standard:disconnect": { version: "1.0.0", disconnect: async () => void seen.push({ method: "disconnect" }) },
    "standard:events": {
      version: "1.0.0",
      on: (_e: "change", l: (p: { accounts?: readonly StdAccount[] }) => void) => {
        listeners.push(l);
        return () => undefined;
      },
    },
    "solana:signMessage": {
      version: "1.0.0",
      signMessage: async ({ message }: { message: Uint8Array }) => {
        reject();
        return [{ signedMessage: message, signature: new Uint8Array(await signBytes(kp.keyPair.privateKey, message)) }];
      },
    },
    "solana:signTransaction": {
      version: "1.0.0",
      supportedTransactionVersions: [0],
      signTransaction: async ({ transaction, chain }: { transaction: Uint8Array; chain?: string }) => {
        seen.push({ method: "signTransaction", ...(chain ? { chain } : {}) });
        reject();
        const signed = await signWireTx(kp, bytesToBase64(transaction));
        return [{ signedTransaction: base64ToBytes(signed) }];
      },
    },
  };
  if (o.signAndSend) {
    features["solana:signAndSendTransaction"] = {
      version: "1.0.0",
      supportedTransactionVersions: [0],
      signAndSendTransaction: async ({ transaction, chain }: { transaction: Uint8Array; chain: string }) => {
        seen.push({ method: "signAndSend", chain });
        const signed = await signWireTx(kp, bytesToBase64(transaction));
        return [{ signature: base64ToBytes(signed).subarray(1, 65) }];
      },
    };
  }
  const wallet = {
    version: "1.0.0",
    name: o.name ?? "Solflare",
    icon: "data:image/svg+xml;base64,PHN2Zy8+",
    chains: o.chains ?? ["solana:mainnet", "solana:devnet"],
    features,
    accounts: [account],
  } as unknown as Wallet;
  return { wallet, seen, emit: (accounts: readonly StdAccount[]) => listeners.forEach((l) => l({ accounts })) };
}

describe("wallet-standard connector", () => {
  it("connects, signs a message and a transaction on solana:mainnet", async () => {
    const kp = await newWallet();
    const { wallet, seen } = fakeStandardWallet(kp);
    const c = toConnector(wallet);
    expect(c.id).toBe("solflare");
    expect(c.canSignMessage).toBe(true);
    expect(await c.connect()).toEqual({ address: kp.address, label: "Main" });

    const msg = new TextEncoder().encode("Before wants you to confirm");
    const sig = await c.signMessage(msg);
    expect(verifyEd25519(kp.address, msg, sig)).toBe(true);

    const tx = unsignedTx(kp.address, { memo: "before:v1:x" });
    const signed = decodeWireTransaction(await c.signTransaction(tx));
    expect(verifyEd25519(kp.address, signed.messageBytes, signed.signatures[0]!.signature!)).toBe(true);
    expect(seen.find((s) => s.method === "signTransaction")?.chain).toBe("solana:mainnet");
    expect(c.signAndSendTransaction).toBeUndefined();
  });

  it("Phantom-style signAndSend returns the base58 signature", async () => {
    const kp = await newWallet();
    const { wallet } = fakeStandardWallet(kp, { name: "Phantom", signAndSend: true });
    const c = toConnector(wallet);
    await c.connect();
    const tx = unsignedTx(kp.address);
    expect(await c.signAndSendTransaction!(tx)).toBe(sigOf(await signWireTx(kp, tx)));
    expect(submitModeFor(c)).toBe("signature");
  });

  it("silent reconnect passes {silent:true}", async () => {
    const kp = await newWallet();
    const { wallet, seen } = fakeStandardWallet(kp);
    await toConnector(wallet).connect({ silent: true });
    expect(seen[0]?.method).toBe("connect:silent");
  });

  it("wraps rejections with the wallet's code", async () => {
    const kp = await newWallet();
    const c = toConnector(fakeStandardWallet(kp, { reject: true }).wallet);
    const err = await c.connect().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WalletRequestError);
    expect((err as WalletRequestError).code).toBe(4001);
  });

  it("follows account switches and disconnects from the wallet", async () => {
    const kp = await newWallet();
    const other = await newWallet();
    const f = fakeStandardWallet(kp);
    const c = toConnector(f.wallet);
    await c.connect();
    const got: (string | null)[] = [];
    c.onChange!((a) => got.push(a?.address ?? null));
    f.emit([{ address: other.address, publicKey: new Uint8Array(32), chains: ["solana:mainnet"], features: [] }]);
    f.emit([]);
    expect(got).toEqual([other.address, null]);
  });

  it("only offers Solana wallets that can connect and sign transactions", async () => {
    const kp = await newWallet();
    expect(isSolanaBettingWallet(fakeStandardWallet(kp).wallet)).toBe(true);
    expect(isSolanaBettingWallet(fakeStandardWallet(kp, { chains: ["ethereum:1"] }).wallet)).toBe(false);
  });

  it("orders Solflare, Phantom, Backpack, then the rest", () => {
    const list = ["Glow", "Backpack", "Phantom", "Alpha", "Solflare"].map((name) => ({ id: walletId(name), name }));
    expect(sortConnectors(list).map((c) => c.name)).toEqual(["Solflare", "Phantom", "Backpack", "Alpha", "Glow"]);
  });

  it("D10: only Phantom uses signAndSend; everyone else signs and the server sends", () => {
    const fn = async () => "";
    expect(submitModeFor({ id: "phantom", signAndSendTransaction: fn })).toBe("signature");
    expect(submitModeFor({ id: "phantom" })).toBe("signedTx");
    expect(submitModeFor({ id: "solflare", signAndSendTransaction: fn })).toBe("signedTx");
    expect(submitModeFor({ id: "backpack", signAndSendTransaction: fn })).toBe("signedTx");
  });
});

describe("transaction check before signing (§7.8)", () => {
  it("reads programs, fee payer, signers and memo", async () => {
    const kp = await newWallet();
    const t = inspectTransaction(unsignedTx(kp.address, { memo: "before:v1:abc" }));
    expect(t.feePayer).toBe(kp.address);
    expect(t.signers).toEqual([kp.address]);
    expect(t.programLabels).toEqual(["ComputeBudget", "Flight", "Memo"]);
    expect(t.memos).toEqual(["before:v1:abc"]);
  });

  it("refuses unknown programs, other fee payers, extra signers, missing memo, garbage", async () => {
    const kp = await newWallet();
    const other = (await newWallet()).address;
    const ok = unsignedTx(kp.address, { memo: "before:v1:abc" });
    expect(() => verifyTransactionForWallet(ok, kp.address, { memo: "before:v1:abc" })).not.toThrow();
    const bad = [
      () => verifyTransactionForWallet(unsignedTx(kp.address, { program: "Stake11111111111111111111111111111111111111" }), kp.address),
      () => verifyTransactionForWallet(ok, other),
      () => verifyTransactionForWallet(unsignedTx(kp.address, { extraSigner: other }), kp.address),
      () => verifyTransactionForWallet(ok, kp.address, { memo: "before:v1:zzz" }),
      () => verifyTransactionForWallet("not base64!!", kp.address),
      () => verifyTransactionForWallet(bytesToBase64(new Uint8Array(1300)), kp.address),
    ];
    for (const f of bad) expect(f).toThrow(UnsafeTransactionError);
    expect(() => verifyTransactionForWallet(unsignedTx(kp.address, { extraSigner: other }), kp.address, { extraSigners: [other] })).not.toThrow();
    expect(() => verifyTransactionForWallet(unsignedTx(kp.address, { extraSigner: other }), kp.address, { extraSigners: { count: 1 } })).not.toThrow();
  });
});

describe("mobile deep links (§7.1)", () => {
  it("detects phones, including iPadOS desktop UAs", () => {
    expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("ios");
    expect(detectPlatform("Mozilla/5.0 (Linux; Android 15; Pixel 9)")).toBe("android");
    expect(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe("ios");
    expect(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe("desktop");
  });

  it("builds the Solflare and Phantom browse links with the encoded page URL", () => {
    const page = "https://before.example/m/SOL?u=70&l=58";
    expect(browseDeepLink("solflare", page)).toBe(
      "https://solflare.com/ul/v1/browse/https%3A%2F%2Fbefore.example%2Fm%2FSOL%3Fu%3D70%26l%3D58?ref=https%3A%2F%2Fbefore.example",
    );
    expect(browseDeepLink("phantom", page, "https://before.example")).toBe(
      "https://phantom.com/ul/browse/https%3A%2F%2Fbefore.example%2Fm%2FSOL%3Fu%3D70%26l%3D58?ref=https%3A%2F%2Fbefore.example",
    );
  });
});

describe("encoding", () => {
  it("round-trips base64", () => {
    const b = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251);
    expect(Array.from(base64ToBytes(bytesToBase64(b)))).toEqual(Array.from(b));
    expect(bytesToBase64(new Uint8Array([1, 2, 3]))).toBe(Buffer.from([1, 2, 3]).toString("base64"));
  });
});
