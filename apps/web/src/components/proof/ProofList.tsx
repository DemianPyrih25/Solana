import Link from "next/link";
import type { ProofRow } from "@/lib/api/types";
import { STATUS_COPY, solscanTx } from "@/lib/bet-status";
import { ago, pct, shortAddress, usd } from "@/lib/format";
import { Nums } from "@/components/ui/Nums";
import { ArrowUpRight } from "../ui/icons";
import { Question } from "../ui/Question";
import { StatusPill } from "../ui/StatusPill";

/**
 * /proof rows (PLAN §2 step 7): every bet with both Solscan links (open, close), live state,
 * stake, chance at entry and result. Table on wide screens, cards on phones.
 */
export function ProofList({ rows, now }: { rows: readonly ProofRow[]; now: number }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Every bet placed through Before, newest first</caption>
          <thead>
            <tr className="t-label border-y border-line bg-canvas">
              <th scope="col" className="px-6 py-3 font-medium">
                Bet
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Stake
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Chance at entry
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                State
              </th>
              <th scope="col" className="px-6 py-3 font-medium">
                Transactions
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line transition-colors last:border-b-0 hover:bg-ink-a1">
                <td className="px-6 py-4">
                  <BetCell r={r} now={now} />
                </td>
                <td className="num px-4 py-4 text-right text-[14px]">{r.stakeLabel ?? usd(r.stake)}</td>
                <td className="num px-4 py-4 text-right text-[14px]">{r.chanceAtEntry != null ? pct(r.chanceAtEntry) : "—"}</td>
                <td className="px-4 py-4">
                  <StatusPill status={r.status} result={r.result} />
                </td>
                <td className="px-6 py-4">
                  <Links r={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line border-t border-line md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 px-5 py-4">
            <BetCell r={r} now={now} />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <StatusPill status={r.status} result={r.result} />
              <span className="font-sans text-[12px] text-ink-3">
                <Nums>
                  {r.stakeLabel ?? usd(r.stake)} stake{r.chanceAtEntry != null ? ` · ${pct(r.chanceAtEntry)} at entry` : ""}
                </Nums>
              </span>
            </div>
            <Links r={r} />
          </li>
        ))}
      </ul>
    </>
  );
}

function BetCell({ r, now }: { r: ProofRow; now: number }) {
  const settled = STATUS_COPY[r.status]?.settled;
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-medium text-ink-2">{r.symbol}</span>
        <Question className="font-display text-xl" upper={r.upper} lower={r.lower} direction={r.direction} />
        {r.isCanary ? (
          <span className="rounded-full border border-line-2 px-2 font-sans text-[12px] text-ink-3" title="Operator-wallet test bet, real and on mainnet">
            canary
          </span>
        ) : null}
      </p>
      <p className="mt-1 font-sans text-[12px] text-ink-3">
        <span className="font-mono">{shortAddress(r.wallet)}</span> · opened {ago(r.openedAt, now)}
        {settled && r.settledAt ? ` · settled ${ago(r.settledAt, now)}` : ""}
      </p>
    </div>
  );
}

function Links({ r }: { r: ProofRow }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
      {r.openSig ? <Tx sig={r.openSig} label="Open" /> : <span className="text-ink-3">Open tx pending</span>}
      {r.closeSig ? <Tx sig={r.closeSig} label="Close" /> : null}
      {r.code ? (
        <Link href={`/b/${r.code}`} className="text-ink-2 hover:text-ink hover:underline">
          Share
        </Link>
      ) : null}
    </p>
  );
}

function Tx({ sig, label }: { sig: string; label: string }) {
  return (
    <a href={solscanTx(sig)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
      {label} <ArrowUpRight size={12} />
      <span className="sr-only">transaction on Solscan (opens in a new tab)</span>
    </a>
  );
}
