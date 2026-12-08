/**
 * wallet-standard → {@link WalletConnector} (PLAN §5.2 F1, §7.1, D10). Every Solana wallet that
 * registers with wallet-standard (Solflare, Phantom, Backpack, Glow, …) shows up here; nothing is
 * wallet-specific except the sort order (Solflare first) and Phantom's submit path
 * (signAndSendTransaction, D10).
 *
 * The connector never builds or alters a transaction: it hands the server-built bytes to the
 * wallet and returns what the wallet gives back. Callers run `verifyTransactionForWallet` (./inspect)
 * before signing.
 */
import {
  SolanaSignAndSendTransaction,
  SolanaSignMessage,
  SolanaSignTransaction,
  type SolanaSignAndSendTransactionFeature,
  type SolanaSignMessageFeature,
  type SolanaSignTransactionFeature,
} from "@solana/wallet-standard-features";
import type { IdentifierString, Wallet, WalletAccount as StandardAccount } from "@wallet-standard/base";
import {
  StandardConnect,
  StandardDisconnect,
  StandardEvents,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
  type StandardEventsFeature,
} from "@wallet-standard/features";
import { base64ToBytes, bytesToBase58, bytesToBase64 } from "./encoding";
import type { WalletAccount, WalletConnector } from "./types";

export const SOLANA_MAINNET: IdentifierString = "solana:mainnet";

/** Known wallets, in the order we offer them (Solflare first, §5.2 F1). */
export const KNOWN_WALLETS = [
  { id: "solflare", name: "Solflare", installUrl: "https://solflare.com/download" },
  { id: "phantom", name: "Phantom", installUrl: "https://phantom.com/download" },
  { id: "backpack", name: "Backpack", installUrl: "https://backpack.app/downloads" },
] as const;

export type KnownWalletId = (typeof KNOWN_WALLETS)[number]["id"];

/** "Solflare" → "solflare", "Backpack Wallet" → "backpack-wallet". */
export function walletId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function rank(id: string): number {
  const i = KNOWN_WALLETS.findIndex((w) => id === w.id || id.startsWith(`${w.id}-`));
  return i === -1 ? KNOWN_WALLETS.length : i;
}

/** Solflare, Phantom, Backpack, then everything else alphabetically. */
export function sortConnectors<T extends { id: string; name: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
}

/** A wallet we can bet with: Solana mainnet + connect + signTransaction. */
export function isSolanaBettingWallet(w: Wallet): boolean {
  const f = w.features as Record<string, unknown>;
  const onSolana = w.chains.some((c) => c === SOLANA_MAINNET || c.startsWith("solana:"));
  return onSolana && StandardConnect in f && SolanaSignTransaction in f;
}

/** Wallets reject with code 4001 (EIP-1193 style) or a message; we keep the code for the UI. */
export class WalletRequestError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "WalletRequestError";
  }
}

function wrap(err: unknown): WalletRequestError {
  if (err instanceof WalletRequestError) return err;
  const e = err as { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } } | null;
  const code = typeof e?.code === "number" ? e.code : typeof e?.error?.code === "number" ? e.error.code : null;
  const message = typeof e?.message === "string" ? e.message : typeof e?.error?.message === "string" ? e.error.message : String(err);
  return new WalletRequestError(message, code, err);
}

function toAccount(a: StandardAccount, walletName: string): WalletAccount {
  return { address: a.address, label: a.label ?? walletName };
}

/**
 * Wraps one wallet-standard wallet. The connector remembers the account it connected with; the
 * provider follows `standard:events` changes (account switch, disconnect) through `onChange`.
 */
