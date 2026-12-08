import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { BET_STATUSES, alertsSent, bets, createDb, quotes, schema, users } from "./index";

describe("@before/db client", () => {
  it("creates a postgres client without connecting", () => {
    const db = createDb("postgres://user:pass@127.0.0.1:5432/before_test");
    expect(typeof db.select).toBe("function");
  });
});

describe("schema (PLAN §7.5)", () => {
  it("defines every table of the data model", () => {
    const names = Object.values(schema)
      .filter((v) => typeof v === "object" && v !== null && Symbol.for("drizzle:IsDrizzleTable") in v)
      .map((t) => getTableConfig(t as typeof users).name)
      .sort();
    expect(names).toEqual(
      [
        "alerts_sent",
        "bet_events",
        "bets",
        "builder_fees",
        "events",
        "markets",
        "ops_incidents",
        "quotes",
        "shares",
        "trader_accounts",
        "users",
      ].sort(),
    );
  });

  it("bets has the §7.5 columns and §4.9 statuses", () => {
    const cols = getTableConfig(bets).columns.map((c) => c.name);
    for (const c of [
      "id", "code", "wallet", "symbol", "direction", "upper_ticks", "lower_ticks", "stake_native", "lots",
      "entry_price", "notional", "p_entry", "quote_id", "open_sig", "submit_mode", "subaccount_index",
      "phoenix_position_id", "status", "close_reason", "close_sig", "returned_native", "net_pnl", "fees",
      "funding", "builder_fee_est", "setup_rent_lamports", "is_canary", "opened_at", "settled_at",
    ]) {
      expect(cols).toContain(c);
    }
    expect(BET_STATUSES).toContain("PENDING_UNKNOWN");
    expect(BET_STATUSES).toHaveLength(18);
  });

  it("quotes stores ticks and native stake as bigint", () => {
    const cfg = getTableConfig(quotes);
    const byName = new Map(cfg.columns.map((c) => [c.name, c]));
    for (const c of ["upper_ticks", "lower_ticks", "stake_native", "lots", "sl_exec_ticks"]) {
      expect(byName.get(c)?.getSQLType()).toBe("bigint");
    }
  });

  it("alerts_sent is unique on (bet_id, kind)", () => {
    const pk = getTableConfig(alertsSent).primaryKeys[0];
    expect(pk?.columns.map((c) => c.name)).toEqual(["bet_id", "kind"]);
  });
});
