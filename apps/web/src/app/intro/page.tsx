import type { Metadata } from "next";
import { IntroScreen } from "@/components/onboarding/intro/IntroScreen";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "Two prices, one question: pick a target and a floor, see the chance, and know exactly what you get back either way.",
};

/** /intro?step=1|2|3 — design.pen 02a/02b/02c. No global header: the screen carries its own logo. */
export default async function IntroPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp["step"]) ? sp["step"][0] : sp["step"];
  const n = Number.parseInt(raw ?? "1", 10);
  return <IntroScreen initialStep={Number.isFinite(n) ? n - 1 : 0} />;
}
