import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Header } from "@/components/chrome/Header";
import { WhyPreview } from "./WhyPreview";

export const metadata: Metadata = { title: "Why X% explainer (dev)", robots: { index: false } };

/**
 * Development only (404 in production): the "Why X%?" explainer on live data, to check it against
 * 17 Why / M11 Why. `?symbol=SOL&d=up|down&u=70&l=58&s=10&open=1`.
 */
export default function WhyPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <>
      <Header variant="app" tabBar={false} />
      <main id="main" className="px-8 py-10">
        <Suspense>
          <WhyPreview />
        </Suspense>
      </main>
    </>
  );
}
