/**
 * Phase 0 mainnet spike (PLAN §8.1, tests T1–T9) as a guided CLI for the OPERATOR.
 *
 *   pnpm --filter @before/tools spike [command] [options]     (see --help and tools/README.md)
 *
 * Default is DRY-RUN: prints the requests it would make and what to record; nothing is signed or
 * sent and no /v1/ix/* builder route is called. A live run needs --live, BEFORE_SPIKE_KEYPAIR
 * (an existing test-wallet keypair file), HELIUS_RPC_URL, FLIGHT_BUILDER_AUTHORITY, an interactive
 * terminal, a typed YES before the run and a typed YES before every transaction.
 */
import { requireYes } from "./lib/confirm";
import { errorMessage } from "./lib/json";
import { MissingEnvError } from "./lib/env";
import { dryRunCashout, liveCashout } from "./spike/cashout";
import { dryRunOnboard, liveOnboard } from "./spike/onboard";
import { dryRunOpen, liveOpen, type OpenVariant } from "./spike/open";
import { parseSpikeArgs, UsageError, USAGE, type SpikeOptions } from "./spike/options";
import { findTest } from "./spike/plan";
import { printChecklist } from "./spike/print";
import { runCosts, runMarginCheck, runRuntimeProbe, runSettleWatch, runStatus } from "./spike/read";

/** Which open variant a test uses. */
function openVariant(command: string, opts: SpikeOptions): OpenVariant | undefined {
  switch (command) {
    case "t1":
      return { test: "T1", path: opts.path, noFill: false };
    case "t2":
    case "open":
      return { test: "T2", path: "a", noFill: false };
    case "t4":
      return { test: "T4", path: "a", noFill: true };
    case "t8":
      return { test: "T8", path: opts.via === "rise" ? "b" : "a", noFill: false };
    default:
      return undefined;
  }
}

async function main(argv: readonly string[]): Promise<void> {
  const opts = parseSpikeArgs(argv);
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  const { command } = opts;
  const test = findTest(command);
  const sends = test?.sends === true || command === "open" || command === "onboard" || command === "cashout";
  if (opts.live && sends) {
    await requireYes(
      `LIVE ${command.toUpperCase()} on Solana MAINNET with real funds (tiny stakes, PLAN §8.5). Every transaction will be printed and needs its own YES.`,
      "live run",
    );
  }

  const variant = openVariant(command, opts);
  if (variant !== undefined) {
    if (!opts.live) return dryRunOpen(opts, variant);
    await liveOpen(opts, variant);
    return;
  }
  switch (command) {
    case "checklist":
      return printChecklist();
    case "onboard":
      return opts.live ? liveOnboard(opts) : dryRunOnboard(opts);
    case "status":
      return runStatus(opts);
    case "t3":
      return runCosts(opts);
    case "t5":
      return runSettleWatch(opts);
    case "t6":
    case "cashout":
      return opts.live ? liveCashout(opts) : dryRunCashout(opts);
    case "t7":
      return runMarginCheck(opts);
    case "t9":
      return runRuntimeProbe(opts);
    default:
      throw new UsageError(`Unknown command "${command}".`);
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  if (error instanceof UsageError) console.error(`${error.message}\n${USAGE}`);
  else if (error instanceof MissingEnvError) console.error(error.message);
  else console.error(`spike-bet failed: ${errorMessage(error)}`);
  process.exitCode = 1;
});
