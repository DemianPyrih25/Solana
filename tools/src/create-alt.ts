/**
 * Create (or extend) Before's address lookup table (PLAN §7.3 "Our ALT"). OPERATOR tool.
 *
 *   pnpm --filter @before/tools alt                      dry run: what it would read and send (offline)
 *   pnpm --filter @before/tools alt --fetch              dry run + derive the address list (read-only GET)
 *   pnpm --filter @before/tools alt --live [--sample-authority A --sample-authority B]
 *
 * Addresses are derived from Rise and the Phoenix exchange snapshot, never hard-coded. With two
 * --sample-authority wallets (both onboarded), the live run also adds every account that appears in
 * the REST builder output for BOTH wallets (user-independent). If BEFORE_ALT_ADDRESS is set, only
 * missing addresses are appended to that table.
 */
import { parseArgs } from "node:util";
import {
  ADDRESS_LOOKUP_TABLE_PROGRAM_ADDRESS,
  getCreateLookupTableInstructionAsync,
  getExtendLookupTableInstruction,
} from "@solana-program/address-lookup-table";
import { address, createSolanaRpc, fetchAddressesForLookupTables, type Address, type Instruction } from "@solana/kit";
import { REFERENCE_MARKETS } from "@before/core";
import { createPhoenixClient, MVP_SYMBOLS } from "@before/phoenix";
import { ALT_EXTEND_CHUNK, chunk, deriveAltAddresses, userIndependentAccounts, type LabeledAddress } from "./alt/collect";
import { requireYes } from "./lib/confirm";
import { MissingEnvError, readEnv, redactUrl, requireEnv } from "./lib/env";
import { errorMessage } from "./lib/json";
import { loadKeypairSigner } from "./lib/keypair";
import { composeSimulateAndMaybeSend, type LiveContext } from "./lib/live";
import { createRise } from "./lib/rise";
import { openBody, planSpikeBet, toRisePlaceRequest } from "./spike/order";

const USAGE = `create-alt.ts — build Before's ALT (PLAN §7.3). DRY-RUN by default.
  --fetch                      derive and print the address list (read-only GET /v1/exchange/snapshot)
  --live                       create/extend on mainnet (BEFORE_SPIKE_KEYPAIR pays and is the ALT authority)
  --sample-authority <pubkey>  twice: add user-independent accounts from REST builder output (live only)
  --builder <pubkey>           override FLIGHT_BUILDER_AUTHORITY for --fetch`;

function printList(list: readonly LabeledAddress[]): void {
  list.forEach((e, i) => console.log(`${String(i).padStart(3)}  ${e.address.padEnd(44)}  ${e.label}`));
}

/** REST builder output for one sample wallet: an isolated open per MVP market (no tx is sent). */
async function builderSample(authority: string, builder: string, rpcUrl: string): Promise<Instruction[]> {
  const rise = createRise({ rpcUrl, builderAuthority: builder });
  const phx = createPhoenixClient();
  const out: Instruction[] = [];
  for (const symbol of MVP_SYMBOLS) {
    const bet = planSpikeBet({ market: REFERENCE_MARKETS[symbol], direction: "up", mark: await phx.getMarkPrice(symbol) });
    const body = toRisePlaceRequest(openBody(bet, { authority, builderAuthority: builder }), "buysell");
    out.push(...(await rise.api.orders().placeIsolatedMarketOrder(body)));
  }
  return out;
}

