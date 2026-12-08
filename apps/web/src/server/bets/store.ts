/**
 * Persistence for the bet lifecycle (PLAN §7.5). Routes and services talk to this interface only.
 *
 * `InMemoryBetStore` backs tests and local dev without a database. The Postgres implementation
 * (packages/db repository, with the embedded PGlite fallback when DATABASE_URL is unset) plugs in
 * through `ServerDeps.store` without touching routes.
 *
 * Idempotency rules (PLAN §7.6): `appendEvent` with a non-null `sig` inserts at most one event per
 * (betId, type, sig) and reports whether it inserted; `updateBet` with `expect` is a compare-and-set
 * on status so two reconcilers cannot both settle one bet.
 */
import { randomUUID } from "node:crypto";
import type {
  AnalyticsEventRecord,
  AttestationRecord,
  BetEventRecord,
  BetQuoteRecord,
  BetRecord,
  BetStatus,
  OpsIncidentRecord,
  TraderAccountRecord,
} from "./model";

export type BetPatch = Partial<Omit<BetRecord, "id" | "code" | "wallet" | "createdAt">>;

export interface BetListQuery {
  statuses?: readonly BetStatus[];
  wallet?: string;
  symbol?: string;
  includeCanary?: boolean;
  includeDemo?: boolean;
  /** Only bets confirmed on chain (opened_at set). */
  onChainOnly?: boolean;
  limit?: number;
}

export interface BetStore {
  /** "off": no database (dbMode "off", ../db-mode.ts): empty reads, refused writes. */
  readonly kind: "memory" | "postgres" | "pglite" | "off";

  insertQuote(q: BetQuoteRecord): Promise<void>;
  getQuote(id: string): Promise<BetQuoteRecord | null>;

  /** Inserts a bet; `id`/`code` are generated when absent. Throws on a duplicate code. */
  insertBet(b: Omit<BetRecord, "id" | "code" | "createdAt"> & { id?: string; code?: string; createdAt?: Date }): Promise<BetRecord>;
  getBet(id: string): Promise<BetRecord | null>;
  getBetByCode(code: string): Promise<BetRecord | null>;
  /**
   * Applies `patch`. With `expect`, only when the current status is one of them (compare-and-set);
   * returns the updated record, or null when the bet is missing or the status did not match.
   */
  updateBet(id: string, patch: BetPatch, expect?: readonly BetStatus[]): Promise<BetRecord | null>;
  /** Newest first (created_at desc). */
  listBets(q?: BetListQuery): Promise<BetRecord[]>;
  /** Wallets that own at least one bet in these statuses (cron: who to reconcile). */
  walletsWithStatuses(statuses: readonly BetStatus[]): Promise<string[]>;

  /** Returns false (and inserts nothing) when an event with the same (betId, type, sig) exists and sig is non-null. */
  appendEvent(e: { betId: string; type: string; payload?: Record<string, unknown> | null; sig?: string | null; at?: Date }): Promise<boolean>;
  listEvents(betId: string): Promise<BetEventRecord[]>;

  /** First time only per (betId, kind) → true (alerts_sent). */
  markAlert(betId: string, kind: string, at?: Date): Promise<boolean>;

  upsertAttestation(a: AttestationRecord): Promise<void>;
  getAttestation(wallet: string): Promise<AttestationRecord | null>;

  upsertTraderAccount(t: TraderAccountRecord): Promise<void>;
  getTraderAccount(wallet: string): Promise<TraderAccountRecord | null>;

  insertAnalytics(events: readonly AnalyticsEventRecord[]): Promise<number>;
  insertIncident(i: OpsIncidentRecord): Promise<void>;
  listIncidents(limit?: number): Promise<OpsIncidentRecord[]>;
}

const CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

