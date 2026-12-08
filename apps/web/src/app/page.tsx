import { SiteFooter } from "@/components/chrome/SiteFooter";
import { HomeHeader } from "@/components/landing/HomeHeader";
import { Landing } from "@/components/landing/Landing";

export default function HomePage() {
  return (
    <>
      {/* type-landing: the landing keeps its serif titles and figures (the app is Inter + mono).
          A real block, not display: contents: Next.js scrolls a new page to its first element's box, and a
          contents box has none, so arriving from a scrolled page (e.g. the logo at the bottom of /faq)
          kept that scroll offset and landed near the footer. */}
      <div className="type-landing">
        {/* The marketing header floats over the hero's level field (01 Home). */}
        <HomeHeader />
        <main id="main">
          <Landing />
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
