import { usd, usdShort } from "@/lib/format";

/**
 * Intro step 3's caption (item 12): the usual loss when the floor is hit, live from the engine
 * (stake − get-back-if-wrong) for the example shown, then the honest cap. A jump past the floor
 * (a gap) can cost more than the usual amount, up to the whole stake and never more.
 */
export function stakeCaptionText(lost: number | undefined, stake: number): string {
  const usual = lost !== undefined && Number.isFinite(lost) ? `Usually −${usd(lost)} if your floor is hit.` : "Usually less than your stake if your floor is hit.";
  return `${usual} If price jumps past your floor, you can lose up to your full ${usdShort(stake)} stake, never more.`;
}