/** Short share code for /b/{code} (§5.2 F10): 8 chars, no look-alikes. */
export function newBetCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export class InMemoryBetStore implements BetStore {
  readonly kind = "memory" as const;
  private readonly quotes = new Map<string, BetQuoteRecord>();
  private readonly bets = new Map<string, BetRecord>();
  private readonly events: BetEventRecord[] = [];
  private readonly alerts = new Set<string>();
  private readonly attestations = new Map<string, AttestationRecord>();
  private readonly traders = new Map<string, TraderAccountRecord>();
  readonly analytics: AnalyticsEventRecord[] = [];
  readonly incidents: OpsIncidentRecord[] = [];
  private seq = 0;

  constructor(private readonly now: () => number = Date.now) {}

  async insertQuote(q: BetQuoteRecord) {
    this.quotes.set(q.id, structuredClone(q));
  }
  async getQuote(id: string) {
    const q = this.quotes.get(id);
    return q ? structuredClone(q) : null;
  }

  async insertBet(b: Omit<BetRecord, "id" | "code" | "createdAt"> & { id?: string; code?: string; createdAt?: Date }) {
    const rec: BetRecord = { ...b, id: b.id ?? randomUUID(), code: b.code ?? newBetCode(), createdAt: b.createdAt ?? new Date(this.now()) };
    if ([...this.bets.values()].some((x) => x.code === rec.code)) throw new Error(`duplicate bet code ${rec.code}`);
    if (this.bets.has(rec.id)) throw new Error(`duplicate bet id ${rec.id}`);
    this.bets.set(rec.id, structuredClone(rec));
    return structuredClone(rec);
  }
  async getBet(id: string) {
    const b = this.bets.get(id);
    return b ? structuredClone(b) : null;
  }
  async getBetByCode(code: string) {
    for (const b of this.bets.values()) if (b.code === code) return structuredClone(b);
    return null;
  }
  async updateBet(id: string, patch: BetPatch, expect?: readonly BetStatus[]) {
    const b = this.bets.get(id);
    if (!b) return null;
    if (expect && !expect.includes(b.status)) return null;
    const next = { ...b, ...patch };
    this.bets.set(id, structuredClone(next));
    return structuredClone(next);
  }
  async listBets(q: BetListQuery = {}) {
    const out = [...this.bets.values()]
      .filter((b) => !q.statuses || q.statuses.includes(b.status))
      .filter((b) => !q.wallet || b.wallet === q.wallet)
      .filter((b) => !q.symbol || b.symbol === q.symbol)
      .filter((b) => q.includeCanary !== false || !b.isCanary)
      .filter((b) => q.includeDemo === true || !b.isDemo)
      .filter((b) => !q.onChainOnly || b.openedAt !== null)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return structuredClone(q.limit ? out.slice(0, q.limit) : out);
  }
  async walletsWithStatuses(statuses: readonly BetStatus[]) {
    return [...new Set([...this.bets.values()].filter((b) => statuses.includes(b.status)).map((b) => b.wallet))];
  }

  async appendEvent(e: { betId: string; type: string; payload?: Record<string, unknown> | null; sig?: string | null; at?: Date }) {
    const sig = e.sig ?? null;
    if (sig !== null && this.events.some((x) => x.betId === e.betId && x.type === e.type && x.sig === sig)) return false;
    this.events.push({ id: ++this.seq, betId: e.betId, type: e.type, payload: e.payload ?? null, sig, at: e.at ?? new Date(this.now()) });
    return true;
  }
  async listEvents(betId: string) {
    return structuredClone(this.events.filter((e) => e.betId === betId));
  }

  async markAlert(betId: string, kind: string) {
    const k = `${betId}|${kind}`;
    if (this.alerts.has(k)) return false;
    this.alerts.add(k);
    return true;
  }

  async upsertAttestation(a: AttestationRecord) {
    this.attestations.set(a.wallet, structuredClone(a));
  }
  async getAttestation(wallet: string) {
    const a = this.attestations.get(wallet);
    return a ? structuredClone(a) : null;
  }

  async upsertTraderAccount(t: TraderAccountRecord) {
    this.traders.set(t.wallet, structuredClone(t));
  }
  async getTraderAccount(wallet: string) {
    const t = this.traders.get(wallet);
    return t ? structuredClone(t) : null;
  }

  async insertAnalytics(events: readonly AnalyticsEventRecord[]) {
    this.analytics.push(...structuredClone(events));
    if (this.analytics.length > 50_000) this.analytics.splice(0, this.analytics.length - 50_000);
    return events.length;
  }
  async insertIncident(i: OpsIncidentRecord) {
    this.incidents.push(structuredClone(i));
  }
  async listIncidents(limit = 100) {
    return structuredClone(this.incidents.slice(-limit).reverse());
  }
}
