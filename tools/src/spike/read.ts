/**
 * Read-only spike commands: status (T2/T8), settle watch (T5), margin check (T7), tx costs (T3),
 * runtime probe (T9). None of these sign anything; with --live they make GET / RPC reads only.
 */
import { REFERENCE_MARKETS } from "@before/core";
import {
  createPhoenixClient,
  type MvpSymbol,
  type PhoenixClient as PhxReadClient,
  type TraderStateSubaccount,
} from "@before/phoenix";
import risePkg from "@ellipsis-labs/rise/package.json" with { type: "json" };
import { createSolanaRpc, signature as toSignature, type Address } from "@solana/kit";
import { readEnv, requireEnv } from "../lib/env";
import { loadKeypairSigner } from "../lib/keypair";
import { errorMessage, toJson } from "../lib/json";
import { lastRun } from "../lib/runlog";
import { oursAt, type SpikeBet } from "./order";
import type { SpikeOptions } from "./options";
import { dryRunBanner, heading, printRecord, printRequest } from "./print";

// ───────────────────────────── status ─────────────────────────────

/** `subaccounts[].collateral` is NATIVE USDC (1e-6 $) as an integer string (LIVE 2026-12-07). */
const usd = (native: string): string => {
  const n = Number(native);
  return Number.isFinite(n) ? (n / 1e6).toFixed(6) : native;
};

function describeSubaccount(sub: TraderStateSubaccount, symbol?: string): string[] {
  const lines = [`subaccount ${sub.subaccountIndex}: collateral $${usd(sub.collateral)}`];
  for (const p of sub.positions ?? []) {
    if (symbol !== undefined && p.symbol !== symbol) continue;
    const liq = sub.margin?.positions[p.symbol]?.liquidationPrice.ui;
    lines.push(`  position ${p.symbol}: ${p.basePositionLots} lots @ $${p.entryPriceUsd ?? `${p.entryPriceTicks} ticks`} · liq ${liq ?? "?"} · unsettled funding ${p.unsettledFundingQuoteLots} quote lots`);
    for (const t of p.conditionalTakeProfitTriggers ?? []) {
      lines.push(`    TP #${t.conditionalTakeProfitId} ${t.trigger.side} ${t.trigger.kind} trigger ${t.trigger.triggerPriceTicks} exec ${t.trigger.executionPriceTicks} [${t.status}]`);
    }
    for (const t of p.conditionalStopLossTriggers ?? []) {
      lines.push(`    SL #${t.conditionalStopLossId} ${t.trigger.side} ${t.trigger.kind} trigger ${t.trigger.triggerPriceTicks} exec ${t.trigger.executionPriceTicks} [${t.status}]`);
    }
  }
  for (const t of sub.triggers ?? []) {
    if (symbol !== undefined && t.symbol !== symbol) continue;
    const n = (t.conditionalTakeProfitTriggers?.length ?? 0) + (t.conditionalStopLossTriggers?.length ?? 0);
    if (n > 0) lines.push(`  standalone triggers on ${t.symbol}: ${n} (no position — leftover?)`);
  }
  return lines;
}

export async function printStatus(phx: PhxReadClient, authority: string, symbol?: MvpSymbol): Promise<TraderStateSubaccount[]> {
  const state = await phx.getTraderState(authority, { traderPdaIndex: 0 });
  heading(`Trader state ${authority} (slot ${state.slot})`);
  if (state.snapshot.subaccounts.length === 0) console.log("No subaccounts: not onboarded.");
  for (const sub of state.snapshot.subaccounts) console.log(describeSubaccount(sub, symbol).join("\n"));
  return state.snapshot.subaccounts;
}

/** Wallet to read: --authority, else the public key of BEFORE_SPIKE_KEYPAIR. */
async function authorityFor(opts: SpikeOptions): Promise<string> {
  if (opts.authority !== undefined) return opts.authority;
  const path = readEnv().keypairPath;
  if (path !== undefined) return (await loadKeypairSigner(path)).address;
  throw new Error("Pass --authority <test wallet pubkey> or set BEFORE_SPIKE_KEYPAIR.");
}

