import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { ANCHOR_COOKIE, parseAnchors, utcDay } from "@/components/markets/anchors";
import { Header } from "@/components/chrome/Header";
import { MarketsScreen } from "@/components/markets/MarketsScreen";
import { loadMarketsSeed } from "./seed";

export const metadata: Metadata = { title: "Markets" };

/**
 * 04 Markets / M3: an app screen, so no site footer (the mockup ends 72 px under the open bets).
 * Rendered per request with live prices and $10 payouts already filled in (./seed), so the screen
 * people open every day has its numbers on first paint; the client keeps them live from there.
 */
export default async function MarketsPage() {
  // Live data: never prerender this page at build time.
  await connection();
  // Today's questions (components/markets/anchors.ts): the same ones the client will ask.
  const anchors = parseAnchors((await cookies()).get(ANCHOR_COOKIE)?.value, utcDay());
  const seed = await loadMarketsSeed(anchors);
  return (
    <>
      <Header />
      <main id="main">
        <MarketsScreen seed={seed} anchors={anchors} />
      </main>
    </>
  );
}
