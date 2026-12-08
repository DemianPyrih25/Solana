import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PosterRenderer } from "./PosterRenderer";

export const metadata: Metadata = { title: "Grain posters (dev)", robots: { index: false } };

/**
 * Development only (404 in production): renders a still frame of every larger grain fill
 * (lib/grain-fills.ts) in both themes and saves them to public/art/posters/ through
 * /dev/posters/save, then rewrites lib/grain-posters.ts. Open it once after the fills change.
 */
export default function PostersPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <PosterRenderer />;
}
