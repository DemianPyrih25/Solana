import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Header } from "@/components/chrome/Header";
import { BetPreview } from "./BetPreview";

export const metadata: Metadata = { title: "Bet flow states (dev)", robots: { index: false } };

/** Development only (404 in production): 06 confirm, 07 placed and 12 won with fixture data, so they can be checked without a wallet. */
export default function BetPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <>
      <Header variant="app" tabBar={false} />
      <main id="main">
        <Suspense>
          <BetPreview />
        </Suspense>
      </main>
    </>
  );
}
