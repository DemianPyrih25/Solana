"use client";

import { Skel } from "@/components/skeleton/Skeletons";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api/client";
import type { ProofResponse, ProofRow } from "@/lib/api/types";
import { isSettled } from "@/lib/bet-status";
import { useResource } from "@/lib/hooks/use-resource";
import { SupportLink } from "../support/SupportLink";
import { LiveDot } from "../ui/Badges";
import { ProofList } from "./ProofList";
import { proofRows } from "./rows";

type Filter = "all" | "live" | "settled" | "canary";

const FILTERS: readonly { id: Filter; label: string; test: (r: ProofRow) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "live", label: "Live", test: (r) => !isSettled(r.status) },
  { id: "settled", label: "Settled", test: (r) => isSettled(r.status) },
  { id: "canary", label: "Canary", test: (r) => r.isCanary },
];

/**
 * /proof: every real bet with its Solscan links and live state (PLAN §2 step 7, §6 Proof, §12
 * targets). Public, no login; polled every 5 s. Always the live API (`mode: "off"`): mock data
 * never stands in for real bets here, so an empty store shows the honest empty state. Canary bets
 * (operator-wallet tests) are included and labelled "canary" (D13); demo bets never appear. The
 * north star is distinct wallets with a settled bet, the guardrail is zero bets that gapped past the stop.
 */
export function ProofScreen() {
  const proof = useResource("proof", (signal) => api.proof({ signal, mode: "off" }), { refreshMs: 5_000 });
  const [filter, setFilter] = useState<Filter>("all");
  const [mountedAt] = useState(() => Date.now());
  const rows = proofRows(proof.data?.rows ?? []);
  const now = Date.parse(proof.data?.asOf ?? "") || mountedAt;
  const shown = rows.filter(FILTERS.find((f) => f.id === filter)!.test);

  return (
    <div className="flex flex-col gap-10">
      {proof.data && proof.data.counts.bets > 0 && rows.length > 0 ? <Counters counts={proof.data.counts} /> : null}

      <section aria-labelledby="bets-title" className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <h2 id="bets-title" className="flex items-center gap-2.5 text-sm font-medium">
            <LiveDot /> All bets <span className="font-sans text-[12px] font-normal text-ink-3">updates every 5s</span>
          </h2>
          <div className="flex items-center gap-2">
            {rows.length > 0 ? (
              <div role="group" aria-label="Filter bets" className="flex flex-wrap gap-1.5">
                {FILTERS.map((f) => {
                  const n = rows.filter(f.test).length;
                  return (
                    <button key={f.id} type="button" className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                      {f.label} <span className="num font-sans text-[12px] text-ink-3">{n}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
        {proof.loading ? (
          <div className="border-t border-line p-6" aria-busy="true" aria-label="Loading bets">
            {[0, 1, 2, 3].map((i) => (
              <Skel key={i} h={56} r={10} className="mb-3 last:mb-0" />
            ))}
          </div>
        ) : proof.error && !proof.data ? (
          <div role="alert" className="flex flex-col items-center gap-4 border-t border-line px-6 py-14 text-center text-sm text-ink-2">
            We couldn&apos;t load the bets right now. Every bet is still on Solana; this page just can&apos;t reach our server.
            <div className="flex items-center gap-4">
              <button type="button" className="btn btn-secondary" onClick={proof.reload}>
                Try again
              </button>
              <SupportLink where="proof-error" />
            </div>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center border-t border-line px-6 py-16 text-center">
            <p className="font-serif text-[28px] tracking-[-0.01em]">First real bets will appear here.</p>
            <p className="mt-2 max-w-[440px] text-sm leading-relaxed text-ink-2">
              No real bets have been placed on mainnet through Before yet. Each one shows up here the moment it lands, with its Solscan link.
              Until then, every market prices live.
            </p>
            <Link href="/markets" className="btn btn-primary mt-6 h-11 px-5">
              Browse markets
            </Link>
          </div>
        ) : shown.length === 0 ? (
          <p className="border-t border-line px-6 py-12 text-center text-sm text-ink-3">No bets in this view yet.</p>
        ) : (
          <ProofList rows={shown} now={now} />
        )}
      </section>
      <p className="text-[13px] leading-relaxed text-ink-3">
        Only real bets on Solana mainnet are listed: demo bets never are. Wallets are shortened. Results are what the bet paid back into the
        bettor&apos;s own Phoenix account minus the stake, after fees (Before never holds the funds). Totals and charts are on <Link href="/stats" className="underline underline-offset-4">stats</Link>.
      </p>
    </div>
  );
}

function Counters({ counts: c }: { counts: ProofResponse["counts"] }) {
  const real = c.bets - c.canary;
  const breakdown = c.won !== undefined ? `${c.won} won · ${c.lostStop ?? 0} hit the floor · ${c.cashedOut ?? 0} cashed out` : "won, hit the floor or cashed out";
  const items: [string, string | number, string][] = [
    ["Real bets", real, c.canary ? `+ ${c.canary} canary` : "no canary bets"],
    ["Wallets", c.wallets, c.settledWallets !== undefined ? `${c.settledWallets} with a settled bet` : "distinct, excl. canary"],
    ["Settled", c.settled, breakdown],
    ["Live now", c.open ?? "—", "settle on their own"],
    ["Gapped past the floor", c.liquidations, "target: 0"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-y-2 border-y border-line md:grid-cols-5">
      {items.map(([k, v, note]) => (
        <div key={k} className="py-5 pr-4 md:border-l md:border-line md:px-6 md:first:border-l-0 md:first:pl-0">
          <dt className="t-stat-label">{k}</dt>
          <dd className="t-kpi mt-2 text-ink">{v}</dd>
          <dd className="num mt-1.5 font-sans text-[12px] leading-[15px] text-ink-3">{note}</dd>
        </div>
      ))}
    </dl>
  );
}
