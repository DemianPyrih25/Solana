import type { Metadata } from "next";
import { Suspense } from "react";
import { BetsScreen } from "@/components/bets/BetsScreen";
import { Header } from "@/components/chrome/Header";

export const metadata: Metadata = { title: "My bets" };

/** 08 My Bets / 14 Empty / M7 / M10: an app screen (app shell header, no site footer, like 04 Markets). */
export default function BetsPage() {
  return (
    <>
      <Suspense fallback={<Header />}>
        <BetsScreen />
      </Suspense>
    </>
  );
}
