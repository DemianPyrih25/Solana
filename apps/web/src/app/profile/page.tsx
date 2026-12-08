import type { Metadata } from "next";
import { Header } from "@/components/chrome/Header";
import { ProfileScreen } from "./_components/ProfileScreen";

export const metadata: Metadata = { title: "Profile & wallet", robots: { index: false } };

/** /profile — screen 11 Profile & Wallet (vqvKC / dark d7awaA). `?sample=1` (dev only) shows the mockup-shaped illustration. */
export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const sample = process.env.NODE_ENV !== "production" && sp["sample"] === "1";
  return (
    <>
      <Header />
      <main id="main" className="page-app pb-14 pt-8 md:pt-[38px]">
        <ProfileScreen sample={sample} />
      </main>
    </>
  );
}
