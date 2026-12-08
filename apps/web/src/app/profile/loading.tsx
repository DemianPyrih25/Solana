import { Header } from "@/components/chrome/Header";
import { ProfileSkeleton } from "@/components/skeleton/Skeletons";

export default function Loading() {
  return (
    <>
      <Header />
      <main id="main">
        <ProfileSkeleton />
      </main>
    </>
  );
}
