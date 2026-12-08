/**
 * BetStore over the @before/db repository (PLAN §7.5): Postgres when DATABASE_URL is set,
 * embedded PGlite otherwise. Same contract as InMemoryBetStore (see ./store.ts):
 * - appendEvent dedupes on (betId, type, sig) for non-null sig (partial unique index);
 * - updateBet with `expect` is an atomic compare-and-set (single UPDATE … WHERE status IN …);
 * - insertBet writes no extra event; listBets is newest first.
 * Differences: walletsWithStatuses skips seed demo rows (fake wallets have nothing to reconcile);
 * markAlert needs an existing bet (foreign key).
 */
import type { BetRow, BetRowPatch, QuoteRow, Repository } from "@before/db";
import type { DataAccessor } from "../data";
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
import type { BetListQuery, BetPatch, BetStore } from "./store";

const numOrNull = (v: string | number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));
const strOrNull = (v: number | null | undefined): string | null | undefined => (v === undefined ? undefined : v === null ? null : String(v));

export function betRowToRecord(r: BetRow): BetRecord {
  return {
    id: r.id,
    code: r.code,
    wallet: r.wallet,
    symbol: r.symbol,
    direction: r.direction,
    upperTicks: Number(r.upperTicks),
    lowerTicks: Number(r.lowerTicks),
    tickUsd: Number(r.tickUsd ?? Number.NaN),
    stakeNative: r.stakeNative,
    lots: Number(r.lots),
    entryPrice: numOrNull(r.entryPrice),
    notional: r.notional,
    pEntry: r.pEntry,
    quoteId: r.quoteId,
    openSig: r.openSig,
    submitMode: r.submitMode,
    subaccountIndex: r.subaccountIndex,
    phoenixPositionId: r.phoenixPositionId,
    status: r.status,
    closeReason: r.closeReason,
    closeSig: r.closeSig,
    returnedNative: r.returnedNative,
    netPnl: numOrNull(r.netPnl),
    fees: numOrNull(r.fees),
    funding: numOrNull(r.funding),
    builderFeeEst: numOrNull(r.builderFeeEst),
    setupRentLamports: r.setupRentLamports,
    isCanary: r.isCanary,
    isDemo: r.isDemo,
    createdAt: r.createdAt,
    openedAt: r.openedAt,
    settledAt: r.settledAt,
  };
}

/** BetStore patch (numbers) → column patch (bigint ticks/lots, numeric strings). */
export function betPatchToRow(p: BetPatch): BetRowPatch {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined) continue;
    switch (k) {
      case "upperTicks":
      case "lowerTicks":
      case "lots":
        out[k] = BigInt(v as number);
        break;
      case "tickUsd":
      case "entryPrice":
      case "netPnl":
      case "fees":
      case "funding":
      case "builderFeeEst":
        out[k] = strOrNull(v as number | null);
        break;
      default:
        out[k] = v;
    }
  }
  return out as BetRowPatch;
}

function quoteRowToRecord(r: QuoteRow): BetQuoteRecord {
  return {
    id: r.id,
    wallet: r.wallet,
    symbol: r.symbol,
    direction: r.direction,
    upperTicks: Number(r.upperTicks),
    lowerTicks: Number(r.lowerTicks),
    stakeNative: r.stakeNative,
    mark: r.mark,
    p: r.p,
    lots: Number(r.lots),
    notional: r.notional,
    rWin: r.rWin,
    rWinMin: r.rWinMin,
    rLose: r.rLose,
    cost: r.cost,
    liqEst: r.liqEst,
    liqStress: r.liqStress,
    slExecTicks: Number(r.slExecTicks),
    params: (r.params ?? {}) as Record<string, unknown>,
    canary: r.canary,
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
  };
}

export class DbBetStore implements BetStore {
  constructor(
    private readonly data: DataAccessor,
    readonly kind: "postgres" | "pglite",
    private readonly now: () => number = Date.now,
  ) {}

  private repo(): Promise<Repository> {
    return this.data();
  }

  async insertQuote(q: BetQuoteRecord): Promise<void> {
    await (await this.repo()).upsertQuote({
      ...q,
      upperTicks: BigInt(q.upperTicks),
      lowerTicks: BigInt(q.lowerTicks),
      lots: BigInt(q.lots),
      slExecTicks: BigInt(q.slExecTicks),
    });
  }

  async getQuote(id: string): Promise<BetQuoteRecord | null> {
    const row = await (await this.repo()).getQuoteRecord(id);
    return row ? quoteRowToRecord(row) : null;
  }

