import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GrainGallery } from "./GrainGallery";

export const metadata: Metadata = { title: "Grain fills (dev)", robots: { index: false } };

/** Development only (404 in production): every grain fill of the mockup, live, at its design size. */
export default function GrainPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <GrainGallery />;
}
