/**
 * One-time Phoenix setup cost for a wallet's FIRST bet (PLAN D1, Phase 0 T3), measured read-only
 * from real Solana mainnet transactions on 2026-12-07 (getTransaction / getAccountInfo /
 * getMinimumBalanceForRentExemption on the public RPC). Nothing here is an estimate: each amount is
 * the rent-exempt minimum the account holds on chain today, and the current rent rate,
 * (128 + bytes) × 5,080 lamports, reproduces all three exactly.
 *
 * A wallet with no Phoenix trader account creates three accounts, and with Before's API onboarding
 * and bet transactions the wallet is the fee payer, so it pays their rent (D9; Phoenix's
 * send-register-ixs refuses a tx where its onboarder pays any lamports):
 *
 *   1. Cross-margin trader account (onboarding, RegisterTrader, default 128 max positions):
 *      5,360 bytes → 27,879,040 lamports.
 *      Source tx ryYDvBAwCxvpdFNLrtixSV41vhUkuaFPnRrVW1qAob9WWhPFdgyWRowtDS4tRXe5EBuzVCtXkHJoy6cNYVfnduF
 *      ("Trader registered successfully with 128 max positions"), account
 *      11sNAemsy1tQutLpQLpgjD3y6hhZhUdJn1pFU5hbr6L.
 *   2. Isolated child trader account (first isolated bet, RegisterTrader with 1 max position):
 *      280 bytes → 2,072,640 lamports.
 *      Source tx 5ntrwFbUXn38dwa2sti23k5M1CK1HRY2S5JJWuGGXnpPUg3mk25FMdzyR8FgDc7N4NiBDRBUiPrZRADPDZtjKDgj,
 *      account FeWzSBQQtVNSYJeK8AayVYq17HQ2FQmZ1mAyEZWsnvQf.
 *   3. Conditional-orders account (the bet's take-profit / stop-loss, CreateConditionalOrdersAccount):
 *      1,216 bytes → 6,827,520 lamports.
 *      Source tx 5GMHKtNU1JDPZ4ez2jzYicfJhMxknzwPBBzokqHvr4bnecZRcRSbFxw2dF1GDMC7XKXXWyxERbdc1wiNvU9jSq3K,
 *      account 17qKLJTy7FGCJV35R3St1K3mCZaY6TgfVy9xYgJsZAE (same layout as 5EWm9SvDgNGqcYMbTxicLyaPQJ19BFa2VGdHdG9VUrzQ
 *      created in tx 2 above).
 *
 * Total 36,779,200 lamports ≈ 0.0368 SOL, on top of the ordinary network fee. Later bets reuse the
 * accounts. Phoenix documents no way to close a trader account, so the rent is NOT described as
 * refundable anywhere (setupRefundable stays null).
 */

export interface SetupAccount {
  readonly name: string;
  readonly bytes: number;
  readonly lamports: number;
  /** Mainnet transaction that created a real account of this kind. */
  readonly sourceTx: string;
  readonly sourceAccount: string;
}

/** Lamports per byte of account data (incl. the 128-byte header) under the current rent rate. */
export const RENT_LAMPORTS_PER_BYTE = 5_080;
export const ACCOUNT_HEADER_BYTES = 128;

export const PHOENIX_SETUP_ACCOUNTS: readonly SetupAccount[] = [
  {
    name: "Phoenix cross-margin trader account",
    bytes: 5_360,
    lamports: 27_879_040,
    sourceTx: "ryYDvBAwCxvpdFNLrtixSV41vhUkuaFPnRrVW1qAob9WWhPFdgyWRowtDS4tRXe5EBuzVCtXkHJoy6cNYVfnduF",
    sourceAccount: "11sNAemsy1tQutLpQLpgjD3y6hhZhUdJn1pFU5hbr6L",
  },
  {
    name: "Isolated bet account",
    bytes: 280,
    lamports: 2_072_640,
    sourceTx: "5ntrwFbUXn38dwa2sti23k5M1CK1HRY2S5JJWuGGXnpPUg3mk25FMdzyR8FgDc7N4NiBDRBUiPrZRADPDZtjKDgj",
    sourceAccount: "FeWzSBQQtVNSYJeK8AayVYq17HQ2FQmZ1mAyEZWsnvQf",
  },
  {
    name: "Take-profit / stop-loss account",
    bytes: 1_216,
    lamports: 6_827_520,
    sourceTx: "5GMHKtNU1JDPZ4ez2jzYicfJhMxknzwPBBzokqHvr4bnecZRcRSbFxw2dF1GDMC7XKXXWyxERbdc1wiNvU9jSq3K",
    sourceAccount: "17qKLJTy7FGCJV35R3St1K3mCZaY6TgfVy9xYgJsZAE",
  },
];

export const FIRST_BET_SETUP_LAMPORTS = PHOENIX_SETUP_ACCOUNTS.reduce((s, a) => s + a.lamports, 0);
export const FIRST_BET_SETUP_SOL = FIRST_BET_SETUP_LAMPORTS / 1e9;

/**
 * Whether the ticket shows the one-time setup line:
 * - "needed": the connected wallet has no Phoenix trader account (GET /api/me/balance `registered: false`);
 * - "maybe": no real wallet yet (browsing or demo) or its state couldn't be read: shown as
 *   information for a first real bet;
 * - "none": the wallet is registered (or still loading, so the line doesn't flash).
 */
export type SetupState = "needed" | "maybe" | "none";

export function setupState(i: { wallet: string | null; registered: boolean | undefined; loading: boolean; error: boolean }): SetupState {
  if (!i.wallet) return "maybe";
  if (i.registered === false) return "needed";
  if (i.registered === true) return "none";
  if (i.loading) return "none";
  return i.error ? "maybe" : "none";
}

/** "≈ 0.037 SOL" (two significant digits keep it honest without false precision). */
export function setupSolText(sol: number = FIRST_BET_SETUP_SOL): string {
  return `≈ ${sol.toLocaleString("en-US", { maximumSignificantDigits: 2 })} SOL`;
}

/** "~$2.19" at the live SOL price, or null when the price is unknown. */
export function setupUsdText(solUsd: number | undefined, sol: number = FIRST_BET_SETUP_SOL): string | null {
  if (!solUsd || !(solUsd > 0)) return null;
  return `~$${(sol * solUsd).toFixed(2)}`;
}

/**
 * The ticket row's copy for a setup state (null = no row).
 * - "needed" (a connected wallet new to Phoenix): this row REPLACES the ticket's "Network ≈ $0.001"
 *   line (item 14), so pass that transaction's fee as `networkSol` and it is folded into the amount.
 * - "maybe": shown next to the ordinary Network line, worded as conditional.
 */
export function setupLine(
  state: SetupState,
  solUsd: number | undefined,
  networkSol = 0,
): { label: string; sub: string; value: string; valueSub: string; replacesNetwork: boolean } | null {
  if (state === "none") return null;
  const needed = state === "needed";
  const sol = FIRST_BET_SETUP_SOL + (needed ? Math.max(0, networkSol) : 0);
  const usdText = setupUsdText(solUsd, sol);
  return {
    label: "One-time setup",
    sub: needed
      ? networkSol > 0
        ? "First bet only · Solana rent for your Phoenix accounts + network fee"
        : "First bet only · Solana rent for your Phoenix accounts"
      : "First real bet, if your wallet is new to Phoenix",
    value: setupSolText(sol),
    valueSub: usdText ? `${usdText} · not from your stake` : "not from your stake",
    replacesNetwork: needed,
  };
}
