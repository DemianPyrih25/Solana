import type { Metadata } from "next";
import { Suspense } from "react";
import { Header } from "@/components/chrome/Header";
import { MarketScreen } from "@/components/market/MarketScreen";

interface Props {
  readonly params: Promise<{ symbol: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { symbol } = await params;
  return { title: `${symbol.toUpperCase()}: which price comes first?` };
}

export default async function MarketPage({ params }: Props) {
  const { symbol } = await params;
  return (
    <>
      <Header tabBar={false} />
      <main id="main">
        <Suspense>
          <MarketScreen symbol={symbol.toUpperCase()} />
        </Suspense>
      </main>
    </>
  );
}