export function toConnector(wallet: Wallet): WalletConnector {
  const id = walletId(wallet.name);
  let current: StandardAccount | null = null;
  const features = () => wallet.features as Partial<
    StandardConnectFeature &
      StandardDisconnectFeature &
      StandardEventsFeature &
      SolanaSignTransactionFeature &
      SolanaSignAndSendTransactionFeature &
      SolanaSignMessageFeature
  >;
  const chain = (): IdentifierString => (wallet.chains.includes(SOLANA_MAINNET) ? SOLANA_MAINNET : (wallet.chains.find((c) => c.startsWith("solana:")) ?? SOLANA_MAINNET));
  const account = (): StandardAccount => {
    const a = current ?? wallet.accounts[0] ?? null;
    if (!a) throw new WalletRequestError("Wallet is not connected", null);
    return a;
  };
  const pick = (accounts: readonly StandardAccount[]): StandardAccount | null =>
    accounts.find((a) => a.chains.some((c) => c.startsWith("solana:"))) ?? accounts[0] ?? null;

  const hasSignAndSend = SolanaSignAndSendTransaction in wallet.features;
  const hasSignMessage = SolanaSignMessage in wallet.features;

  const connector: WalletConnector = {
    id,
    name: wallet.name,
    icon: wallet.icon,
    installed: true,
    canSignMessage: hasSignMessage,
    async connect(opts) {
      const f = features()[StandardConnect];
      if (!f) throw new WalletRequestError(`${wallet.name} can't connect here`, null);
      try {
        const res = await f.connect(opts?.silent ? { silent: true } : undefined);
        const a = pick(res.accounts) ?? pick(wallet.accounts);
        if (!a) throw new WalletRequestError("No account was shared", null);
        current = a;
        return toAccount(a, wallet.name);
      } catch (err) {
        throw wrap(err);
      }
    },
    async disconnect() {
      current = null;
      await features()[StandardDisconnect]?.disconnect();
    },
    async signMessage(message) {
      const f = features()[SolanaSignMessage];
      if (!f) throw new WalletRequestError(`${wallet.name} can't sign messages. Try Solflare or Phantom.`, null);
      try {
        const [out] = await f.signMessage({ account: account(), message });
        if (!out) throw new WalletRequestError("The wallet returned no signature", null);
        return out.signature;
      } catch (err) {
        throw wrap(err);
      }
    },
    async signTransaction(txBase64) {
      const f = features()[SolanaSignTransaction];
      if (!f) throw new WalletRequestError(`${wallet.name} can't sign transactions`, null);
      try {
        const [out] = await f.signTransaction({ account: account(), transaction: base64ToBytes(txBase64), chain: chain() });
        if (!out) throw new WalletRequestError("The wallet returned no transaction", null);
        return bytesToBase64(out.signedTransaction);
      } catch (err) {
        throw wrap(err);
      }
    },
    onChange(listener) {
      const f = features()[StandardEvents];
      if (!f) return () => undefined;
      return f.on("change", (props) => {
        if (!props.accounts) return;
        const next = props.accounts.length === 0 ? null : (props.accounts.find((a) => a.address === current?.address) ?? pick(props.accounts));
        current = next;
        listener(next ? toAccount(next, wallet.name) : null);
      });
    },
  };

  if (hasSignAndSend) {
    connector.signAndSendTransaction = async (txBase64) => {
      const f = features()[SolanaSignAndSendTransaction];
      if (!f) throw new WalletRequestError(`${wallet.name} can't send transactions`, null);
      try {
        const [out] = await f.signAndSendTransaction({
          account: account(),
          transaction: base64ToBytes(txBase64),
          chain: chain(),
          options: { commitment: "confirmed", skipPreflight: false },
        });
        if (!out) throw new WalletRequestError("The wallet returned no signature", null);
        return bytesToBase58(out.signature);
      } catch (err) {
        throw wrap(err);
      }
    };
  }
  return connector;
}

/**
 * D10: Phantom recommends signAndSendTransaction, so Phantom sends and we post the signature.
 * Every other wallet signs and our server sends (and rebroadcasts until confirmed).
 */
export function submitModeFor(c: Pick<WalletConnector, "id" | "signAndSendTransaction">): "signature" | "signedTx" {
  const phantom = c.id === "phantom" || c.id.startsWith("phantom-");
  return phantom && typeof c.signAndSendTransaction === "function" ? "signature" : "signedTx";
}