export async function runStatus(opts: SpikeOptions): Promise<void> {
  if (!opts.live) {
    dryRunBanner();
    printRequest("GET", `/v1/trader/state/${opts.authority ?? "<wallet>"}?traderPdaIndex=0`);
    printRequest("GET", `/v1/users/${opts.authority ?? "<wallet>"}/positions?traderPdaIndex=0&marketSymbol=${opts.symbol}`);
    return;
  }
  const phx = createPhoenixClient({ cache: false });
  const authority = await authorityFor(opts);
  await printStatus(phx, authority, opts.symbol);
  const open = await phx.getAllPositions(authority, { traderPdaIndex: 0, marketSymbol: opts.symbol, status: "open" });
  console.log(`\nOpen ${opts.symbol} positions (positions API): ${open.length}`);
  for (const p of open) console.log(`  ${p.positionId} sub ${p.subaccountIndex} ${p.side} ${p.entrySize} @ ${p.avgEntryPrice}`);
}

// ───────────────────────────── T5 settle watch ─────────────────────────────

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isolatedWithPosition(subs: readonly TraderStateSubaccount[], symbol: string): TraderStateSubaccount[] {
  return subs.filter((s) => s.subaccountIndex > 0 && (s.positions ?? []).some((p) => p.symbol === symbol));
}

export async function runSettleWatch(opts: SpikeOptions): Promise<void> {
  if (!opts.live) {
    dryRunBanner();
    console.log(`Would poll every ${opts.intervalSec}s:`);
    printRequest("GET", `/v1/trader/state/<wallet>?traderPdaIndex=0`);
    console.log("until no isolated subaccount holds a position in the symbol, then:");
    printRequest("GET", `/v1/users/<wallet>/positions?traderPdaIndex=0&marketSymbol=${opts.symbol}&status=closed&limit=5`);
    console.log("and keep polling the isolated subaccount's collateral to time the sweep to subaccount 0.");
    printRecord("T5");
    return;
  }
  const phx = createPhoenixClient({ cache: false });
  const authority = await authorityFor(opts);
  const started = Date.now();
  let watched: number[] = [];
  for (;;) {
    const subs = (await phx.getTraderState(authority, { traderPdaIndex: 0 })).snapshot.subaccounts;
    const open = isolatedWithPosition(subs, opts.symbol);
    if (watched.length === 0) watched = open.map((s) => s.subaccountIndex);
    const stamp = new Date().toISOString();
    if (open.length === 0) {
      console.log(`${stamp} no open isolated ${opts.symbol} position — settled (or never opened).`);
      break;
    }
    console.log(`${stamp} open in subaccount(s) ${open.map((s) => s.subaccountIndex).join(", ")}; mark $${await phx.getMarkPrice(opts.symbol)}`);
    await sleep(opts.intervalSec * 1000);
  }
  const closed = await phx.getPositions(authority, { traderPdaIndex: 0, marketSymbol: opts.symbol, status: "closed", limit: 5 });
  heading("Most recent closed positions");
  for (const p of closed.data) {
    console.log(`${p.positionId} sub ${p.subaccountIndex} ${p.side}: closeReason ${p.closeReason ?? "?"} · entry ${p.avgEntryPrice} exit ${p.avgExitPrice ?? "?"} · netPnl ${p.netPnl} (realized ${p.realizedPnl}, funding ${p.fundingPayment}, fees ${p.fees}) · closedAt ${p.closedAt ?? "?"}`);
  }
  for (let i = 0; i < 8; i++) {
    const subs = (await phx.getTraderState(authority, { traderPdaIndex: 0 })).snapshot.subaccounts;
    const parts = subs
      .filter((s) => s.subaccountIndex === 0 || watched.includes(s.subaccountIndex))
      .map((s) => `sub ${s.subaccountIndex} $${usd(s.collateral)}`);
    console.log(`+${Math.round((Date.now() - started) / 1000)}s ${parts.join(" · ")}`);
    console.log(describeSubaccount(subs.find((s) => watched.includes(s.subaccountIndex)) ?? { subaccountIndex: -1, sequence: 0, collateral: "gone" }, opts.symbol).slice(1).join("\n") || "  (no leftover triggers on the watched subaccount)");
    await sleep(opts.intervalSec * 1000);
  }
  printRecord("T5");
}

