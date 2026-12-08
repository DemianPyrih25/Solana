/**
 * The wallet seam (PLAN §5.2 F1, §7.1, D10). ./standard.ts turns every wallet-standard wallet
 * (Solflare first, then Phantom, Backpack, others) into a {@link WalletConnector}; <WalletProvider>
 * discovers them. Tests pass mock connectors. The UI only ever sees these types.
 *
 * Transactions cross this boundary as base64 wire bytes built by our server (/api/bets); the
 * client never builds or alters them. §7.8: before signing, run `checkTransactionPrograms(txBase64)`
 * from @before/core and refuse when `ok` is false or it throws (unreadable transaction).
 */

export interface WalletAccount {
  /** Base58 public key. */
  readonly address: string;
  /** Wallet-provided label, if any. */
  readonly label?: string;
}

export interface WalletConnector {
  /** Stable id, e.g. "solflare", "phantom", "backpack". */
  readonly id: string;
  readonly name: string;
  /** data: URL from the wallet-standard `icon`. */
  readonly icon?: string;
  /** Detected in this browser (wallet-standard registered). */
  readonly installed: boolean;
  /** `silent`: reconnect only if the wallet already trusts this site (no popup). */
  connect(opts?: { silent?: boolean }): Promise<WalletAccount>;
  disconnect(): Promise<void>;
  /** False when the wallet has no signMessage (the attestation needs it). Absent = unknown/yes. */
  readonly canSignMessage?: boolean;
  /** Account switched (new account) or disconnected in the wallet (null). Returns unsubscribe. */
  onChange?(listener: (account: WalletAccount | null) => void): () => void;
  /** SIWS-style attestation message (F1). Returns the signature bytes. */
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  /** Signs without sending; the server submits (non-Phantom path, D10). Returns signed base64. */
  signTransaction(txBase64: string): Promise<string>;
  /** Phantom path (D10): the wallet sends; returns the base58 signature. */
  signAndSendTransaction?(txBase64: string): Promise<string>;
}

export type WalletStatus = "disconnected" | "connecting" | "connected" | "error";

export interface WalletState {
  readonly status: WalletStatus;
  readonly account: WalletAccount | null;
  readonly connector: WalletConnector | null;
  readonly error: string | null;
}
