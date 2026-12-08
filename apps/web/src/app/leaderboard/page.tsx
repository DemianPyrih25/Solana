import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/chrome/Header";
import { Check } from "@/components/ui/icons";
import { Lock } from "@/components/proof/icons";
import { Art } from "@/components/ui/Art";
import { Nums } from "@/components/ui/Nums";
import { getDeps } from "@/server/deps";
import { leaderboardBets } from "@/server/public-bets";
import { buildBoard, isPeriod, PERIODS, sampleBoard, type PeriodId } from "./board";
import { Podium } from "./_components/Podium";
import { PodiumImage } from "./_components/PodiumImage";
import { LiveFeed, MarksCard, YouRow } from "./_components/Side";
import { RankedTable } from "./_components/Table";

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "Players ranked by profit from settled and cashed-out bets on Before. Real Phoenix positions on Solana.",
};

const PAGE = 50;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** /leaderboard — screen 10 (VHh9f / dark keW1L). Real settled bets only; honest empty seats. */
export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const period: PeriodId = isPeriod(sp["period"]) ? sp["period"] : "7d";
  const page = Math.max(0, Number.parseInt(String(sp["page"] ?? "0"), 10) || 0);
  const wantSample = process.env.NODE_ENV !== "production" && sp["sample"] === "1";
  const deps = getDeps();
  const now = deps.now();
  const bets = wantSample ? [] : await leaderboardBets(deps.store, deps.now);
  const real = buildBoard(bets, period, now);
  // Real server data only (user fixes #5, #8): until the first real bet settles the podium shows
  // open seats and the table its empty row; the labelled example board is the dev ?sample=1 preview.
  const noPlayersYet = !wantSample && (period === "all" ? real : buildBoard(bets, "all", now)).callers.length === 0;
  const board = wantSample ? sampleBoard(period, now) : real;
  const p = PERIODS.find((x) => x.id === period)!;
  const rest = board.callers.slice(3);
  const rows = rest.slice(page * PAGE, (page + 1) * PAGE);
  const first = 4 + page * PAGE;
  const qs = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ period, sample: wantSample ? "1" : undefined, ...o })) if (v !== undefined && String(v) !== "7d" && String(v) !== "0") u.set(k, String(v));
    const s = u.toString();
    return s ? `/leaderboard?${s}` : "/leaderboard";
  };
  const footer = board.sample
    ? `Showing 4–${3 + rows.length} · example players, for illustration — real players replace them as bets settle`
    : rest.length === 0
      ? board.callers.length === 0
        ? "No players ranked yet · real bets only"
        : `${board.callers.length} ranked · real bets only`
      : `Showing ${first}–${first + rows.length - 1} of ${board.callers.length} · real bets only`;
  const range = board.from ? `${day(board.from)} – ${day(board.to)}` : `to ${day(board.to)}`;

  return (
    <>
      <Header />
      <main id="main" className="page-app mx-auto flex w-full max-w-[1440px] flex-col gap-10 pb-20 pt-8 md:pt-10">
        <header className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 t-page text-ink">
              Leaderboard
              {board.sample ? (
                <span className="rounded-full border border-line-2 px-2.5 py-[3px] font-sans text-[12px] font-medium leading-[15px] tracking-normal text-ink-2">
                  Example
                </span>
              ) : null}
            </h1>
            <p className="t-body text-pretty text-ink-2">
              Ranked by profit from settled and cashed-out bets.{" "}
              {board.sample ? (
                "Players shown are sample data."
              ) : noPlayersYet ? (
                "Real bets on Phoenix only. No real bet has settled yet: the first ones will rank here."
              ) : (
                <>
                  Real bets on Phoenix only · {p.eyebrow.toLowerCase()}, <span className="whitespace-nowrap">{range}.</span>
                </>
              )}
            </p>
          </div>
          <nav aria-label="Period" className="flex shrink-0 self-start rounded-full bg-ink-a1 p-1 md:self-auto">
            {PERIODS.map((x) => (
              <Link
                key={x.id}
                href={qs({ period: x.id })}
                aria-current={x.id === period ? "page" : undefined}
                className={`rounded-full border px-4 py-[6px] font-sans text-[13px] leading-4 transition-colors ${
                  x.id === period ? "border-line bg-card font-medium text-ink" : "border-transparent text-ink-2 hover:text-ink"
                }`}
              >
                {x.label}
              </Link>
            ))}
          </nav>
        </header>

        <Podium callers={board.callers} allTimeHref={period === "all" ? undefined : qs({ period: "all" })} />

        <div className="flex flex-col gap-10 min-[1400px]:flex-row">
          <div className="flex min-w-0 flex-1 flex-col gap-3.5">
            <RankedTable
              rows={rows}
              moveLabel={period === "all" ? "Move" : p.label.toUpperCase()}
              footer={footer}
              next={rest.length > (page + 1) * PAGE ? { href: qs({ page: page + 1 }), label: `Next ${PAGE}` } : undefined}
            />
            <YouRow callers={board.callers} from={board.from} />
          </div>
          <aside className="flex flex-col gap-3.5 min-[1400px]:w-[360px] min-[1400px]:shrink-0">
            {/* The feed and your marks stay real even while the board is an example (sample only in the dev ?sample=1 preview). */}
            <LiveFeed sample={wantSample} />
            <MarksCard sample={wantSample} />
          </aside>
        </div>

        <PodiumBand />
      </main>
    </>
  );
}

