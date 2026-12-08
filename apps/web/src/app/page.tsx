import { SiteFooter } from "@/components/chrome/SiteFooter";
import { HomeHeader } from "@/components/landing/HomeHeader";
import { Landing } from "@/components/landing/Landing";

export default function HomePage() {
  return (
    <>
      {/* The marketing header floats over the hero's level field (01 Home). */}
      <HomeHeader />
      <main id="main">
        <Landing />
      </main>
      <SiteFooter />
    </>
  );
}
