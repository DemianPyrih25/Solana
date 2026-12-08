/**
 * The real-bet switch (user fix #10). Until the hackathon is over the UI never reaches a real
 * transaction: "Bet" and "Connect wallet" end on "Real bets go live after the hackathon. Try the
 * demo meanwhile." and the demo continues the bet. The real flow (wallet → attestation →
 * BetFlowController, real cash-out) stays intact behind this one flag:
 *
 *   NEXT_PUBLIC_REAL_BETS=1   (also "true" | "yes" | "on") → real bets on. Default: off.
 *
 * NEXT_PUBLIC_* is inlined at build time, so flipping it needs a rebuild / dev restart.
 */
export function realBetsFrom(raw: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes((raw ?? "").trim().toLowerCase());
}

export const REAL_BETS: boolean = realBetsFrom(process.env.NEXT_PUBLIC_REAL_BETS);

/** The one message every real-bet entry point shows while the flag is off. */
export const REAL_BETS_SOON = "Real bets go live after the hackathon. Try the demo meanwhile.";
