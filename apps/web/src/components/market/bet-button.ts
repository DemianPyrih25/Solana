import { usdShort } from "@/lib/format";

/** Which flow the ticket's "Bet" runs (useBetAction().mode): "none" opens the gate first. */
export type BetButtonMode = "none" | "real" | "demo";

export interface BetButtonInput {
  readonly mode: BetButtonMode;
  readonly stake: number;
  readonly online: boolean;
  /** A fresh, unblocked live quote is on screen (never mock data). */
  readonly canBet: boolean;
  /** A flow is open or the gate is waiting on the user. */
  readonly busy: boolean;
}

export interface BetButtonView {
  readonly label: string;
  readonly disabled: boolean;
  /** Tooltip / accessible hint: what pressing it does. */
  readonly hint: string;
}

/**
 * The ticket's one button (05 "Bet Button", M4 action bar). User fix #2: it always reads "Bet $X"
 * and is pressable without a wallet; the wallet (or the demo) is asked for only on the press.
 * Demo mode says so on the button itself, so a demo bet is never mistaken for a real one.
 */
export function betButton({ mode, stake, online, canBet, busy }: BetButtonInput): BetButtonView {
  if (!online) return { label: "Offline · betting resumes when you’re back", disabled: true, hint: "You're offline." };
  const amount = usdShort(stake);
  if (mode === "demo") return { label: `Bet ${amount} · demo`, disabled: !canBet || busy, hint: "Demo bet on live prices: no real money." };
  if (mode === "real") return { label: `Bet ${amount}`, disabled: !canBet || busy, hint: "You review every amount before your wallet asks." };
  return { label: `Bet ${amount}`, disabled: !canBet || busy, hint: "Connect a wallet for a real bet, or try the demo." };
}
