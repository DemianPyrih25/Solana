/** CLI options for spike-bet.ts (node:util parseArgs, strict). */
import { parseArgs } from "node:util";
import type { Direction } from "@before/core";
import { isMvpSymbol, type MvpSymbol } from "@before/phoenix";
import type { SideStyle } from "./order";

export type OpenPath = "a" | "b" | "c";

export interface SpikeOptions {
  readonly command: string;
  readonly live: boolean;
  readonly fetch: boolean;
  readonly symbol: MvpSymbol;
  readonly direction: Direction;
  readonly stake?: number;
  readonly range?: number;
  readonly path: OpenPath;
  readonly subaccount?: number;
  readonly via: "rest" | "rise";
  readonly deposit: "auto" | "always" | "never";
  readonly sig?: string;
  readonly authority?: string;
  readonly mark?: number;
  readonly sigma?: number;
  readonly sideStyle: SideStyle;
  readonly cuPrice: bigint;
  readonly intervalSec: number;
  readonly condIndex?: number;
  readonly help: boolean;
}

export class UsageError extends Error {
  override readonly name = "UsageError";
}

function num(name: string, raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new UsageError(`--${name} must be a number, got "${raw}"`);
  return n;
}

function oneOf<T extends string>(name: string, raw: string | undefined, allowed: readonly T[], fallback: T): T {
  if (raw === undefined) return fallback;
  if (!(allowed as readonly string[]).includes(raw)) throw new UsageError(`--${name} must be one of ${allowed.join(" | ")}`);
  return raw as T;
}

export function parseSpikeArgs(argv: readonly string[]): SpikeOptions {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      live: { type: "boolean", default: false },
      fetch: { type: "boolean", default: false },
      symbol: { type: "string" },
      dir: { type: "string" },
      stake: { type: "string" },
      range: { type: "string" },
      path: { type: "string" },
      subaccount: { type: "string" },
      via: { type: "string" },
      deposit: { type: "string" },
      sig: { type: "string" },
      authority: { type: "string" },
      mark: { type: "string" },
      sigma: { type: "string" },
      "side-style": { type: "string" },
      "cu-price": { type: "string" },
      interval: { type: "string" },
      "cond-index": { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const symbol = (values.symbol ?? "SOL").toUpperCase();
  if (!isMvpSymbol(symbol)) throw new UsageError(`--symbol must be SOL, ETH or BTC (PLAN D7), got ${symbol}`);
  const subaccount = num("subaccount", values.subaccount);
  if (subaccount !== undefined && !(Number.isInteger(subaccount) && subaccount > 0)) {
    throw new UsageError("--subaccount must be an integer ≥ 1 (isolated subaccounts are non-zero)");
  }
  const condIndex = num("cond-index", values["cond-index"]);
  const out: {
    -readonly [K in keyof SpikeOptions]: SpikeOptions[K];
  } = {
    command: (positionals[0] ?? "checklist").toLowerCase(),
    live: values.live,
    fetch: values.fetch,
    symbol,
    direction: oneOf("dir", values.dir, ["up", "down"] as const, "up"),
    path: oneOf("path", values.path, ["a", "b", "c"] as const, "a"),
    via: oneOf("via", values.via, ["rest", "rise"] as const, "rest"),
    deposit: oneOf("deposit", values.deposit, ["auto", "always", "never"] as const, "auto"),
    sideStyle: oneOf("side-style", values["side-style"], ["buysell", "bidask"] as const, "buysell"),
    cuPrice: BigInt(Math.max(0, Math.floor(num("cu-price", values["cu-price"]) ?? 50_000))),
    intervalSec: Math.max(5, num("interval", values.interval) ?? 15),
    help: values.help,
  };
  const stake = num("stake", values.stake);
  const range = num("range", values.range);
  const mark = num("mark", values.mark);
  const sigma = num("sigma", values.sigma);
  if (stake !== undefined) out.stake = stake;
  if (range !== undefined) out.range = range;
  if (mark !== undefined) out.mark = mark;
  if (sigma !== undefined) out.sigma = sigma;
  if (subaccount !== undefined) out.subaccount = subaccount;
  if (condIndex !== undefined) out.condIndex = condIndex;
  if (values.sig !== undefined) out.sig = values.sig;
  if (values.authority !== undefined) out.authority = values.authority;
  return out;
}

export const USAGE = `
spike-bet.ts — PLAN §8.1 Phase 0 mainnet spike (T1–T9). DRY-RUN by default.

  pnpm --filter @before/tools spike <command> [options]

Commands
  checklist            Print the Phase 0 checklist and the T1–T9 table (default)
  onboard              API onboarding of the test wallet (build-register-ixs → sign → send-register-ixs)
  t1 … t9              Run one test (see tools/README.md for what each records)
  open                 Open one spike bet (used by t1/t2/t4/t8)
  status               Trader state: subaccounts, positions, triggers
  cashout              Cancel triggers + reduce-only close (T6)

Options
  --live               Really do it: needs BEFORE_SPIKE_KEYPAIR, HELIUS_RPC_URL, FLIGHT_BUILDER_AUTHORITY
                       and a typed YES before every transaction. Without --live nothing is signed or sent.
  --fetch              Dry run with live mark price and market params (read-only GETs)
  --symbol SOL|ETH|BTC --dir up|down --stake 5 --range 0.6
  --path a|b|c         T1: a = REST one-tx, b = Rise flow + bracket, c = separate deposit tx
  --deposit auto|always|never   include the deposit instructions (auto: if cross collateral < stake)
  --via rest|rise --subaccount N  T8 concurrency variants
  --sig <signature>    T3: transaction to analyse
  --authority <pubkey> dry run: show bodies for this wallet
  --mark <usd> --sigma <daily>  dry-run overrides
  --side-style buysell|bidask    REST side spelling (record which one works in T2)
  --cu-price <µlamports>         fallback priority fee if Helius estimate fails (default 50000)
  --interval <sec>     T5 poll interval (default 15)
  --cond-index <n>     T6: conditional order index if auto-detection fails
`;
