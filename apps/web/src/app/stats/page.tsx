import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/chrome/Header";
import { SiteFooter } from "@/components/chrome/SiteFooter";
import { StatsScreen } from "@/components/stats/StatsScreen";
import { PageBand } from "@/components/ui/PageBand";

export const metadata: Metadata = { title: "Stats", description: "Real bets, wallets and settlements on Before, counted from Solana mainnet." };

/** /stats: not in the mockup; drawn in its language (PageBand title over the live contour field, body on the canvas). */
export default function StatsPage() {
  return (
    <>
      <Header />
      <main id="main">
        <PageBand
          eyebrow="Stats"
          title={
            <>
              The numbers, <span className="before-word">in the open.</span>
            </>
          }
          intro={
            <>
              Counted from bets confirmed on Solana mainnet and refreshed every few seconds. Every bet is listed with its Solscan link on{" "}
              <Link href="/proof" className="text-ink underline underline-offset-4">
                proof
              </Link>
              .
            </>
          }
        />
        <div className="page pb-24 pt-12">
          <StatsScreen />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