// ───────────────────────────── T7 margin ─────────────────────────────

interface OpenRecord {
  readonly bet: SpikeBet;
  readonly estimatedLiquidationPriceUsd?: number | null;
}

export async function runMarginCheck(opts: SpikeOptions): Promise<void> {
  const rec = (await lastRun("open")) as unknown as OpenRecord | undefined;
  if (!opts.live) {
    dryRunBanner();
    console.log(`Would read the last open record (${rec ? "found" : "none yet"}) and:`);
    printRequest("GET", `/v1/trader/state/<wallet>?traderPdaIndex=0`);
    console.log("then compare isolated collateral with transferAmount − open fee (f·q·entry), and Phoenix's liquidation price with §4.4 at the actual entry.");
    printRecord("T7");
    return;
  }
  if (rec === undefined) throw new Error("No open run record in tools/.spike/ — run t1 or t2 first.");
  const phx = createPhoenixClient({ cache: false });
  const authority = await authorityFor(opts);
  const subs = await printStatus(phx, authority, opts.symbol);
  const bet = rec.bet;
  const sub = isolatedWithPosition(subs, bet.symbol).at(-1);
  const pos = sub?.positions?.find((p) => p.symbol === bet.symbol);
  if (sub === undefined || pos === undefined) throw new Error(`No isolated ${bet.symbol} position found.`);
  const entry = Number(pos.entryPriceUsd ?? NaN);
  const market = REFERENCE_MARKETS[bet.symbol as MvpSymbol];
  const f = bet.sizing.fee;
  const q = bet.sizing.size;
  const expected = bet.stakeUsd - f * q * entry;
  const actual = Number(sub.collateral) / 1e6;
  heading("T7 margin");
  console.log(`isolated collateral $${actual} vs transferAmount − open fee $${expected.toFixed(6)} (fee ${f} = taker ${market.takerFee} + builder) → diff $${(actual - expected).toFixed(6)}`);
  const phoenixLiq = Number(sub.margin?.positions[bet.symbol]?.liquidationPrice.ui ?? NaN);
  const ours = oursAt(bet, entry, market.maintenance);
  console.log(`liquidation: Phoenix $${phoenixLiq} · ours §4.4 at actual entry $${entry} → $${ours.toFixed(4)} · diff ${(((phoenixLiq - ours) / ours) * 100).toFixed(3)}%`);
  console.log(`enhanced estimate at build time: ${rec.estimatedLiquidationPriceUsd ?? "n/a"} · bound L*/U* $${bet.sizing.liqBound.toFixed(4)}`);
  printRecord("T7");
}

// ───────────────────────────── T3 costs ─────────────────────────────

