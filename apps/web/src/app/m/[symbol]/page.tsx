import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Header } from "@/components/chrome/Header";
import { MarketScreen } from "@/components/market/MarketScreen";
import { isMvpSymbol, type MvpSymbol } from "@/server/config";

interface Props {
  readonly params: Promise<{ symbol: string }>;
}

/** The offered market for the URL segment (`sol` and `SOL` both work), else a 404: no free text in the title or heading. */
async function marketOf(params: Props["params"]): Promise<MvpSymbol> {
  const symbol = (await params).symbol.trim().toUpperCase();
  if (!isMvpSymbol(symbol)) notFound();
  return symbol;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const symbol = await marketOf(params);
  return { title: `${symbol}: which price comes first?` };
}

export default async function MarketPage({ params }: Props) {
  const symbol = await marketOf(params);
  return (
    <>
      <Header tabBar={false} />
      <main id="main">
        <Suspense>
          <MarketScreen symbol={symbol} />
        </Suspense>
      </main>
    </>
  );
}
