import Link from "next/link";
import { Header } from "@/components/chrome/Header";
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
          intro="Check the link. Every bet that made it to Solana mainnet is listed on the proof page with its Solscan link."
          className="flex min-h-[56vh] flex-col justify-center"
        >
          <div className="mt-2 flex flex-wrap gap-3">
            <Link href="/proof" className="btn btn-primary btn-lg">
              See every bet
            </Link>
            <Link href="/markets" className="btn btn-secondary btn-lg">
              Price your own
            </Link>
          </div>
        </PageBand>
      </main>
      <SiteFooter />
    </>
  );
}
