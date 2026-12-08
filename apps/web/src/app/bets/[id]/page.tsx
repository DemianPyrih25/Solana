import type { Metadata } from "next";
import { Suspense } from "react";
import { BetDetailScreen } from "@/components/bets/BetDetail";
import { Header } from "@/components/chrome/Header";

export const metadata: Metadata = { title: "Bet" };

/** 09 Bet Detail (open) / 12 Bet Won (settled), from the wallet's bets. App screen: no site footer. */
export default async function BetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <main id="main" />
        </>
      }
    >
      {/* The screen renders the header itself, so it can show the open-bet count of the bets it holds. */}
      <BetDetailScreen id={decodeURIComponent(id)} />
    </Suspense>
  );
}
