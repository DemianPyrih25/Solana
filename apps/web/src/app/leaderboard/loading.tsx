import { Header } from "@/components/chrome/Header";
import { LeaderboardSkeleton } from "@/components/skeleton/Skeletons";

export default function Loading() {
  return (
    <>
      <Header />
      <main id="main">
        <LeaderboardSkeleton />
      </main>
    </>
  );
}
