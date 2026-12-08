import type { Metadata } from "next";
import { Header } from "@/components/chrome/Header";
import { SiteFooter } from "@/components/chrome/SiteFooter";
import { ProofScreen } from "@/components/proof/ProofScreen";
import { PageBand } from "@/components/ui/PageBand";

export const metadata: Metadata = { title: "Proof" };

/** /proof: not in the mockup; drawn in its language (PageBand title over the live contour field). */
export default function ProofPage() {
  return (
    <>
      <Header />
      <main id="main">
        <PageBand
          eyebrow="Proof, not promises"
          title={
            <>
              Every bet, on mainnet, <span className="before-word">in the open.</span>
            </>
          }
          intro={
            <>
              Each row is a real Phoenix position on Solana mainnet, opened through Before, with its transactions on Solscan. Bets the team
              places from its own wallet to test settlement are labelled &ldquo;canary&rdquo;. Demo bets never appear here.
            </>
          }
        />
        <div className="page pb-24 pt-12">
          <ProofScreen />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
