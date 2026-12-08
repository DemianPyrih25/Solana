import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/chrome/Header";
import { SiteFooter } from "@/components/chrome/SiteFooter";
import { PageBand } from "@/components/ui/PageBand";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

/** Any unknown URL (the share page has its own: app/b/[code]/not-found.tsx). Not in the mockup: PageBand language. */
export default function NotFound() {
  return (
    <>
      <Header />
      <main id="main">
        <PageBand
          eyebrow="404 · Not found"
          title={
            <>
              This page isn&apos;t here. <span className="before-word">The markets are.</span>
            </>
          }
          intro="The link may be old or mistyped. Pick a coin and two prices, or see every bet placed so far."
          className="flex min-h-[56vh] flex-col justify-center"
        >
          <div className="mt-2 flex flex-wrap gap-3">
            <Link href="/markets" className="btn btn-primary btn-lg">
              Browse markets
            </Link>
            <Link href="/proof" className="btn btn-secondary btn-lg">
              See every bet
            </Link>
          </div>
        </PageBand>
      </main>
      <SiteFooter />
    </>
  );
}
