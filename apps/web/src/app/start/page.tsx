import type { Metadata } from "next";
import { StartScreen } from "@/components/onboarding/start/StartScreen";
import { stepFromParam } from "@/components/onboarding/steps";

export const metadata: Metadata = {
  title: "Connect your wallet",
  description:
    "Connect a Solana wallet, add a profile if you like, and place your first bet. Before never holds your funds.",
};

/** /start?step=connect|profile|fund|ready — design.pen 03a–03d (M2 on phones). No global header. */
export default async function StartPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp["step"]) ? sp["step"][0] : sp["step"];
  // Dev only: ?preview=1 shows steps 2–4 without a connected wallet (visual checks).
  const preview =
    process.env.NODE_ENV === "development" && sp["preview"] === "1";
  return <StartScreen initialStep={stepFromParam(raw)} preview={preview} />;
}
