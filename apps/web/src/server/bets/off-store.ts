/**
 * BetStore for dbMode "off" (../db-mode.ts): the demo-only deploy with no database. Every read is
 * the empty answer an empty database gives (no bets, no quotes, no attestations), so the public
 * pages show their normal "no real bets yet" state. Analytics are dropped. Every write throws the
 * 503 REAL_BETS_DISABLED error; the real-bet routes refuse before they get here anyway.
 */
import { realBetsDisabled } from "../db-mode";
import type { BetStore } from "./store";

const refuse = async (): Promise<never> => {
  throw realBetsDisabled();
};

export class OffBetStore implements BetStore {
  readonly kind = "off" as const;

  insertQuote = refuse;
  async getQuote() {
    return null;
  }

  insertBet = refuse;
  async getBet() {
    return null;
  }
  async getBetByCode() {
    return null;
  }
  updateBet = refuse;
  async listBets() {
    return [];
  }
  async walletsWithStatuses() {
    return [];
  }

  appendEvent = refuse;
  async listEvents() {
    return [];
  }

  markAlert = refuse;

  upsertAttestation = refuse;
  async getAttestation() {
    return null;
  }

  upsertTraderAccount = refuse;
  async getTraderAccount() {
    return null;
  }

  /** Dropped: analytics never break a request (and there is nowhere to keep them). */
  async insertAnalytics() {
    return 0;
  }
  insertIncident = refuse;
  async listIncidents() {
    return [];
  }
}