  async insertBet(b: Omit<BetRecord, "id" | "code" | "createdAt"> & { id?: string; code?: string; createdAt?: Date }): Promise<BetRecord> {
    const row = await (await this.repo()).createBet({
      ...(b.id ? { id: b.id } : {}),
      ...(b.code ? { code: b.code } : {}),
      wallet: b.wallet,
      symbol: b.symbol,
      direction: b.direction,
      upperTicks: BigInt(b.upperTicks),
      lowerTicks: BigInt(b.lowerTicks),
      tickUsd: b.tickUsd,
      stakeNative: b.stakeNative,
      lots: BigInt(b.lots),
      pEntry: b.pEntry,
      notional: b.notional,
      entryPrice: b.entryPrice,
      quoteId: b.quoteId,
      openSig: b.openSig,
      submitMode: b.submitMode,
      subaccountIndex: b.subaccountIndex,
      phoenixPositionId: b.phoenixPositionId,
      status: b.status,
      closeReason: b.closeReason,
      closeSig: b.closeSig,
      returnedNative: b.returnedNative,
      netPnl: b.netPnl,
      fees: b.fees,
      funding: b.funding,
      builderFeeEst: b.builderFeeEst,
      setupRentLamports: b.setupRentLamports,
      isCanary: b.isCanary,
      isDemo: b.isDemo,
      openedAt: b.openedAt,
      settledAt: b.settledAt,
      createdAt: b.createdAt ?? new Date(this.now()),
      recordCreatedEvent: false,
    });
    return betRowToRecord(row);
  }

  async getBet(id: string): Promise<BetRecord | null> {
    const row = await (await this.repo()).getBet(id);
    return row ? betRowToRecord(row) : null;
  }

  async getBetByCode(code: string): Promise<BetRecord | null> {
    const row = await (await this.repo()).getBetByCode(code);
    return row ? betRowToRecord(row) : null;
  }

  async updateBet(id: string, patch: BetPatch, expect?: readonly BetStatus[]): Promise<BetRecord | null> {
    const row = await (await this.repo()).patchBet(id, betPatchToRow(patch), expect);
    return row ? betRowToRecord(row) : null;
  }

  async listBets(q: BetListQuery = {}): Promise<BetRecord[]> {
    const rows = await (await this.repo()).listBets(q);
    return rows.map(betRowToRecord);
  }

  async walletsWithStatuses(statuses: readonly BetStatus[]): Promise<string[]> {
    return (await this.repo()).walletsWithStatuses(statuses);
  }

  async appendEvent(e: { betId: string; type: string; payload?: Record<string, unknown> | null; sig?: string | null; at?: Date }): Promise<boolean> {
    return (await this.repo()).addBetEvent({ ...e, at: e.at ?? new Date(this.now()) });
  }

  async listEvents(betId: string): Promise<BetEventRecord[]> {
    const rows = await (await this.repo()).listBetEvents(betId);
    return rows.map((r) => ({
      id: Number(r.id),
      betId: r.betId,
      type: r.type,
      payload: (r.payload ?? null) as Record<string, unknown> | null,
      sig: r.sig,
      at: r.at,
    }));
  }

  async markAlert(betId: string, kind: string, at?: Date): Promise<boolean> {
    return (await this.repo()).markAlertSent(betId, kind, at ?? new Date(this.now()));
  }

  async upsertAttestation(a: AttestationRecord): Promise<void> {
    await (await this.repo()).recordAttestation({
      wallet: a.wallet,
      version: a.attestVersion,
      sig: a.attestSig,
      message: a.message,
      ipCountry: a.ipCountry,
      at: a.attestedAt,
    });
  }

  async getAttestation(wallet: string): Promise<AttestationRecord | null> {
    const u = await (await this.repo()).getUser(wallet);
    if (!u?.attestedAt || !u.attestSig) return null;
    return {
      wallet: u.wallet,
      attestedAt: u.attestedAt,
      attestVersion: u.attestVersion ?? "",
      attestSig: u.attestSig,
      ipCountry: u.ipCountry,
      message: u.attestMessage ?? "",
    };
  }

  async upsertTraderAccount(t: TraderAccountRecord): Promise<void> {
    await (await this.repo()).upsertTraderAccount(t);
  }

  async getTraderAccount(wallet: string): Promise<TraderAccountRecord | null> {
    const t = await (await this.repo()).getTraderAccount(wallet);
    return t ? { wallet: t.wallet, registeredVia: t.registeredVia, onboardSig: t.onboardSig, rentPaidLamports: t.rentPaidLamports, at: t.at } : null;
  }

  async insertAnalytics(events: readonly AnalyticsEventRecord[]): Promise<number> {
    return (await this.repo()).recordEvents(events);
  }

  async insertIncident(i: OpsIncidentRecord): Promise<void> {
    await (await this.repo()).recordIncident(i);
  }

  async listIncidents(limit = 100): Promise<OpsIncidentRecord[]> {
    const rows = await (await this.repo()).listIncidents({ limit });
    return rows.map((r) => ({ kind: r.kind, betId: r.betId, detail: (r.detail ?? null) as Record<string, unknown> | null, at: r.at }));
  }
}