async function main(argv: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    options: {
      live: { type: "boolean", default: false },
      fetch: { type: "boolean", default: false },
      "sample-authority": { type: "string", multiple: true },
      builder: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) return console.log(USAGE);
  const env = readEnv();
  const samples = values["sample-authority"] ?? [];
  if (samples.length !== 0 && samples.length !== 2) throw new Error("Pass --sample-authority exactly twice (two onboarded wallets) or not at all.");

  if (!values.live) {
    console.log("DRY RUN: nothing is signed or sent.\n");
    console.log("Sources (no hard-coded deployment addresses):");
    console.log("  • Rise exports: PHOENIX_PROGRAM_ADDRESS, flight.FLIGHT_PROGRAM_ADDRESS, EMBER_PROGRAM_ADDRESS (+ Token, ATA, System, ComputeBudget, Memo)");
    console.log("  • GET https://perp-api.phoenix.trade/v1/exchange/snapshot → global config, perp asset map, vault, withdraw queue, mints,");
    console.log(`    global trader index / active trader buffer arrays, and market + spline accounts for ${MVP_SYMBOLS.join(", ")}`);
    console.log("  • Rise PDA helpers: log authority, Ember state/vault, Flight global state, our builder state + fee-collector trader");
    console.log("  • live + 2× --sample-authority: accounts common to POST /v1/ix/place-isolated-market-order output for both wallets");
    const builder = values.builder ?? env.builderAuthority;
    if (values.fetch) {
      if (builder === undefined) throw new MissingEnvError(["FLIGHT_BUILDER_AUTHORITY (or --builder)"], "create-alt --fetch");
      const list = await deriveAltAddresses(builder);
      console.log(`\nDerived ${list.length} addresses:`);
      printList(list);
      console.log(`\nWould send: 1 create tx + ${chunk(list, ALT_EXTEND_CHUNK).length} extend tx(s) of ≤ ${ALT_EXTEND_CHUNK} addresses, then wait one slot.`);
    } else {
      console.log("\nAdd --fetch to derive the list now (read-only).");
    }
    return;
  }

  const live = requireEnv(env, ["keypairPath", "rpcUrl", "builderAuthority"], "create-alt --live");
  const signer = await loadKeypairSigner(live.keypairPath);
  const rpc = createSolanaRpc(live.rpcUrl);
  console.log(`Authority + payer ${signer.address} · RPC ${redactUrl(live.rpcUrl)} · builder ${live.builderAuthority}`);
  let list = await deriveAltAddresses(live.builderAuthority);
  if (samples.length === 2) {
    const [a, b] = samples as [string, string];
    const common = userIndependentAccounts(await builderSample(a, live.builderAuthority, live.rpcUrl), await builderSample(b, live.builderAuthority, live.rpcUrl));
    const known = new Set(list.map((e) => e.address));
    const extra = common.filter((x) => !known.has(x)).map((x) => ({ address: x, label: "from REST builder output (both samples)" }));
    console.log(`REST builder samples add ${extra.length} user-independent account(s).`);
    list = [...list, ...extra];
  }
  printList(list);

  let table: Address | undefined = live.altAddress === undefined ? undefined : address(live.altAddress);
  let toAdd = list.map((e) => address(e.address));
  if (table !== undefined) {
    const existing = new Set<string>((await fetchAddressesForLookupTables([table], rpc))[table] ?? []);
    toAdd = toAdd.filter((x) => !existing.has(x));
    console.log(`Extending existing ALT ${table}: ${toAdd.length} new address(es).`);
  }
  if (toAdd.length === 0) return console.log("Nothing to add.");
  await requireYes(`Create/extend the ALT on MAINNET (${toAdd.length} addresses, paid by ${signer.address})?`, "create-alt");

  const ctx: LiveContext = { rpc, rpcUrl: live.rpcUrl, signer, fallbackCuPrice: 10_000n };
  const sendOpts = { extraPrograms: [ADDRESS_LOOKUP_TABLE_PROGRAM_ADDRESS], computeUnitLimit: 50_000 };
  const chunks = chunk(toAdd, ALT_EXTEND_CHUNK);
  if (table === undefined) {
    const recentSlot = await rpc.getSlot({ commitment: "finalized" }).send();
    const create = await getCreateLookupTableInstructionAsync({ authority: signer, payer: signer, recentSlot });
    table = create.accounts[0].address;
    console.log(`New ALT address: ${table}`);
    const first = chunks.shift() ?? [];
    const extend = getExtendLookupTableInstruction({ address: table, authority: signer, payer: signer, addresses: first });
    const sent = await composeSimulateAndMaybeSend(ctx, "create ALT + first extend", [create, extend], sendOpts);
    if (sent.outcome !== "confirmed") throw new Error("ALT creation not confirmed; stopping.");
  }
  for (const [i, part] of chunks.entries()) {
    const extend = getExtendLookupTableInstruction({ address: table, authority: signer, payer: signer, addresses: part });
    const sent = await composeSimulateAndMaybeSend(ctx, `extend ALT ${i + 1}/${chunks.length}`, [extend], sendOpts);
    if (sent.outcome !== "confirmed") throw new Error(`Extend ${i + 1} not confirmed; re-run to append the rest.`);
  }
  const start = await rpc.getSlot({ commitment: "confirmed" }).send();
  while ((await rpc.getSlot({ commitment: "confirmed" }).send()) <= start) await new Promise((r) => setTimeout(r, 400));
  console.log(`\nDone. Put this in .env.local:\nBEFORE_ALT_ADDRESS=${table}`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof MissingEnvError ? error.message : `create-alt failed: ${errorMessage(error)}\n${USAGE}`);
  process.exitCode = 1;
});