/** "Podium & Marks Band" (HAxFh): dot-matrix image · copy · three mark badges. */
function PodiumBand() {
  return (
    <section aria-labelledby="podium-band-title" className="flex flex-col overflow-hidden rounded-card border border-line bg-card xl:h-[300px] xl:flex-row xl:items-center">
      <PodiumImage className="h-[240px] w-full shrink-0 xl:h-full xl:w-[400px]" />
      <div className="flex min-w-0 flex-col gap-3.5 px-6 py-8 xl:flex-1 xl:py-0 xl:pl-10 xl:pr-9">
        <p className="t-label">Weekly podium · Resets Mon 00:00 UTC</p>
        <h2 id="podium-band-title" className="font-display text-[30px] leading-[30px] tracking-[-0.6px] text-ink min-[1400px]:whitespace-nowrap min-[1400px]:text-[26px]">
          Marks are earned <span className="before-word px-[0.12em]">before</span> they show.
        </h2>
        <p className="max-w-[444px] font-sans text-[14px] leading-[1.5] text-ink-2">
          The top three by settled P&amp;L each week get a podium mark. Marks live on your profile, tied to your wallet, and never expire.
        </p>
      </div>
      <ul className="flex shrink-0 flex-col gap-3 px-6 pb-8 sm:flex-row sm:justify-center sm:gap-7 sm:px-4 xl:justify-start xl:px-0 xl:pb-0 xl:pr-10">
        <Badge title="Long shot" meta="Won at ≤30%" />
        <Badge title="Steady hand" meta="55%+ over 50 bets" />
        <Badge title="Podium" meta="Finish top three" locked />
      </ul>
    </section>
  );
}

function Badge({ title, meta, locked = false }: { title: string; meta: string; locked?: boolean }) {
  return (
    // Phones: a list row (medal · title over caption) so captions never wrap; sm+: the mockup's medal column.
    <li className="flex min-w-0 items-center gap-4 sm:w-[120px] sm:flex-none sm:flex-col sm:gap-2.5">
      <span className={`block size-16 shrink-0 overflow-hidden rounded-full border border-line sm:mx-auto sm:size-[108px] ${locked ? "opacity-35" : ""}`}>
        <Art name="badge" small className="size-full" />
      </span>
      <span className="flex min-w-0 flex-col gap-1 sm:contents">
        <span className="font-display text-[17px] leading-[1.2] text-ink">{title}</span>
        <span className="flex items-center gap-[5px] whitespace-nowrap font-sans text-[12px] leading-[15px] text-ink-3 sm:justify-center sm:text-center">
          {locked ? <Lock size={11} className="shrink-0" /> : <Check size={11} className="shrink-0 text-up" />}
          <span>
            <Nums>{meta}</Nums>
          </span>
        </span>
      </span>
    </li>
  );
}
