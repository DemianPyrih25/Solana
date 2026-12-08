"use client";

import type { BetLifecycleStatus, StatsResponse } from "@/lib/api-types";
import { pagesApi } from "@/lib/api/pages-api";
import { STATUS_COPY } from "@/lib/bet-status";
import { usd } from "@/lib/format";
import { useResource } from "@/lib/hooks/use-resource";
import { SupportLink } from "../support/SupportLink";
import { LiveDot } from "../ui/Badges";
import { Skel } from "../skeleton/Skeletons";
import { DailyBars } from "./DailyBars";

interface Target {
  label: string;
  value: number;
  goal: number;
  stretch?: number;
  note: string;
  /** Guardrail: the goal is a ceiling (liquidations = 0), not a floor. */
  ceiling?: boolean;
}

/** PLAN §12 submission targets, in the plan's order. */
export function targetsOf(s: StatsResponse): Target[] {
  return [
    { label: "Distinct wallets with a confirmed bet", value: s.distinctWallets, goal: 10, stretch: 25, note: "team test wallets excluded" },
    { label: "Real bets", value: s.realBets, goal: 20, note: "team tests excluded" },
    { label: "Settled bets", value: s.settled, goal: 10, note: `won, stopped or cashed out · ${s.settledCanary} of them team tests` },
    { label: "Bets that gapped past the stop", value: s.liquidations, goal: 0, ceiling: true, note: "guardrail: must stay 0" },
  ];
}

/**
 * /stats (PLAN §2 step 9): public numbers from GET /api/stats, polled every 5 s. Plain numbers
 * first (Inter KPIs), one quiet chart (bets per day) and where every bet stands. The PLAN §12
 * submission targets (`targetsOf`) stay internal: they are not shown on the public page.
 */
export function StatsScreen() {
  const stats = useResource("stats", (signal) => pagesApi.stats(signal), { refreshMs: 5_000 });
  const s = stats.data;

  if (stats.loading) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading stats">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skel key={i} h={112} r={14} />
          ))}
        </div>
        <Skel h={280} r={14} />
      </div>
    );
  }
  if (stats.error && !s) {
    return (
      <div role="alert" className="card flex flex-col items-center gap-4 px-6 py-14 text-center t-body text-ink-2">
        We couldn&apos;t load the stats right now. Every bet is still on Solana; this page just can&apos;t reach our server.
        <div className="flex items-center gap-4">
          <button type="button" className="btn btn-secondary" onClick={stats.reload}>
            Try again
          </button>
          <SupportLink where="stats-error" />
        </div>
      </div>
    );
  }
  return s ? <Loaded s={s} /> : null;
}

function Loaded({ s }: { s: StatsResponse }) {
  const statuses = (Object.entries(s.byStatus) as [BetLifecycleStatus, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const maxStatus = Math.max(1, ...statuses.map(([, n]) => n));
  const total = statuses.reduce((a, [, n]) => a + n, 0);
  const tiles: [string, string, string][] = [
    ["Players with a settled bet", String(s.distinctSettledWallets), "Distinct wallets, team tests excluded"],
    ["Real bets", String(s.realBets), `${s.settled} settled · ${s.open} live now`],
    ["Volume", usd(s.notionalVolumeUsd), "Position size at entry, all bets"],
    ["Gapped past the floor", String(s.liquidations), "Bets the floor order could not catch"],
  ];
  return (
    <div className="flex flex-col gap-12">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="card flex flex-col gap-2 px-5 py-5">
            <dt className="t-stat-label">{label}</dt>
            <dd className="t-kpi num text-ink">{value}</dd>
            <dd className="t-caption text-ink-2">{note}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="daily-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="daily-title" className="t-title">
            Bets per day
          </h2>
          <p className="flex items-center gap-2 t-small text-ink-2">
            <LiveDot /> Last 14 days, UTC · team tests included
          </p>
        </div>
        <div className="card p-5 sm:p-6">
          {s.daily && s.daily.some((d) => d.bets > 0) ? (
            <DailyBars days={s.daily} />
          ) : (
            <p className="py-10 text-center t-body text-ink-2">No bets in the last 14 days yet. The first one shows up here the day it lands.</p>
          )}
        </div>
      </section>

      <section aria-labelledby="status-title" className="flex flex-col gap-4">
        <h2 id="status-title" className="t-title">
          Where every bet stands
        </h2>
        {statuses.length ? (
          <ul className="card flex flex-col gap-3 p-5 sm:p-6">
            {statuses.map(([status, n]) => (
              <li key={status} className="grid grid-cols-[minmax(120px,190px)_1fr_auto] items-center gap-4">
                <span className="t-body-sm text-ink-2">{status === "LOST_LIQUIDATED" ? "Stopped · gapped past the floor" : (STATUS_COPY[status]?.label ?? status)}</span>
                <span className="h-2 rounded-full bg-ink-a1" aria-hidden="true">
                  <span className="block h-2 rounded-full bg-ink-2" style={{ width: `${(n / maxStatus) * 100}%` }} />
                </span>
                <span className="num w-20 text-right t-body-sm text-ink">
                  {n} <span className="text-ink-2">{total ? `${Math.round((n / total) * 100)}%` : ""}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card px-6 py-10 text-center t-body text-ink-2">No bets yet.</p>
        )}
      </section>

      <p className="t-small text-ink-2">
        Builder fees so far (estimate, 5 bps per side): <span className="num text-ink">{usd(s.builderFeesEstUsd)}</span> · Updated{" "}
        {new Date(s.updatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
      </p>
    </div>
  );
}
