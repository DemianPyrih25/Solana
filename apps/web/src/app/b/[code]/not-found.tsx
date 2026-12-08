import Link from "next/link";
import { Header } from "@/components/chrome/Header";
import { RealBetsOnly } from "@/components/chrome/RealBetsOnly";
import { SiteFooter } from "@/components/chrome/SiteFooter";
import { PageBand } from "@/components/ui/PageBand";

/** Unknown, unconfirmed or demo share codes. */
export default function ShareNotFound() {
  return (
    <>
      <Header />
      <main id="main">
        <PageBand
          eyebrow="Shared bet"
          title={
            <>
              This bet isn&apos;t here, or it never landed <span className="before-word">on chain.</span>
            </>
          }
          intro={
            <>
              Check the link.
              <RealBetsOnly> Every bet that made it to Solana mainnet is listed on the proof page with its Solscan link.</RealBetsOnly>
            </>
          }
          className="flex min-h-[56vh] flex-col justify-center"
        >
          <div className="mt-2 flex flex-wrap gap-3">
            {/* Only once a real mainnet bet exists (user fix #7); until then "Price your own" leads. */}
            <RealBetsOnly
              fallback={
                <Link href="/markets" className="btn btn-primary btn-lg">
                  Price your own
                </Link>
              }
            >
              <Link href="/proof" className="btn btn-primary btn-lg">
                See every bet
              </Link>
              <Link href="/markets" className="btn btn-secondary btn-lg">
                Price your own
              </Link>
            </RealBetsOnly>
          </div>
        </PageBand>
      </main>
      <SiteFooter />
    </>
  );
}