export async function runCosts(opts: SpikeOptions): Promise<void> {
  if (!opts.live || opts.sig === undefined) {
    dryRunBanner();
    console.log("Would call RPC getTransaction(<sig>, maxSupportedTransactionVersion 0) and getAccountInfo for every account");
    console.log("created by the tx (pre-balance 0 → post-balance > 0), printing rent per account, owner program, payer and fee.");
    if (opts.sig === undefined) console.log("Pass --sig <signature> (from T1/onboard output).");
    printRecord("T3");
    return;
  }
  const env = requireEnv(readEnv(), ["rpcUrl"], "T3 costs");
  const rpc = createSolanaRpc(env.rpcUrl);
  const tx = await rpc
    .getTransaction(toSignature(opts.sig), { maxSupportedTransactionVersion: 0, encoding: "json", commitment: "confirmed" })
    .send();
  if (tx === null || tx.meta === null) throw new Error("Transaction not found (yet?) at confirmed commitment.");
  const meta = tx.meta;
  const keys: Address[] = [
    ...tx.transaction.message.accountKeys,
    ...(meta.loadedAddresses?.writable ?? []),
    ...(meta.loadedAddresses?.readonly ?? []),
  ];
  const sigs = tx.transaction.signatures.length;
  heading(`T3 costs for ${opts.sig}`);
  console.log(`fee ${meta.fee} lamports (base ${5000 * sigs}, priority ${Number(meta.fee) - 5000 * sigs}) · CU ${meta.computeUnitsConsumed ?? "?"} · err ${toJson(meta.err, 0)}`);
  for (let i = 0; i < keys.length; i++) {
    const pre = meta.preBalances[i] ?? 0n;
    const post = meta.postBalances[i] ?? 0n;
    if (pre === post) continue;
    const created = pre === 0n && post > 0n;
    let owner = "";
    if (created) {
      try {
        const info = await rpc.getAccountInfo(keys[i] as Address, { encoding: "base64" }).send();
        owner = info.value ? ` owner ${info.value.owner} (${info.value.data[0].length * 3 / 4 | 0} bytes)` : " (closed again)";
      } catch (e) {
        owner = ` owner ? (${errorMessage(e)})`;
      }
    }
    console.log(`${i === 0 ? "PAYER " : ""}${keys[i]}: ${pre} → ${post} (${post - pre >= 0n ? "+" : ""}${post - pre})${created ? " CREATED (rent)" : ""}${owner}`);
  }
  printRecord("T3");
}

// ───────────────────────────── T9 runtime ─────────────────────────────

export async function runRuntimeProbe(opts: SpikeOptions): Promise<void> {
  heading("T9 runtime");
  console.log(`Node ${process.version}; @ellipsis-labs/rise ${risePkg.version} imported OK (this script imports it).`);
  if (!opts.live) {
    dryRunBanner();
    printRequest("GET", "/v1/candles/SOL?timeframe=1h&limit=3");
    printRequest("GET", "/v1/market/SOL/mark-price  (with Origin: https://before.example)");
    console.log("→ OPTIONS /v1/market/SOL/mark-price (CORS preflight headers only)");
    printRecord("T9");
    return;
  }
  const phx = createPhoenixClient({ cache: false });
  try {
    const candles = await phx.getCandles("SOL", { timeframe: "1h", limit: 3 });
    const last = candles.at(-1);
    console.log(`candles timeframe=1h limit=3 → ${candles.length} rows; keys: ${last ? Object.keys(last).join(", ") : "-"}`);
  } catch (e) {
    console.log(`candles failed: ${errorMessage(e)}`);
  }
  const origin = "https://before.example";
  const base = "https://perp-api.phoenix.trade";
  const get = await fetch(`${base}/v1/market/SOL/mark-price`, { headers: { Origin: origin } });
  console.log(`GET mark-price with Origin → ${get.status}; access-control-allow-origin: ${get.headers.get("access-control-allow-origin") ?? "(none)"}`);
  const pre = await fetch(`${base}/v1/market/SOL/mark-price`, {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "content-type" },
  });
  console.log(`OPTIONS preflight → ${pre.status}; allow-origin ${pre.headers.get("access-control-allow-origin") ?? "(none)"}; allow-methods ${pre.headers.get("access-control-allow-methods") ?? "(none)"}`);
  console.log("\nWS from a browser (manual): open any https page, DevTools console:");
  console.log(`  const ws = new WebSocket("wss://perp-api.phoenix.trade/v1/ws"); ws.onopen = () => console.log("open"); ws.onerror = (e) => console.log("error", e);`);
  printRecord("T9");
}

